import { it, expect } from 'vitest';
import { stepReview, cornerReview } from '../src/asceReview.js';
it('ASCE22-S01 records the illustrated transition without dispatching a public layout', () => {
  expect(stepReview(40, 20)).toEqual({
    upperBandFt: 24,
    lowerBandFt: 12,
    transitionFt: 30,
    lowerStripFt: 4,
    intersectionTreatment: { '3': '2', '2': '1' },
    requiresReview: true,
  });
  expect(() => stepReview(61, 30)).toThrow();
});
it('ASCE22-I01 keeps offset and angle review separate from approval', () => {
  expect(cornerReview(100, 20, 8, 90, false)).toEqual({ a: 8, candidate: true, approvedCandidate: false });
  expect(cornerReview(100, 20, 8.01, 134.99, true).candidate).toBe(false);
  expect(cornerReview(100, 20, undefined, 135, true).approvedCandidate).toBe(true);
  expect(cornerReview(100, 20, undefined, 135, false).approvedCandidate).toBe(false);
});
