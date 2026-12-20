import { describe, expect, it } from 'vitest';
import { classifyStep, STEP_SEPARATE_TREATMENT_THRESHOLD_FT as CUTOFF } from '@zones/engine';
import { formWith, zonesFor } from './fixtures';
import { formatStepDifference, stepLevelsLookSeparate } from '../src/lib/lengthFormat';
import { keyFigures } from '../src/lib/keyFigures';
import { describeRoofHover } from '../src/lib/hoverInfo';
import { computeZoneTables } from '../src/lib/zoneDimensions';

const shown = (lower: number, upper: number, units: 'feetInches' | 'decimal') =>
  formatStepDifference(classifyStep(lower, upper), CUTOFF, units);

describe('formatStepDifference', () => {
  const cases: Array<[number, string, string]> = [
    [9.99, `under 10'-0"`, '9.99 ft'],
    [9.999, `under 10'-0"`, 'under 10.00 ft'],
    [10, `10'-0"`, '10.00 ft'],
    [10.001, `10'-1"`, '10.00 ft'],
  ];
  for (const [difference, feetInches, decimal] of cases) {
    it(`writes ${difference} ft on the side of the cutoff its treatment is on`, () => {
      expect(shown(22, 22 + difference, 'feetInches')).toBe(feetInches);
      expect(shown(22, 22 + difference, 'decimal')).toBe(decimal);
    });
  }

  it('keeps an ordinary combined difference as a plain length', () => {
    expect(shown(22, 28, 'feetInches')).toBe(`6'-0"`);
    expect(shown(22, 29.9, 'decimal')).toBe('7.90 ft');
  });

  it('writes matching inch offsets ten feet apart as exactly the cutoff', () => {
    for (let inches = 0; inches < 12; inches++) {
      const lower = 22 + inches / 12;
      expect(shown(lower, lower + 10, 'feetInches')).toBe(`10'-0"`);
      expect(shown(lower, lower + 10, 'decimal')).toBe('10.00 ft');
    }
  });

  it('flags rounded levels that look ten feet apart only when they are not', () => {
    expect(stepLevelsLookSeparate(22, 31.99, 'combined', CUTOFF, 'feetInches')).toBe(true);
    expect(stepLevelsLookSeparate(22, 31.99, 'combined', CUTOFF, 'decimal')).toBe(false);
    expect(stepLevelsLookSeparate(22.3, 32.299, 'combined', CUTOFF, 'decimal')).toBe(true);
    expect(stepLevelsLookSeparate(22, 32, 'separate', CUTOFF, 'feetInches')).toBe(false);
  });
});

describe('a step of 22 and 31.99 ft in feet and inches', () => {
  const overrides = { stepEnabled: true, eaveHeight: 22, stepEaveHeight: 31.99 };
  const result = zonesFor(overrides);
  const form = formWith(overrides);
  const { roof } = result;

  it('is still zoned as one roof', () => {
    if (roof.kind !== 'stepped') throw new Error('Expected stepped');
    expect(roof.treatment).toBe('combined');
  });

  it('never calls the difference 10 ft in the report or the hover', () => {
    const { rows, paramLines } = keyFigures(result, form, undefined, 'feetInches');
    const levels = rows.find((r) => r.label === 'Roof levels')!.value;
    expect(levels).toBe(`22'-0" and 32'-0" (each rounded up), under 10'-0" apart`);
    expect(paramLines.join(' ')).toContain(`The roofs differ by under 10'-0": under 10 ft`);
    const hover = describeRoofHover('1', 0, result, 'feetInches');
    expect(hover.note).toContain(`differ by under 10'-0" (< 10 ft)`);
    for (const text of [levels, ...paramLines, hover.note]) expect(text).not.toMatch(/(?<!under )10'-0"/);
  });

  it('changes only the text, not the areas', () => {
    const totals = (units: 'feetInches' | 'decimal') => computeZoneTables(result, undefined, units).map((t) => t.totals);
    expect(totals('feetInches')).toEqual(totals('decimal'));
  });
});
