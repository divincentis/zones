import { describe, expect, it } from 'vitest';
import { formWith } from './fixtures';
import { boardRoundingApplies, computeZones, type ComputationResult } from '../src/lib/buildModel';
import {
  calculationBasis,
  comparisonRows,
  computeZoneTables,
  reportNotes,
  tablesToTsv,
} from '../src/lib/zoneDimensions';
import { keyFigures } from '../src/lib/keyFigures';
import { zoneCsv, planDxf } from '../src/lib/exchange';
import { buildPlanSheet } from '../src/lib/planSheet';
import { buildZonePdf } from '../src/lib/pdfExport';

// Above 45° a gable is zoned as wall construction and nothing on it is ever
// rounded to boards, so a board width must not be claimed anywhere.
const gable = (pitchDegrees: number) =>
  formWith({ roofType: 'gable', length: 120, width: 70, pitchDegrees });

function zones(pitchDegrees: number, layout: 'exact' | 'rounded' = 'rounded'): ComputationResult {
  const outcome = computeZones(gable(pitchDegrees), 8, { basis: 'fm1-28', layout });
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.result;
}

/** Everything a person can read or export about the result, as one string. */
function everythingSaid(result: ComputationResult, pitchDegrees: number): string {
  const board = result.layout === 'rounded' ? result.boardSizeFt : undefined;
  const tables = computeZoneTables(result, board, 'decimal');
  const basis = calculationBasis(result);
  const comparison = comparisonRows(result, 'decimal');
  const notes = reportNotes(result);
  const { rows, paramLines } = keyFigures(result, gable(pitchDegrees), board, 'decimal');
  const sheet = buildPlanSheet(result, { mode: 'screen', units: 'decimal', page: { width: 1200, height: 900 } });
  const pdf = buildZonePdf({
    result,
    form: gable(pitchDegrees),
    boardSize: board,
    units: 'decimal',
    view: null,
    zoneHexes: { "1'": '#000', '1': '#000', '2': '#000', '3': '#000', '4': '#000', '5': '#000' },
    lead: 'plan',
    version: 'test',
  });
  return [
    zoneCsv(tables, basis, comparison, notes),
    tablesToTsv(tables) + [basis, ...notes, ...comparison.map((row) => row.join('\t'))].join('\n'),
    planDxf(sheet),
    ...rows.map((r) => r.label + ' ' + r.value),
    ...paramLines,
    pdf.output(),
  ].join('\n');
}

describe('board rounding on a gable over 45°', () => {
  for (const pitch of [45.01, 60]) {
    for (const layout of ['rounded', 'exact'] as const) {
      it(`lays out exact and claims no rounding at ${pitch}° (${layout} chosen)`, () => {
        const result = zones(pitch, layout);
        expect(boardRoundingApplies(result)).toBe(false);
        expect(result.layout).toBe('exact');
        expect(result.rounded).toBeUndefined();
        expect(result.boardSizeFt).toBeUndefined();
        const exact = computeZones(gable(pitch));
        if (!exact.ok) throw new Error(exact.error);
        expect(result.roof).toEqual(exact.result.roof);
        expect(result.walls).toEqual(exact.result.walls);
        expect(comparisonRows(result, 'decimal')).toEqual([]);
        const said = everythingSaid(result, pitch);
        expect(said).not.toMatch(/board|rounded|\(min /i);
      });
    }
  }

  it('still rounds at exactly 45°', () => {
    const result = zones(45);
    expect(boardRoundingApplies(result)).toBe(true);
    expect(result.layout).toBe('rounded');
    expect(result.boardSizeFt).toBe(8);
    expect(everythingSaid(result, 45)).toMatch(/8\.00 ft \(min 7\.00 ft\)/);
  });

  it("gives H2's applied widths back at 20°", () => {
    const result = zones(20);
    expect(result.layout).toBe('rounded');
    if (result.roof.kind !== 'gable') throw new Error('Expected gable');
    expect(result.roof.applied).toEqual({ rake: 8, ridgeOrEave: 8 });
    expect(comparisonRows(result, 'decimal').length).toBeGreaterThan(0);
  });
});
