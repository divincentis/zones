import type { FootprintNode, Vec2 } from './types.js';
import { rectFrame, worldToLocal } from './geometry.js';
import { resolveMonoslopeGeometry } from './monoslopeGeometry.js';
import { resolveRidgeGeometry } from './ridgeGeometry.js';

/**
 * Where the roof surface actually is, as the zone algorithms model it — the
 * one place that answers "how high is the roof above this plan point", so
 * the walls can be built up to it.
 *
 * Zoning thresholds never change the physical pitch or wall heights.
 */
export const GABLE_LOW_SLOPE_MAX_DEGREES = 7;
export const MONOSLOPE_LOW_SLOPE_MAX_DEGREES = 3;

/** Plan area × this = area measured on the roof surface. 1 for a roof modeled flat. */
export function roofSlopeFactor(node: FootprintNode): number {
  return isModeledPitched(node) ? 1 / Math.cos((node.roof.pitchDegrees * Math.PI) / 180) : 1;
}

export function isModeledPitched(node: FootprintNode): boolean {
  return node.roofType !== 'flat' && node.roof.pitchDegrees > 0;
}

/**
 * Height of the roof surface above a plan point on or inside the footprint,
 * in feet above grade.
 */
export function roofHeightAt(node: FootprintNode): (p: Vec2) => number {
  const eave = node.eaveHeight;
  if (!isModeledPitched(node)) return () => eave;
  const tan = Math.tan((node.roof.pitchDegrees * Math.PI) / 180);

  if (node.roofType === 'hip') {
    const frame = rectFrame(node.vertices);
    return (p) => {
      const { u, v } = worldToLocal(frame, p);
      return eave + Math.max(0, Math.min(u, v, frame.length - u, frame.width - v)) * tan;
    };
  }
  if (node.roofType === 'gable') {
    const { frame, ridgeAxis, perpExtent } = resolveRidgeGeometry(node);
    return (p) => {
      const local = worldToLocal(frame, p);
      const across = ridgeAxis === 'u' ? local.v : local.u;
      const fromEave = Math.min(across, perpExtent - across);
      return eave + Math.min(Math.max(fromEave, 0), perpExtent / 2) * tan;
    };
  }

  const { frame, slopeAxis, highSide, span } = resolveMonoslopeGeometry(node);
  return (p) => {
    const local = worldToLocal(frame, p);
    const along = slopeAxis === 'u' ? local.u : local.v;
    const fromLow = highSide === 'near' ? span - along : along;
    return eave + Math.min(Math.max(fromLow, 0), span) * tan;
  };
}
