import { asceGoverningTerm } from './keyFigures';
import { monoslopeSummary } from './zoneDimensions';
import { rectangleMeasures } from '@zones/engine';
import type { AnyZoneId } from './zoneColors';
import type { ComputationResult } from './buildModel';
import { describeBranch } from './terms';
import { formatLength, type LengthUnits } from './lengthFormat';
import {
  isMonoslopeRoofResult,
  isSteepRoofResult,
  isSteppedRoofResult,
  isTallRoofResult,
  pitchBandLabel,
} from './buildModel';

export interface HoverInfo {
  zoneId: AnyZoneId;
  source: 'roof' | 'wall';
  area: number;
  note: string;
}

export function describeRoofHover(
  zoneId: AnyZoneId,
  area: number,
  result: ComputationResult,
  units: LengthUnits
): HoverInfo {
  const len = (feet: number) => formatLength(feet, units);
  const { roof, reference } = result;
  const board = result.layout === 'rounded' ? result.boardSizeFt : undefined;
  const fm = reference.basis === 'fm1-28';
  if (!fm && roof.kind !== 'lowSlope' && roof.kind !== 'tall') throw new Error('Unsupported ASCE roof');
  if (isMonoslopeRoofResult(roof)) {
    const parts = [
      `pitch band ${pitchBandLabel(roof.pitchBand)}`,
      `a = ${len(roof.a.a)} (${describeBranch(roof.a.governingBranch)})`,
    ];
    const summary = monoslopeSummary(roof, units);
    if (zoneId === '3') parts.push(summary.corners);
    if (zoneId === '2') parts.push(summary.bands);
    parts.push(roof.source);
    return { zoneId, source: 'roof', area, note: parts.join(' · ') };
  }

  if (isSteepRoofResult(roof)) {
    const parts = [
      `pitch band ${pitchBandLabel(roof.pitchBand)}`,
      `a = ${len(roof.a.a)} (${describeBranch(roof.a.governingBranch)})`,
    ];
    if (roof.pitchBand === '45+') {
      parts.push('above 45° the roof is zoned as wall construction (FM 1-28 §3.4.6)');
      if (zoneId === '5') {
        parts.push(
          `strip up each rake = a = ${len(roof.rakeBand)}; band at the peak = a vertical drop of ` +
            `${len(roof.ridgeBandDrop ?? 0)} (${len(roof.ridgeOrEaveBand)} in plan each side of the ridge)`
        );
      }
    } else if (zoneId === '3') {
      parts.push(
        roof.pitchBand === '7-27'
          ? `ridge band = a = ${len(roof.ridgeOrEaveBand)} x rake band = a = ${len(roof.rakeBand)} (ridge x rake overlap)`
          : `corner = a x a = ${len(roof.rakeBand)} x ${len(roof.ridgeOrEaveBand)}`
      );
    } else if (zoneId === '2') {
      parts.push(`band width = a = ${len(roof.rakeBand)}`);
    }
    parts.push(roof.source);
    return { zoneId, source: 'roof', area, note: parts.join(' · ') };
  }

  if (isSteppedRoofResult(roof)) {
    const parts = [
      roof.treatment === 'separate'
        ? `roof elevations differ by ${len(roof.heightDifference)} (>= ${roof.threshold} ft) — zoned as two roofs, Fig. 3.2.2b`
        : `roof elevations differ by ${len(roof.heightDifference)} (< ${roof.threshold} ft) — zoned as one roof, Fig. 3.2.2c`,
    ];
    parts.push(
      roof.regions
        .map(
          (r) =>
            `${r.role} h = ${len(r.h)} (${r.regime.regime === 'tall' ? 'tall: band a' : '0.6h'} = ${len(r.dEdge)})`
        )
        .join('; ')
    );
    if (zoneId === '1' || zoneId === "1'") {
      parts.push(
        roof.regions
          .map((r) =>
            r.regime.regime === 'tall'
              ? `${r.role}: no Zone 1' on a tall roof (Fig. 3.2.2f)`
              : `${r.role}: Zone 1' ${r.hasZone1Prime ? 'applies' : 'does not apply'} (least plan dimension ${len(r.lMin)} against 2.4h = ${len(r.wideThreshold)})`
          )
          .join('; ')
      );
    }
    if (roof.hBasis === 'tallerSection') {
      parts.push("combined-roof h taken from the taller section (conservative — the figure doesn't say)");
    }
    parts.push(roof.source);
    return { zoneId, source: 'roof', area, note: parts.join(' · ') };
  }

  const m = rectangleMeasures(roof, board);
  const parts = [roof.source, 'h = ' + len(roof.regime.h), m.layout];
  if (isTallRoofResult(roof))
    parts.push(
      'a = ' +
        len(roof.a) +
        ' (' +
        (fm ? describeBranch(roof.aGoverningBranch) : asceGoverningTerm(roof.aGoverningBranch)) +
        ')'
    );
  if (zoneId === '3' && m.layout !== 'Entire roof corner') {
    parts.push('Strip ' + len(m.strip));
    if (m.layout !== 'Continuous corner perimeter')
      parts.push(
        'Legs along L × B ' + len(m.leg.x) + ' × ' + len(m.leg.y) + ' (nominal ' + len(m.leg.nominal) + ')'
      );
  }
  if (zoneId === '2' && (m.field || m.prime)) parts.push('Applied band ' + len(m.band.y));
  if (zoneId === '1' || zoneId === "1'")
    parts.push(
      m.prime
        ? 'Interior begins at ' + len(m.inner.y)
        : roof.kind === 'lowSlope' && roof.zone1PrimeEligible
          ? "Zone 1' removed by rounding"
          : "Zone 1' absent"
    );
  return { zoneId, source: 'roof', area, note: parts.join(' · ') };
}

export function describeWallHover(
  zoneId: AnyZoneId,
  area: number,
  basis: ComputationResult['reference']['basis'],
  walls: ComputationResult['walls'],
  units: LengthUnits,
  /** Which section's wall this is — set for stepped buildings, where each section has its own `a`. */
  sectionLabel?: string
): HoverInfo {
  const len = (feet: number) => formatLength(feet, units);
  if (!walls.a) throw new Error('Wall zones unavailable');
  const a =
    basis === 'asce7-22'
      ? 'a = ' + len(walls.a.a)
      : `a = ${len(walls.a.a)} (${describeBranch(walls.a.governingBranch)}) · ${walls.source}`;
  return {
    zoneId,
    source: 'wall',
    area,
    note: sectionLabel ? `${sectionLabel}: ${a}` : a,
  };
}
