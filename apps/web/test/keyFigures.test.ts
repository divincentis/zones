import { createElement } from 'react';
import { expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync, readdirSync } from 'node:fs';
import { jsPDF } from 'jspdf';
import { AssumptionsPanel } from '../src/components/AssumptionsPanel';
import { buildZonePdf } from '../src/lib/pdfExport';
import { formWith, zonesFor } from './fixtures';
import type { ComputationResult, FormState } from '../src/lib/buildModel';
import { keyFigures } from '../src/lib/keyFigures';
import { computeZones } from '../src/lib/buildModel';
import { describeRoofHover, describeWallHover } from '../src/lib/hoverInfo';
import { pdfSafe } from '../src/lib/pdfText';

function capture(result: ComputationResult, form: FormState, boardSize?: number) {
  const props = { result, form, units: 'decimal' as const };
  const panel = renderToStaticMarkup(
    createElement(AssumptionsPanel, { ...props, hovered: null, boardSize: boardSize ?? null })
  );
  const figures = panel.split('<dl class="results-figures">')[1]?.split('</dl>')[0];
  // Capture the exact PDF text after character conversion, before line wrapping.
  const spy = vi.spyOn(jsPDF.API, 'splitTextToSize');
  try {
    const doc = buildZonePdf({
      ...props,
      boardSize,
      view: null,
      zoneHexes: {
        "1'": '#000000',
        '1': '#000000',
        '2': '#000000',
        '3': '#000000',
        '4': '#000000',
        '5': '#000000',
      },
      lead: 'plan',
      version: 'test',
    });
    const wrapped = spy.mock.calls.map(([line]) => line);
    // The plan notice precedes the parameters. The units note closes them.
    const lines = wrapped.slice(1, wrapped.indexOf('Lengths are in decimal feet.') + 1);
    return { figures, lines, panel, pdf: doc.internal.pages.flat().join('\n') };
  } finally {
    spy.mockRestore();
  }
}

const golden = new URL('./golden/', import.meta.url);
const snapshot = new URL('./fm-key-figures.json', import.meta.url);
it('preserves FM panel markup and PDF parameter lines', () => {
  const actual = Object.fromEntries(
    readdirSync(golden)
      .filter((name) => name.endsWith('.json'))
      .map((name) => {
        const { form, boardSize } = JSON.parse(readFileSync(new URL(name, golden), 'utf8')).file;
        const { figures, lines } = capture(zonesFor(form, boardSize ?? undefined), form, boardSize ?? undefined);
        expect(figures).toBeTruthy();
        expect(lines.length).toBeGreaterThan(3);
        return [name, { figures, lines }];
      })
  );
  expect(actual).toEqual(JSON.parse(readFileSync(snapshot, 'utf8')));
});

function analyze(
  input: Partial<FormState>,
  board?: number,
  basis: ComputationResult['reference']['basis'] = 'asce7-22'
) {
  const form = formWith(input);
  const outcome = computeZones(form, board, { basis });
  if (!outcome.ok) throw new Error(outcome.error);
  const result = outcome.result;
  const { rows } = keyFigures(result, form, board, 'decimal');
  return { result, form, rows, values: Object.fromEntries(rows.map((r) => [r.label, r.value])) };
}
const large = { length: 600, width: 1000, eaveHeight: 30 };
const mono = { length: 200, width: 100, eaveHeight: 30, roofType: 'monoslope', pitchDegrees: 3 } as const;
const tall = { length: 80, width: 200, eaveHeight: 70 };
it('explains the low-slope figure and eligibility in both outputs', () => {
  const { result, form, rows, values } = analyze(large);
  expect(values).toEqual({
    'Roof height h': '30.00 ft at eave',
    'Roof figure': 'ASCE 7-22 Fig 30.3-2A — h ≤ 60 ft',
    'Zone 2 width': '0.6h = 18.00 ft',
    'Zone 3 legs': '0.6h × 0.2h = 18.00 ft × 6.00 ft',
    'Zone 1 boundary': '1.2h = 36.00 ft',
    'Zone 1′': 'Present — least dimension 600.00 ft vs 2.4h = 72.00 ft',
    Layout: 'Interior field',
    Walls: 'Wall zones unavailable in preliminary ASCE mode',
    Rules: result.reference.ruleIds.join(', '),
    Status: 'Preliminary — verify independently',
  });
  const { figures, lines } = capture(result, form);
  for (const { label, value } of rows) {
    expect(figures).toContain(value);
    expect(lines).toContain(pdfSafe(label + ': ' + value));
  }
});
it('reports meeting corners, a continuous perimeter and removal by rounding', () => {
  const narrow = analyze({ length: 30, width: 50, eaveHeight: 30 });
  expect(narrow.values.Layout).toContain('Opposing corners meet');
  expect(narrow.result.roof.pieces.some((p) => p.zoneId === '1')).toBe(false);
  expect(narrow.values['Zone 3 legs']).toContain('15.00 ft × 18.00 ft (applied L × B)');
  expect(analyze({ length: 20, width: 20, eaveHeight: 20 }).values.Layout).toMatch(/continuous .* perimeter/);
  const rounded = analyze({ length: 100, width: 74, eaveHeight: 30 }, 8);
  expect(rounded.values['Zone 1′']).toBe('Removed by rounding — least dimension 74.00 ft vs 2.4h = 72.00 ft');
  expect(rounded.values['Zone 2 width']).toBe('0.6h = 24.00 ft (min 18.00 ft)');
});
it('explains both tall governing terms and the disabled alternative', () => {
  expect(analyze(tall).values).toMatchObject({
    'Roof figure': 'ASCE 7-22 Fig 30.4-1 — h > 60 ft',
    a: 'max(0.1 × least dimension, 3 ft) = 8.00 ft (0.1 × least dimension governs)',
    'Zone 3 legs': '2a × a = 16.00 ft × 8.00 ft',
    'Zone 2 width': 'a = 8.00 ft',
    'Zone 1′': 'None above 60 ft',
    Note: 'ASCE alternative below 90 ft not enabled',
  });
  expect(analyze({ ...tall, length: 12, width: 80 }).values.a).toContain('3.00 ft (3 ft minimum governs)');
  expect(analyze({ ...tall, eaveHeight: 90 }).values.Note).toBeUndefined();
});
it('shows both eaves using the actual slope span', () => {
  expect(analyze(mono).values['Roof height h']).toBe('30.00 ft at low eave (high eave 35.24 ft)');
  expect(analyze({ ...mono, monoslopeHighSide: 'widthNear' }).values['Roof height h']).toContain(
    'high eave 40.48 ft'
  );
});
for (const basis of ['asce7-22', 'fm1-28'] as const)
  for (const [name, input] of Object.entries({ large, tall, mono, high: { ...tall, eaveHeight: 100 } })) {
    it(basis + ' keeps ' + name + ' panel, PDF and hover wording on basis', () => {
      const { result, form, rows } = analyze(input, undefined, basis);
      const asce = basis === 'asce7-22';
      const foreign = asce ? /Fig\. 3\.|FM|1-28|0\.4h/ : /ASCE/;
      // H3 tests the explicit comparison itself. Remove just that warning to detect any extra reference.
      const clean = {
        ...result,
        reference: {
          ...result.reference,
          warnings: result.reference.warnings.filter((w) => !w.startsWith('Between')),
        },
      };
      const { panel, pdf, lines } = capture(clean, form);
      for (const text of [panel, pdf, lines.join(' '), JSON.stringify(rows)]) expect(text).not.toMatch(foreign);
      if (asce) expect(pdf).toContain(result.roof.source);
      for (const zone of ['1', '2', '3'] as const) {
        const { note } = describeRoofHover(zone, 0, result, 'decimal');
        expect(note).not.toMatch(foreign);
        expect(note).toContain(result.roof.source);
      }
    });
  }
it('synthetic walls cannot select FM figures or wording', () => {
  const { result, form, rows } = analyze(large, 8);
  const walls = zonesFor(large).walls;
  expect(walls.a).toBeDefined();
  const future = { ...result, walls };
  expect(keyFigures(future, form, 8, 'decimal').rows).toEqual(rows);
  const { panel, pdf } = capture(future, form, 8);
  expect(panel + pdf + describeWallHover('5', 0, result.reference.basis, walls, 'decimal').note).not.toMatch(
    /FM|1-28|Fig\. 3\.|Wall strips stay exact/
  );
});
