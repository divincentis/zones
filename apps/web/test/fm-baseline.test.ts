import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { BUILDINGS, formWith, zonesFor } from './fixtures';
import { buildPlanSheet } from '../src/lib/planSheet';
import { computeZoneTables } from '../src/lib/zoneDimensions';
import { parseProject, projectFromFragment } from '../src/lib/project';
import { buildZonePdf } from '../src/lib/pdfExport';

const cases = {
  ...BUILDINGS,
  hip: { roofType: 'hip', pitchDegrees: 5 },
  narrow: { length: 30, width: 50, eaveHeight: 30 },
  rotated: { length: 50, width: 30, eaveHeight: 30 },
  ring: { length: 20, width: 20, eaveHeight: 20 },
  allCorner: { length: 10, width: 10, eaveHeight: 30 },
  fmLowRiseException: { length: 80, width: 200, eaveHeight: 70 },
  board4: {},
  board8: { length: 100, width: 74, eaveHeight: 30 },
} as const;

function capture(name: string, input: Parameters<typeof formWith>[0]) {
  const board = name === 'board4' ? 4 : name === 'board8' ? 8 : undefined;
  const form = formWith(input);

  const r = zonesFor(input, board);
  const roof = r.roof;
  const tables = computeZoneTables(r, board, 'decimal');
  const sheet = buildPlanSheet(r, { mode: 'screen', units: 'decimal' });
  const pdf = buildZonePdf({
    result: r,
    form,
    boardSize: board,
    units: 'decimal',
    view: null,
    zoneHexes: { "1'": '#000000', '1': '#000000', '2': '#000000', '3': '#000000', '4': '#000000', '5': '#000000' },
    lead: 'plan',
    version: '2026-12-17.1',
  });
  return {
    form,
    board: board ?? null,
    method: roof.source,
    regime: 'regime' in roof ? roof.regime : null,
    credit: r.treatment.applied,
    roof: roof.pieces.map((p) => [p.zoneId, p.elevation ?? null, p.area, ...p.vertices.flat()]),
    walls: [r.walls, r.step?.upperWalls].flatMap((w) => w?.pieces.map((p) => Object.values(p)) ?? []),
    tables,
    chains: sheet.chains,
    pdfPages: pdf.getNumberOfPages(),
  };
}
for (const [name, input] of Object.entries(cases))
  it('FM production baseline ' + name, () => {
    const actual = JSON.parse(
      JSON.stringify(capture(name, input), (_, v) => (typeof v === 'number' ? Number(v.toFixed(8)) : v))
    );
    const expected = JSON.parse(readFileSync(new URL('./golden/' + name + '.json', import.meta.url), 'utf8'));
    // V1 files and links must still read as the original FM inputs.
    for (const read of [parseProject(JSON.stringify(expected.file)), projectFromFragment(expected.link)]) {
      expect(read).toMatchObject({
        ok: true,
        project: {
          basis: 'fm1-28',
          layout: actual.board ? 'rounded' : 'exact',
          form: actual.form,
          boardSize: actual.board,
          units: 'decimal',
        },
      });
    }
    delete expected.file;
    delete expected.link;
    delete actual.form;
    delete actual.board;
    const corrections = JSON.parse(readFileSync(new URL('./fm-corrections.json', import.meta.url), 'utf8'));
    for (const [path, replacement] of corrections[name] ?? []) {
      let target = expected;
      for (const key of path.slice(0, -1)) target = target[key];
      target[path.at(-1)] = replacement;
    }
    expect(actual).toEqual(expected);
  });
