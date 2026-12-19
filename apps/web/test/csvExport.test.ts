import { expect, it } from 'vitest';
import { computeZones } from '../src/lib/buildModel';
import { zoneCsv } from '../src/lib/exchange';
import { calculationBasis, computeZoneTables } from '../src/lib/zoneDimensions';
import { formWith, zonesFor } from './fixtures';

it('keeps the CSV basis column short and writes notes as trailing rows', () => {
  const result = zonesFor({ parapetHeight: 3 }, 4);
  const basis = calculationBasis(result);
  const csv = zoneCsv(computeZoneTables(result, 4, 'decimal'), basis, [], ['First note.', 'Second note.']);
  const rows = csv.trimEnd().split('\r\n');
  const zoneRows = rows.slice(1, rows.indexOf(''));
  expect(zoneRows.length).toBeGreaterThan(0);
  for (const row of zoneRows) expect(row.endsWith('"' + basis + '"')).toBe(true);
  expect(rows.slice(-2)).toEqual(['"Note","First note."', '"Note","Second note."']);
});

it('names the board size in the basis only for a board-rounded layout', () => {
  const form = formWith();
  const stamp = (layout: 'exact' | 'rounded') => {
    const outcome = computeZones(form, 4, { basis: 'fm1-28', layout });
    if (!outcome.ok) throw new Error(outcome.error);
    return calculationBasis(outcome.result);
  };
  expect(stamp('exact')).not.toContain('ft boards');
  expect(stamp('rounded')).toContain('rounded (4 ft boards)');
});
