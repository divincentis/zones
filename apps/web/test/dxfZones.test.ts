import { expect, it } from 'vitest';
import { computeZones, type ComputationResult, type FormState } from '../src/lib/buildModel';
import { planDxf } from '../src/lib/exchange';
import { buildPlanSheet } from '../src/lib/planSheet';
import { zoneLoops } from '../src/lib/zoneLoops';
import { formWith, zonesFor } from './fixtures';

// Read code/value pairs rather than matching the digits of coordinates or
// labels. Preserve winding so holes subtract from their containing layer.
function checkDxf(result: ComputationResult) {
  const dxf = planDxf(
    buildPlanSheet(result, { mode: 'screen', units: 'decimal', page: { width: 1200, height: 900 } })
  );
  const lines = dxf.split('\r\n');
  const actual = new Map<string, number>();
  for (let i = 0; i < lines.length; i += 2) {
    if (lines[i] !== '0' || lines[i + 1] !== 'LWPOLYLINE') continue;
    const fields = new Map<string, string[]>();
    for (let j = i + 2; j < lines.length && lines[j] !== '0'; j += 2) {
      const code = lines[j]!;
      if (!fields.has(code)) fields.set(code, []);
      fields.get(code)!.push(lines[j + 1]!);
    }
    expect(fields.get('70')).toEqual(['1']);
    const layer = fields.get('8')![0]!;
    const xs = fields.get('10')!.map(Number),
      ys = fields.get('20')!.map(Number);
    expect(xs.length).toBeGreaterThanOrEqual(3);
    expect(fields.get('90')).toEqual([String(xs.length)]);
    expect(ys).toHaveLength(xs.length);
    if (!layer.startsWith('ROOF_ZONE_')) continue;
    const twiceArea = xs.reduce((sum, x, k) => {
      const next = (k + 1) % xs.length;
      return sum + x * ys[next]! - xs[next]! * ys[k]!;
    }, 0);
    actual.set(layer, (actual.get(layer) ?? 0) + twiceArea / 2);
  }
  const expected = new Map<string, number>();
  for (const p of result.roof.pieces) {
    const upper = result.step && p.elevation === result.step.upper.eaveHeight;
    const layer = 'ROOF_ZONE_' + (p.zoneId === "1'" ? '1_PRIME' : p.zoneId) + (upper ? '_UPPER' : '');
    expected.set(layer, (expected.get(layer) ?? 0) + p.area);
  }
  expect([...actual.keys()].sort()).toEqual([...expected.keys()].sort());
  for (const [layer, area] of expected)
    expect(Math.abs(actual.get(layer)! - area), layer).toBeLessThanOrEqual(0.01);
}

for (const [length, width, eaveHeight] of [
  [81, 14.8, 45.9],
  [59, 15.8, 9.8],
] as const)
  it('exports closed FM 5° monoslope contours for ' + length + ' × ' + width + ' with 8 ft boards', () => {
    checkDxf(zonesFor({ length, width, eaveHeight, roofType: 'monoslope', pitchDegrees: 5 }, 8));
  });

for (const [length, width, eaveHeight, pitchDegrees, monoslopeHighSide, area] of [
  [40, 10, 12, 5, 'lengthFar', 400],
  [213.2, 9.05, 82.5, 3.0001, 'lengthNear', 1929.46],
  [136, 2.4, 84, 30, 'widthNear', 326.4],
  [40, 11.9, 12, 5, 'widthFar', 476],
  [40, 2, 12, 20, 'widthFar', 80],
] as const)
  it(
    'exports exact FM monoslope ' + length + ' × ' + width + ' at ' + pitchDegrees + '° ' + monoslopeHighSide,
    () => {
      const form = formWith({ roofType: 'monoslope', length, width, eaveHeight, pitchDegrees, monoslopeHighSide });
      const outcome = computeZones(form, undefined, { basis: 'fm1-28' });
      if (!outcome.ok) throw Error(outcome.error);
      expect(outcome.result.layout).toBe('exact');
      expect(outcome.result.roof.pieces.reduce((sum, p) => sum + p.area, 0)).toBeCloseTo(area, 6);
      checkDxf(outcome.result);
    }
  );

it('rejects overlapping rectangles before tracing a zone', () => {
  expect(() =>
    zoneLoops([
      [
        [0, 0],
        [4, 0],
        [4, 2],
        [0, 2],
      ],
      [
        [1, 1],
        [2, 1],
        [2, 3],
        [1, 3],
      ],
    ])
  ).toThrow(/overlap/i);
});

it.each([13, 2])('conserves signed roof area by DXF layer across 100 seeded projects from %i ft', (minimum) => {
  let seed = 0x22f128;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const decimal = (min: number, range: number) => Math.round((min + range * random()) * 10) / 10;
  const cases: Partial<FormState>[] = [
    {},
    { roofType: 'hip', pitchDegrees: 6 },
    { roofType: 'monoslope', pitchDegrees: 3 },
    { roofType: 'gable', pitchDegrees: 7 },
    { eaveHeight: 90 },
    { roofType: 'monoslope', pitchDegrees: 5 },
    { roofType: 'monoslope', pitchDegrees: 30, monoslopeHighSide: 'widthFar' },
    { roofType: 'gable', pitchDegrees: 20 },
    { roofType: 'gable', pitchDegrees: 60 },
    { stepEnabled: true, stepSpan: 12, stepEaveHeight: 70 },
  ];
  for (let i = 0; i < 100; i++) {
    const index = i % cases.length;
    const form = formWith({
      length: decimal(minimum, 200),
      width: decimal(minimum, 120),
      eaveHeight: decimal(10, 49),
      ...cases[index],
    });
    const board = [4, 8, 10, 12, 16][Math.floor(random() * 5)]!;
    const outcome = computeZones(form, board, {
      basis: index < 5 ? 'asce7-22' : 'fm1-28',
      layout: random() < 0.5 ? 'exact' : 'rounded',
    });
    if (!outcome.ok) throw Error(outcome.error);
    checkDxf(outcome.result);
  }
});
