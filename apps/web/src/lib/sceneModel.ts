import {
  area,
  isModeledPitched,
  rectFrame,
  resolveRidgeGeometry,
  roofHeightAt,
  worldToLocal,
  type ComputationResult,
  type Vec2,
} from '@zones/engine';
import { planToWorld } from './vec3';

// Clip a convex zone to the half-plane where one eave is nearer than
// another. Points on a hip or ridge belong to both neighboring faces.
function clip(vertices: Vec2[], distance: (p: Vec2) => number): Vec2[] {
  const out: Vec2[] = [];
  vertices.forEach((p, i) => {
    const q = vertices[(i + 1) % vertices.length]!;
    const a = distance(p);
    const b = distance(q);
    if (a <= 0) out.push(p);
    if (a * b < 0) {
      const t = a / (a - b);
      out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
    }
  });
  return out;
}

/** Split only the rendered faces. Areas and zone identities stay with the engine. */
export function roofFaces({ building, roof }: ComputationResult) {
  const height = roofHeightAt(building);
  const frame = rectFrame(building.vertices);
  const u = (p: Vec2) => worldToLocal(frame, p).u;
  const v = (p: Vec2) => worldToLocal(frame, p).v;
  const ends = [u, (p: Vec2) => frame.length - u(p)];
  const sides = [v, (p: Vec2) => frame.width - v(p)];
  const eaves = !isModeledPitched(building)
    ? []
    : building.roofType === 'hip'
      ? [...ends, ...sides]
      : building.roofType === 'gable'
        ? resolveRidgeGeometry(building).ridgeAxis === 'u'
          ? sides
          : ends
        : [];
  return roof.pieces.flatMap((piece) => {
    const faces = eaves.length
      ? eaves.map((edge) =>
          eaves.reduce(
            (poly, other) => (edge === other ? poly : clip(poly, (p) => edge(p) - other(p))),
            piece.vertices
          )
        )
      : [piece.vertices];
    return faces
      .filter((poly) => poly.length >= 3 && area(poly) > 0)
      .map((poly) => ({
        zoneId: piece.zoneId,
        corners: poly.map((p) => planToWorld(p, piece.elevation ?? height(p))),
      }));
  });
}
