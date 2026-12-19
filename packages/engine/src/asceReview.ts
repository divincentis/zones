// Research fixtures only. Intentionally excluded from the package entry point
// and analysis dispatcher until figure notes and applicability are reviewed.
export function stepReview(upperFt: number, lowerFt: number) {
  // ASCE22-S01, Elevate p21. Dimensions for the illustrated full-width step.
  if (!(upperFt <= 60 && upperFt > lowerFt && lowerFt > 0)) throw Error('Outside step example scope');
  return {
    upperBandFt: 0.6 * upperFt,
    lowerBandFt: 0.6 * lowerFt,
    transitionFt: 1.5 * (upperFt - lowerFt),
    lowerStripFt: 0.2 * lowerFt,
    intersectionTreatment: { '3': '2', '2': '1' },
    requiresReview: true,
  } as const;
}

export function cornerReview(
  lhdFt: number,
  hFt: number,
  offsetFt: number | undefined,
  angleDeg: number,
  approved: boolean
) {
  // ASCE22-I01, Elevate p20. This a is specific to offsets.
  if (
    ![lhdFt, hFt, angleDeg].every((v) => Number.isFinite(v) && v > 0) ||
    hFt > 60 ||
    angleDeg >= 180 ||
    (offsetFt !== undefined && (!Number.isFinite(offsetFt) || offsetFt < 0))
  )
    throw Error('Outside corner example scope');
  const a = Math.max(Math.min(0.1 * lhdFt, 0.4 * hFt), 0.04 * lhdFt, 3);
  const candidate = (offsetFt !== undefined && offsetFt <= a) || angleDeg >= 135;
  return { a, candidate, approvedCandidate: approved === true && candidate };
}
