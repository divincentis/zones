import { it, expect, vi, afterEach } from 'vitest';
import { computeZones } from '../src/lib/buildModel';
import {
  DEFAULT_PROJECT,
  projectFromFragment,
  projectToFragment,
  parseProject,
  serializeProject,
} from '../src/lib/project';
import { loadInitialProject, previousProjects, readAutosave, writeAutosave } from '../src/lib/projectStorage';
import { roofFaces } from '../src/lib/sceneModel';
import { computeZoneTables, calculationBasis } from '../src/lib/zoneDimensions';
import { planDxf, zoneCsv, importFootprint } from '../src/lib/exchange';
import { buildPlanSheet } from '../src/lib/planSheet';
import { formWith, zonesFor } from './fixtures';

afterEach(() => vi.unstubAllGlobals());

it('a default link beats an autosave but leaves the previous job recoverable', () => {
  const data = new Map<string, string>();
  vi.stubGlobal('window', {
    localStorage: { getItem: data.get.bind(data), setItem: data.set.bind(data) },
    location: { hash: '#' + projectToFragment(DEFAULT_PROJECT) },
  });
  const prior = { ...DEFAULT_PROJECT, form: formWith({ length: 999 }) };
  writeAutosave(prior);
  expect(loadInitialProject().project).toEqual(DEFAULT_PROJECT);
  expect(readAutosave()).toEqual(prior);
  const edited = { ...DEFAULT_PROJECT, form: formWith({ length: 88 }) };
  writeAutosave(edited, DEFAULT_PROJECT);
  expect(previousProjects()).toContainEqual(prior);
  for (let i = 1; i < 25; i++) writeAutosave({ ...edited, form: formWith({ length: i }) });
  expect(previousProjects()).toContainEqual(prior);
  expect(projectFromFragment('#v=2')?.ok).toBe(false);
  expect(projectFromFragment('#length=234')?.ok).toBe(true);
});

it('rejects dimensions that could not be restored', () => {
  for (const bad of [{ pitchDegrees: -5 }, { width: Infinity }, { length: 1e7 }]) {
    const form = formWith({ roofType: 'gable', ...bad });
    expect(computeZones(form).ok).toBe(false);
    expect(parseProject(serializeProject({ ...DEFAULT_PROJECT, form })).ok).toBe(false);
  }
});

it('preserves area across roof classification, orientation, board rounding and face clipping', () => {
  for (const roofType of ['gable', 'hip', 'monoslope'] as const) {
    for (let i = 0; i < 100; i++) {
      const length = 40 + i * 1.25,
        width = 125 - i * 0.75;
      const cutoff = roofType === 'monoslope' ? 3 : 7;
      const pitchDegrees = cutoff + ((i % 3) - 1) * (roofType === 'hip' ? 0 : 0.001);
      const board = i % 2 ? 4 : undefined;
      const result = zonesFor(
        {
          length,
          width,
          roofType,
          pitchDegrees,
          ridgeAlong: i % 2 ? 'width' : 'length',
          monoslopeHighSide: i % 2 ? 'lengthNear' : 'widthFar',
          eaveHeight: i % 4 ? 22 : 100,
        },
        board
      );
      const expected = (length * width) / Math.cos((pitchDegrees * Math.PI) / 180);
      const [report] = computeZoneTables(result, board, 'decimal');
      expect(report!.totals.roof).toBeCloseTo(expected, 6);
      let rendered = 0;
      for (const { corners } of roofFaces(result)) {
        const [a, ...rest] = corners;
        for (let j = 1; j < rest.length; j++) {
          const b = rest[j - 1]!,
            c = rest[j]!;
          const u = b.map((v, k) => v - a![k]!);
          const v = c.map((v, k) => v - a![k]!);
          rendered += Math.hypot(...[0, 1, 2].map((k) => u[k]! * v[(k + 1) % 3]! - v[k]! * u[(k + 1) % 3]!)) / 2;
        }
      }
      expect(rendered).toBeCloseTo(expected, 6);
    }
  }
});

it('imports a rotated rectangle in drawing units and refuses ambiguous or skewed outlines', () => {
  const loop = {
    type: 'PLINE',
    closed: true,
    points: [
      { x: 0, y: 0 },
      { x: 0, y: 1200 },
      { x: 600, y: 1200 },
      { x: 600, y: 0 },
    ],
  };
  const read = (...entities: unknown[]) =>
    importFootprint(
      JSON.stringify({
        format: 'browser-2d-draft',
        units: { drawingUnit: 'inches' },
        entities,
      })
    );
  expect(read(loop)).toMatchObject({ ok: true, project: { basis: 'asce7-22', form: { length: 100, width: 50 } } });
  expect(read(loop, loop).ok).toBe(false);
  expect(read({ ...loop, bulges: [1, 0, 0, 0] }).ok).toBe(false);
  loop.points[2]!.y++;
  expect(read(loop).ok).toBe(false);
});

it('exports full-size plan lines in feet and the reported quantities', () => {
  const result = zonesFor();
  const sheet = buildPlanSheet(result, { mode: 'screen', units: 'decimal' });
  const dxf = planDxf(sheet);
  expect(dxf).toContain('$INSUNITS\r\n70\r\n2');
  expect(dxf).not.toMatch(/NaN|Infinity|undefined/);
  const spans = dxf
    .split('0\r\nLINE\r\n')
    .slice(1)
    .map((s) => {
      const p = s.split('\r\n');
      return Math.abs(Number(p[7]) - Number(p[3]));
    });
  expect(spans.some((n) => Math.abs(n - 120) < 1e-6)).toBe(true);
  const csv = zoneCsv(computeZoneTables(result, undefined, 'decimal'), calculationBasis(result));
  expect(csv).toContain('"Roof total","9600.0000"');
});

it('ASCE names the pitch limit before the 60 ft limit on a steep low gable', () => {
  const outcome = computeZones(formWith({ roofType: 'gable', pitchDegrees: 89, eaveHeight: 22 }), undefined, {
    basis: 'asce7-22',
    layout: 'exact',
  });
  expect(outcome).toMatchObject({ ok: false });
  expect(!outcome.ok && outcome.error).toMatch(/limited to 7°/);
});

it('importing a drawing keeps the basis, units, board width and layout', () => {
  const current = { ...DEFAULT_PROJECT, basis: 'fm1-28', units: 'decimal', boardSize: 8, layout: 'rounded' } as const;
  const drawing = JSON.stringify({
    format: 'browser-2d-draft',
    units: { drawingUnit: 'feet' },
    entities: [{ type: 'PLINE', closed: true, points: [{ x: 0, y: 0 }, { x: 0, y: 40 }, { x: 90, y: 40 }, { x: 90, y: 0 }] }],
  });
  expect(importFootprint(drawing, current)).toMatchObject({
    ok: true,
    project: { basis: 'fm1-28', units: 'decimal', boardSize: 8, layout: 'rounded', form: { length: 40, width: 90 } },
  });
});

it('flags an unreadable link for removal and a fresh start as the default', () => {
  const data = new Map<string, string>();
  const stub = (hash: string) =>
    vi.stubGlobal('window', {
      localStorage: { getItem: data.get.bind(data), setItem: data.set.bind(data) },
      location: { hash },
    });
  stub('#v=9');
  expect(loadInitialProject()).toMatchObject({ badLink: true, isDefault: true, notice: { error: true } });
  stub('#' + projectToFragment(DEFAULT_PROJECT));
  expect(loadInitialProject()).toMatchObject({ badLink: false, hadLink: true, isDefault: false });
  stub('');
  expect(loadInitialProject()).toMatchObject({ badLink: false, isDefault: true });
  writeAutosave({ ...DEFAULT_PROJECT, form: formWith({ length: 77 }) });
  expect(loadInitialProject()).toMatchObject({ isDefault: false });
});
