import type { LowSlopeRoofZoneResult } from './lowSlopeRoofZones.js';
import type { TallRoofZoneResult } from './tallRoofZones.js';
import { roundUpToBoard } from './zoneTypes.js';

// FM128-R01/R02 and ASCE22-R01/R02/R03 share the rectangular construction.
// Edge coverage distinguishes a pair of connected corners from a closed ring.
export function rectangleMeasures(roof: LowSlopeRoofZoneResult | TallRoofZoneResult, board?: number) {
  const { roofLength: L, roofWidth: B, pieces } = roof;
  const has = (id: string) => pieces.some((p) => p.zoneId === id && p.area > 0);
  const tall = roof.kind === 'tall';
  const extent = (nominal: number) => {
    const target = board ? roundUpToBoard(nominal, board) : nominal;
    return { nominal, target, x: Math.min(target, L / 2), y: Math.min(target, B / 2) };
  };
  const leg = extent(tall ? roof.cornerLeg : roof.dEdge);
  const band = extent(tall ? roof.a : roof.dEdge);
  const inner = extent(tall ? 0 : roof.dInterior);
  const thickness = extent(tall ? roof.a : roof.legWidth);
  const strip = Math.min(thickness.x, thickness.y);
  const field = has('1'),
    prime = has("1'");
  // For these symmetric rectangles a Zone 2 piece touching the perimeter
  // leaves a break in the ring. Work in the roof's own local axes.
  const corners = pieces.filter((p) => p.zoneId === '3');
  const origin = corners[0]?.vertices[0];
  const touches = (index: 0 | 1) => {
    if (!origin) return false;
    const edge = corners[0]!.vertices[index === 0 ? 1 : 3]!;
    const dx = edge[0] - origin[0],
      dy = edge[1] - origin[1];
    return pieces.some(
      (p) =>
        p.zoneId === '2' &&
        p.vertices.filter(
          (v) => Math.abs((v[0] - origin[0]) * dy - (v[1] - origin[1]) * dx) < 1e-8 * Math.hypot(dx, dy)
        ).length >= 2
    );
  };
  const layout = prime
    ? 'Interior field'
    : field
      ? 'Field and perimeter'
      : !has('3')
        ? 'Other'
        : !has('2')
          ? 'Entire roof corner'
          : touches(0) || touches(1)
            ? 'Opposing corners meet'
            : 'Continuous corner perimeter';
  return { layout, leg, band, inner, thickness, strip, field, prime, zone2: has('2'), zone3: has('3') };
}
