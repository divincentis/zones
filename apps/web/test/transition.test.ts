import { it, expect } from 'vitest';
import { rectangleMeasures, type Basis, type LayoutResult } from '@zones/engine';
import { computeZones, type FormState } from '../src/lib/buildModel';
import { BUILDINGS, formWith } from './fixtures';
import {
  calculationBasis,
  reportNotes,
  comparisonRows,
  computeZoneTables,
  tablesToTsv,
} from '../src/lib/zoneDimensions';

function analyze(
  length: number,
  width: number,
  eaveHeight: number,
  board?: number,
  basis: Basis = 'asce7-22',
  extra: Partial<FormState> = {}
) {
  const o = computeZones(formWith({ length, width, eaveHeight, ...extra }), board, { basis });
  if (!o.ok) throw Error(o.error);
  return o.result;
}
const ids = ["1'", '1', '2', '3'];
function areas(r: LayoutResult) {
  return ids.map((id) => r.roof.pieces.filter((p) => p.zoneId === id).reduce((a, p) => a + p.area, 0));
}
for (const [l, w, h, ...values] of [
  [600, 1000, 30, 489984, 53712, 55584, 720],
  [50, 100, 30, 0, 896, 3384, 720],
  [30, 50, 30, 0, 0, 852, 648],
  [50, 30, 30, 0, 0, 852, 648],
  [20, 20, 20, 0, 0, 144, 256],
  [10, 10, 30, 0, 0, 0, 100],
  [72, 100, 30, 0, 2304, 4176, 720],
  [36, 100, 30, 0, 0, 2880, 720],
  [12, 12, 30, 0, 0, 0, 144],
  [100, 74, 30, 56, 2376, 4248, 720],
  [80, 200, 70, 0, 11776, 3456, 768],
  [80, 200, 90, 0, 11776, 3456, 768],
  [600, 1000, 70, 0, 422400, 134400, 43200],
] as const) {
  it('ASCE22-R01/R02/R03 ' + [l, w, h].join(' × '), () => {
    const r = analyze(l, w, h);
    expect(areas(r)).toEqual(values);
    expect(r.walls.pieces).toEqual([]);
    expect(tablesToTsv(computeZoneTables(r, undefined, 'decimal'))).not.toContain('Wall total');
    if (r.roof.kind === 'lowSlope' || r.roof.kind === 'tall') {
      const m = rectangleMeasures(r.roof);
      if (l === 30 || w === 30)
        expect([m.layout, m.leg.x, m.leg.y]).toEqual([
          'Opposing corners meet',
          Math.min(l / 2, 18),
          Math.min(w / 2, 18),
        ]);
      if (l === 20) expect(m.layout).toBe('Continuous corner perimeter');
      if (l === 600 && h === 70) expect(m.band.nominal).toBe(60);
    }
  });
}
it('FM128-R01 low-rise h/w = 0.875 exception below 90 ft', () => {
  const r = analyze(80, 200, 70, undefined, 'fm1-28');
  expect(r.roof.kind).toBe('lowSlope');
  expect(areas(r)).toEqual([0, 0, 12192, 3808]);
  expect(r.reference.warnings.join()).toContain('90 ft');
  expect(analyze(80, 200, 90, undefined, 'fm1-28').roof.kind).toBe('tall');
  expect(analyze(80, 200, 60).roof.kind).toBe('lowSlope');
  expect(analyze(80, 200, 60.001).roof.kind).toBe('tall');
});
it('rounds absolute boundaries before clipping and reports vanished fields', () => {
  const r = analyze(100, 74, 30, 8);
  expect(areas(r)).toEqual([0, 1352, 4768, 1280]);
  expect(areas(r.exact)).toEqual([56, 2376, 4248, 720]);
  expect(comparisonRows(r, 'decimal')[1]?.slice(1)).toEqual(['56.00', '0.00', '-56.00']);
  expect(areas(analyze(20, 20, 20, 8))).toEqual([0, 0, 16, 384]);
});
// Overlay the exact and rounded boundaries on each roof level. Include the
// footprint edges so a gap in both layouts cannot slip through unnoticed.
function checkRounding(r: ReturnType<typeof analyze>) {
  const total = (layout: LayoutResult) => layout.roof.pieces.reduce((sum, p) => sum + p.area, 0);
  expect(Math.abs(total(r) - total(r.exact))).toBeLessThanOrEqual(total(r.exact) * 1e-6);
  for (const node of r.step ? [r.building, r.step.upper] : [r.building]) {
    const sets = [r.exact, r].map((layout) =>
      layout.roof.pieces.filter((p) => !r.step || p.elevation === node.eaveHeight)
    );
    function mid(d: 0 | 1) {
      const bounds = node.vertices.map((v) => v[d]);
      const edges = [...bounds, ...sets.flat().flatMap((p) => p.vertices.map((v) => v[d]))].sort((a, b) => a - b);
      expect(Math.abs(edges[0]! - Math.min(...bounds))).toBeLessThanOrEqual(1e-9);
      expect(Math.abs(edges.at(-1)! - Math.max(...bounds))).toBeLessThanOrEqual(1e-9);
      return edges.slice(1).flatMap((v, i) => (v - edges[i]! > 1e-9 ? [(v + edges[i]!) / 2] : []));
    }
    const xs = mid(0),
      ys = mid(1);
    const boxes = sets.map((pieces) =>
      pieces.map((p) => {
        const x = p.vertices.map((v) => v[0]),
          y = p.vertices.map((v) => v[1]);
        return {
          id: p.zoneId,
          left: Math.min(...x),
          right: Math.max(...x),
          bottom: Math.min(...y),
          top: Math.max(...y),
        };
      })
    );
    for (const x of xs)
      for (const y of ys) {
        const [before, after] = boxes.map((group) => {
          const hits = group.filter((b) => x > b.left && x < b.right && y > b.bottom && y < b.top);
          expect(hits, 'coverage at ' + [x, y, node.eaveHeight]).toHaveLength(1);
          return hits[0]!.id;
        });
        // Above 45° the gable uses wall zones, which must stay exact.
        if (before === '4' || before === '5') expect(after).toBe(before);
        else {
          expect(ids).toContain(before);
          expect(ids).toContain(after);
          expect(ids.indexOf(after!)).toBeGreaterThanOrEqual(ids.indexOf(before!));
        }
      }
  }
}

for (const basis of ['asce7-22', 'fm1-28'] as const)
  it(basis + ' never demotes any point on board-rounded rectangles', () => {
    for (const [l, w, h] of [
      [100, 74, 30],
      [20, 20, 20],
      [30, 50, 30],
      [600, 1000, 70],
      [80, 200, 70],
      [37, 77, 30],
      [10, 10, 30],
    ] as const) {
      for (const board of [4, 8, 16, 24]) checkRounding(analyze(l, w, h, board, basis));
    }
    if (basis === 'fm1-28')
      for (const board of [4, 8, 16]) {
        for (const extra of [
          BUILDINGS.steppedCombined,
          BUILDINGS.steppedSeparate,
          BUILDINGS.podiumAndTower,
          { stepEnabled: true, stepEaveHeight: 32 },
          { roofType: 'hip', pitchDegrees: 5 },
        ] as const)
          checkRounding(analyze(120, 80, 22, board, basis, extra));
        for (const pitchDegrees of [20, 35, 60])
          for (const ridgeAlong of ['length', 'width'] as const)
            checkRounding(analyze(120, 80, 22, board, basis, { roofType: 'gable', pitchDegrees, ridgeAlong }));
        for (const pitchDegrees of [3, 5, 10, 20, 30])
          for (const monoslopeHighSide of ['lengthFar', 'lengthNear', 'widthFar', 'widthNear'] as const)
            checkRounding(
              analyze(81, 14.8, 12, board, basis, { roofType: 'monoslope', pitchDegrees, monoslopeHighSide })
            );
      }
  });

for (const [length, width, h, pitchDegrees, area] of [
  [12.9, 24.1, 12.4, 30, 310.89],
  [81, 14.8, 45.9, 5, 1198.8],
  [59, 15.8, 9.8, 5, 932.2],
] as const)
  for (const board of [4, 8, 10, 12, 16])
    it(
      'FM monoslope ' +
        [length, width, h].join(' × ') +
        ' at ' +
        pitchDegrees +
        '° with ' +
        board +
        ' ft boards covers ' +
        area +
        ' ft² once',
      () => {
        const r = analyze(length, width, h, board, 'fm1-28', { roofType: 'monoslope', pitchDegrees });
        checkRounding(r);
        expect(r.roof.pieces.reduce((sum, p) => sum + p.area, 0)).toBeCloseTo(area, 6);
        if (r.exact.roof.kind !== 'monoslope') throw Error('Expected monoslope');
        const { pieces, applied, ...nominal } = r.exact.roof;
        expect(r.roof).toMatchObject(nominal);
      }
    );
it('FM128-P01 requires continuous parapets and consent, retaining Zone 3', () => {
  for (const height of [2.99, 3, 3.01])
    for (const continuous of [true, false])
      for (const apply of [true, false]) {
        const r = analyze(80, 200, 30, undefined, 'fm1-28', {
          parapetHeight: height,
          parapetContinuous: continuous,
          applyParapetTreatment: apply,
        });
        expect(r.treatment.applied).toBe(height >= 3 && continuous && apply);
        expect(areas(r)[3]).toBe(720);
      }
});
it('ASCE22-G01 and S01 reject unsupported geometry without substitution', () => {
  for (const input of [
    { stepEnabled: true },
    { roofType: 'gable', pitchDegrees: 8 },
    { roofType: 'monoslope', pitchDegrees: 3.1 },
    { overhangDepth: 1 },
    { roofType: 'hip', pitchDegrees: 4, eaveHeight: 61 },
  ] as const)
    expect(computeZones(formWith(input), undefined, { basis: 'asce7-22' }).ok).toBe(false);
});

import { zoneLoops } from '../src/lib/zoneLoops';
import { buildPlanSheet } from '../src/lib/planSheet';
import { planDxf, zoneCsv } from '../src/lib/exchange';
it('exports closed merged loops with distinct layers and basis', () => {
  const dxf = planDxf(buildPlanSheet(analyze(600, 1000, 30, 4), { mode: 'screen', units: 'decimal' }));
  expect(dxf).toContain('ASCE 7-22');
  expect(dxf).toContain('rounded (4 ft boards)');
  expect(dxf).toContain('Engine 2.0.0');
  expect(dxf).toContain('ROOF_ZONE_1_PRIME');
  expect(dxf).not.toContain('WALL_ZONE');
  expect(dxf.match(/ROOF_ZONE_3\r/g)).toHaveLength(4);
  expect(dxf.match(/LWPOLYLINE/g)?.length).toBe(dxf.match(/\r\n70\r\n1\r\n10\r/g)?.length);
  const box = (x: number, y: number, w: number, h: number): [number, number][] => [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
  expect(zoneLoops([box(0, 0, 3, 1), box(0, 1, 1, 2)])[0]).toHaveLength(6);
  expect(zoneLoops([box(0, 0, 1, 1), box(1, 1, 1, 1)])).toHaveLength(2);
  expect(zoneLoops([box(0, 0, 3, 1), box(0, 2, 3, 1), box(0, 1, 1, 1), box(2, 1, 1, 1)])).toHaveLength(2);
});

it('ASCE22-H01 applies the low eave through the pitch limits for any rectangular dimension basis', () => {
  for (const aBasis of ['boundingRect', 'shortestEdge', 'perWing'] as const) {
    for (const roofType of ['gable', 'hip', 'monoslope'] as const) {
      const r = analyze(100, 80, 60, undefined, 'asce7-22', {
        roofType,
        pitchDegrees: roofType === 'monoslope' ? 3 : 7,
        aBasis,
      });
      expect(r.roof).toMatchObject({ kind: 'lowSlope', h: 60 });
      expect(r.reference.assumptions.join()).toContain(aBasis);
    }
  }
});
it('FM128-P01 requires both sections and never transfers to ASCE22-P01', () => {
  const extra = { parapetHeight: 3, parapetContinuous: true, applyParapetTreatment: true };
  expect(analyze(120, 80, 22, 4, 'asce7-22', extra).treatment.applied).toBe(false);
  for (const stepParapetContinuous of [true, false]) {
    const r = analyze(120, 80, 22, 4, 'fm1-28', {
      ...extra,
      stepEnabled: true,
      stepParapetHeight: 3,
      stepParapetContinuous,
    });
    expect(r.treatment.applied).toBe(stepParapetContinuous);
    expect(comparisonRows(r, 'decimal').filter((row) => row[0]?.includes('treatment'))).toHaveLength(
      stepParapetContinuous ? 2 : 0
    );
  }
});

for (const basis of ['fm1-28', 'asce7-22'] as const)
  it(basis + ' identifies the selected 60–90 ft method in notes and exports', () => {
    const r = analyze(80, 200, 70, undefined, basis);
    const fm = basis === 'fm1-28';
    const crossReference = fm
      ? 'ASCE 7-22 in this tool uses the a-based layout above 60 ft.'
      : 'FM 1-28 would use height-based bands here.';
    const notes = reportNotes(r);
    const stamp = calculationBasis(r);
    const csv = zoneCsv(computeZoneTables(r, undefined, 'decimal'), [stamp, ...notes].join(' '));
    expect(r.reference.warnings[0]).toMatch(/^Between /);
    expect(notes.join(' ')).toContain(crossReference);
    expect(csv).toContain(crossReference);
    expect([stamp, ...notes, csv].join(' ').replaceAll(crossReference, '')).not.toMatch(
      fm ? /ASCE/i : /FM|3[.]2[.]2/i
    );
  });

// The 3 ft floor on a can cause collisions even with boards off. Swap L/B
// for every high edge so the narrow dimension tests both span and rake.
for (const pitchDegrees of [3.0001, 5, 9.99, 10.01, 20, 30])
  for (const eaveHeight of [12, 82.5])
    it('FM narrow monoslope coverage at ' + pitchDegrees + '° and ' + eaveHeight + ' ft eave', () => {
      for (const narrow of [2, 5.9, 6, 6.1, 9, 11.9, 12, 12.1, 13])
        for (const [length, width] of [
          [narrow, 40],
          [40, narrow],
        ] as const)
          for (const monoslopeHighSide of ['lengthNear', 'lengthFar', 'widthNear', 'widthFar'] as const) {
            const extra = { roofType: 'monoslope', pitchDegrees, monoslopeHighSide } as const;
            const run = (board?: number) => analyze(length, width, eaveHeight, board, 'fm1-28', extra);
            const exact = run();
            if (exact.roof.kind !== 'monoslope') throw Error('Expected monoslope');
            const { pieces, applied, ...nominal } = exact.roof;
            const area = length * width;
            expect(Math.abs(pieces.reduce((sum, p) => sum + p.area, 0) - area)).toBeLessThanOrEqual(area * 1e-6);
            checkRounding(exact);
            for (const board of [4, 8, 16]) {
              const rounded = run(board);
              expect(rounded.exact.roof).toEqual(exact.roof);
              expect(rounded.roof).toMatchObject(nominal);
              checkRounding(rounded);
            }
          }
    });
