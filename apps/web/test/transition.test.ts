import { it, expect } from 'vitest';
import { rectangleMeasures, type Basis, type LayoutResult } from '@zones/engine';
import { computeZones, type FormState } from '../src/lib/buildModel';
import { formWith } from './fixtures';
import { calculationBasis, reportNotes, comparisonRows, computeZoneTables, tablesToTsv } from '../src/lib/zoneDimensions';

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
// Every cell in the overlay has constant priority in both layouts.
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
      for (const board of [4, 8, 24]) {
        const r = analyze(l, w, h, board, basis);
        const sets = [r.exact.roof.pieces, r.roof.pieces];
        const mid = (d: 0 | 1) => {
          const xs = Array.from(new Set(sets.flat(1).flatMap((p) => p.vertices.map((v) => v[d])))).sort(
            (a, b) => a - b
          );
          return xs.slice(1).map((x, i) => (x + xs[i]!) / 2);
        };
        for (const x of mid(0))
          for (const y of mid(1)) {
            const [a, b] = sets.map((pieces) => {
              const hit = pieces.filter((p) =>
                [x, y].every((v, i) => {
                  const vs = p.vertices.map((pt) => pt[i]!);
                  return v > Math.min(...vs) && v < Math.max(...vs);
                })
              );
              expect(hit).toHaveLength(1);
              return ids.indexOf(hit[0]!.zoneId);
            });
            expect(b).toBeGreaterThanOrEqual(a!);
          }
      }
    }
  });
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
