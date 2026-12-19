import { expect, it } from 'vitest';
import { resolveMonoslopeGeometry, worldToLocal } from '@zones/engine';
import { zonesFor } from './fixtures';
import { describeRoofHover } from '../src/lib/hoverInfo';
import { buildPlanSheet } from '../src/lib/planSheet';
import { computeZoneTables, monoslopeDimensions } from '../src/lib/zoneDimensions';

const sides = ['lengthFar', 'lengthNear', 'widthFar', 'widthNear'] as const;
const boards = [undefined, 4, 8, 16] as const;
type Building = readonly [number, number, number, number];
const A: Building = [81, 14.8, 45.9, 5],
  B: Building = [12.9, 24.1, 12.4, 30],
  C: Building = [40, 10, 12, 5];

function layout(
  [length, width, eaveHeight, pitchDegrees]: Building,
  board?: number,
  monoslopeHighSide: (typeof sides)[number] = 'lengthFar'
) {
  const r = zonesFor({ roofType: 'monoslope', length, width, eaveHeight, pitchDegrees, monoslopeHighSide }, board);
  const roof = r.roof;
  if (roof.kind !== 'monoslope') throw Error('Expected FM monoslope');
  const table = computeZoneTables(r, board, 'decimal')[0]!;
  const rows = (id: string) => table.zones.find((z) => z.zoneId === id)?.rows ?? [];
  return { r, roof, rows };
}

// Identify pieces by the physical edges they touch. No FM factors, board
// rounding or clipping formulas in this independent measurement.
function measure({ r, roof }: ReturnType<typeof layout>) {
  const { frame, slopeAxis, span, highSide } = resolveMonoslopeGeometry(r.building);
  const rake = slopeAxis === 'u' ? frame.width : frame.length;
  const pieces = roof.pieces
    .filter((p) => p.zoneId === '2' || p.zoneId === '3')
    .map((p) => {
      const pts = p.vertices.map((v) => worldToLocal(frame, v));
      const slope = pts.map((pt) => (highSide === 'near' ? pt[slopeAxis] : span - pt[slopeAxis]));
      const across = pts.map((pt) => (slopeAxis === 'u' ? pt.v : pt.u));
      return {
        zone: p.zoneId,
        high: Math.min(...slope) < 1e-8,
        edge: Math.min(...across) < 1e-8 || Math.max(...across) > rake - 1e-8,
        length: Math.max(...across) - Math.min(...across),
        depth: Math.max(...slope) - Math.min(...slope),
      };
    });
  const high = pieces.filter((p) => p.high && p.zone === '3');
  const low = pieces.filter((p) => !p.high && p.zone === '3');
  const middle = pieces.filter((p) => !p.high && !p.edge && p.zone === '2');
  const strips = pieces.filter((p) => !p.high && p.edge && p.zone === '2');
  const m = roof.applied;
  expect(high).toHaveLength(2);
  expect(m.highCornersMeet).toBe(!pieces.some((p) => p.high && p.zone === '2'));
  expect(m.lowBand).toBeCloseTo(middle[0]?.depth ?? 0, 8);
  for (const p of pieces) {
    if (p.high) {
      expect(m.highBand).toBeCloseTo(p.depth, 8);
      if (p.zone === '3') expect(m.highCornerLength).toBeCloseTo(p.length, 8);
    } else if (p.zone === '3') {
      if (!('lowCornerLength' in m)) throw Error('Missing low corner');
      expect(m.lowCornerLength).toBeCloseTo(p.length, 8);
      expect(m.lowCornerDepth).toBeCloseTo(p.depth, 8);
    } else if (p.edge) {
      if (!('sideDepth' in m)) throw Error('Missing wrap strip');
      expect(m.sideDepth).toBeCloseTo(p.length, 8);
      expect(m.highBand + p.depth).toBeCloseTo(span, 8);
    } else expect(m.lowBand).toBeCloseTo(p.depth, 8);
  }
  if ('sideDepth' in m) {
    expect(strips).toHaveLength(2);
    expect(m.sidesMeet).toBe(middle.length === 0);
    expect(low).toHaveLength(0);
  } else expect(low).toHaveLength(2);
  return pieces.flatMap((p) => [p.length, p.depth]);
}

for (const building of [A, B, C, [120, 80, 22, 5], [120, 80, 22, 20]] as const)
  it('measures the applied bands on every high edge for ' + building.join(' × '), () => {
    for (const side of sides) for (const board of boards) measure(layout(building, board, side));
  });

it('A reports clipped bands, unequal low corners, and matching 3D and hover labels', () => {
  const { r, roof, rows } = layout(A, 8);
  expect(rows('2')).toEqual([
    { label: 'Nominal low side', formula: 'a', value: '3.00 ft' },
    { label: 'Applied', value: '7.40 ft' },
    { label: 'Nominal high side', formula: '2a', value: '6.00 ft' },
    { label: 'Applied', value: '7.40 ft' },
  ]);
  expect(rows('3')).toEqual([
    { label: 'High corner', formula: '4a', value: '16.00 ft (min 12.00 ft)' },
    { label: 'Applied L × B', value: '16.00 ft × 7.40 ft' },
    { label: 'Nominal low corner', formula: '2a', value: '6.00 ft' },
    { label: 'Applied L × B', value: '8.00 ft × 7.40 ft' },
  ]);
  expect(monoslopeDimensions(roof, 8, 'decimal').labels).toEqual({
    high: '7.40 ft (nom. 6.00 ft)',
    low: '7.40 ft (nom. 3.00 ft)',
    highCorner: '16.00 ft (min 12.00 ft)',
    lowCorner: '8.00 ft × 7.40 ft (nom. 6.00 ft)',
    side: undefined,
  });
  const note = describeRoofHover('3', 0, roof, 'decimal', 8).note;
  expect(note).toContain('high corner = 16.00 x 7.40 ft');
  expect(note).toContain('low corner = 8.00 x 7.40 ft');
  expect(note).not.toContain('2a x 2a');
  const { chains } = buildPlanSheet(r, { mode: 'screen', units: 'decimal' });
  expect(chains.x[0]?.breaks).toEqual([0, 8, 16, 65, 73, 81]);
  expect(chains.y[0]?.breaks).toEqual([0, 7.4, 14.8]);
});

it('B reports the wrap meeting without a low-edge strip or an internal plan seam', () => {
  const { r, roof, rows } = layout(B, 16);
  expect(rows('2')).toEqual([
    { label: 'Nominal wrap band', formula: 'a', value: '3.00 ft' },
    { label: 'Applied', value: '6.45 ft' },
    { label: 'Nominal high side', formula: '2a', value: '6.00 ft' },
    { label: 'Applied', value: '12.05 ft' },
    { label: 'Wrap strips', value: 'Meet at rake midpoint. No low-edge strip or Zone 1.' },
  ]);
  expect(rows('3')).toEqual([
    { label: 'Nominal high corner', formula: '4a', value: '6.45 ft' },
    { label: 'Applied L × B', value: '6.45 ft × 12.05 ft' },
  ]);
  expect(monoslopeDimensions(roof, 16, 'decimal').labels.low).toBeUndefined();
  expect(describeRoofHover('2', 0, roof, 'decimal', 16).note).toContain('no low-edge strip or Zone 1');
  const { chains } = buildPlanSheet(r, { mode: 'screen', units: 'decimal' });
  expect(chains.x).toEqual([]);
  expect(chains.y[0]?.breaks).toEqual([0, 12.05, 24.1]);
});

it('C reports the N1 exact corner depth without rounding', () => {
  const { r, rows } = layout(C);
  expect(rows('2')).toEqual([
    { label: 'Low side', formula: 'a', value: '3.00 ft' },
    { label: 'High side', formula: '2a', value: '5.00 ft' },
  ]);
  expect(rows('3')).toEqual([
    { label: 'High corner', formula: '4a', value: '12.00 ft' },
    { label: 'Nominal low corner', formula: '2a', value: '6.00 ft' },
    { label: 'Applied L × B', value: '6.00 ft × 5.00 ft' },
  ]);
  const { chains } = buildPlanSheet(r, { mode: 'screen', units: 'decimal' });
  expect(chains.x[0]?.breaks).toEqual([0, 6, 12, 28, 34, 40]);
  expect(chains.y[0]?.breaks).toEqual([0, 3, 5, 10]);
});

for (const pitch of [5, 20])
  for (const board of [undefined, 8])
    it('preserves unclipped ' + pitch + '° rows with ' + (board ?? 'no') + ' ft boards', () => {
      const { rows } = layout([120, 80, 22, pitch], board);
      const value = (n: number) => n + '.00 ft' + (board ? ' (min ' + n + '.00 ft)' : '');
      expect(rows('2')).toEqual([
        { label: pitch === 5 ? 'Low side' : 'Wrap band', formula: 'a', value: value(8) },
        { label: 'High side', formula: '2a', value: value(16) },
      ]);
      expect(rows('3')).toEqual([
        { label: 'High corner', formula: '4a', value: value(32) },
        ...(pitch === 5 ? [{ label: 'Low corner (square)', formula: '2a', value: value(16) }] : []),
      ]);
    });

it('checks every displayed dimension against piece extents or identified nominal values', () => {
  let seed = 0x2222;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (const side of sides)
    for (const board of boards)
      for (let i = 0; i < 24; i++) {
        const sample = layout(
          [2 + random() * 298, 2 + random() * 298, 12 + random() * 75, 3.0001 + random() * 26.9999],
          board,
          side
        );
        const measured = measure(sample);
        const { roof, rows } = sample;
        const nominal = [roof.highBand, roof.highCornerBand, roof.lowBand, roof.lowCornerBand];
        for (const row of [...rows('2'), ...rows('3')]) {
          for (const match of row.value.matchAll(/(\d+\.\d+) ft/g)) {
            const target =
              row.label.startsWith('Nominal ') || row.value.slice(0, match.index).endsWith('(min ')
                ? nominal
                : measured;
            expect(
              target.some((x) => Math.abs(x - Number(match[1])) <= 0.00500001),
              JSON.stringify(row)
            ).toBe(true);
          }
        }
      }
});
