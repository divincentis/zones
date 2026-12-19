import {
  PARAPET_CORNER_CREDIT_THRESHOLD_FT,
  computeLowSlopeRoofZones,
  type LowSlopeRoofZoneResult,
} from './lowSlopeRoofZones.js';
import { computeTallRoofZones, type TallRoofZoneResult } from './tallRoofZones.js';
import { computeSteepRoofZones, type SteepRoofZoneResult } from './steepRoofZones.js';
import { computeMonoslopeRoofZones, type MonoslopeRoofZoneResult } from './monoslopeRoofZones.js';
import { computeSteppedRoofZones, type SteppedRoofZoneResult } from './steppedRoofZones.js';
import { computeSteppedWallZones } from './steppedWallZones.js';
import { computeWallZones, type WallZoneResult } from './wallZones.js';
import type { FootprintNode, BuildingModel } from './types.js';
import { heightRegime } from './heightRegime.js';
import { GABLE_LOW_SLOPE_MAX_DEGREES, MONOSLOPE_LOW_SLOPE_MAX_DEGREES, roofSlopeFactor } from './roofSurface.js';

export type RoofZoneResult =
  | LowSlopeRoofZoneResult
  | TallRoofZoneResult
  | SteepRoofZoneResult
  | MonoslopeRoofZoneResult
  | SteppedRoofZoneResult;

export interface StepResult {
  /** The taller section. `building` on the result is always the lower one. */
  upper: FootprintNode;
  upperWalls: WallZoneResult;
  treatment: SteppedRoofZoneResult['treatment'];
  heightDifference: number;
}

import { asceRoof } from './asce.js';

export const ENGINE_VERSION = '2.0.0';
export type Basis = 'asce7-22' | 'fm1-28';
export interface AnalysisOptions {
  basis: Basis;
  layout?: 'exact' | 'rounded';
  boardSizeFt?: number;
  applyParapetTreatment?: boolean;
  applicationVersion?: string;
}
export interface LayoutResult {
  walls: WallZoneResult | { source: 'Unavailable'; pieces: never[]; a?: never };
  /** The only section for a plain building; the LOWER section when stepped. */
  building: FootprintNode;
  roof: RoofZoneResult;

  step?: StepResult;
}

/**
 * One zone's total area across the whole building, each piece measured on the
 * surface it lies on. Sums roof and walls together because a zone id is not
 * confined to one of them: a gable steeper than 45° is zoned as wall
 * construction, so its roof slopes carry Zones 4 and 5 too.
 */
export function zoneSurfaceArea(result: ComputationResult, zoneId: string): number {
  const sum = (pieces: Array<{ zoneId: string; area: number }>) =>
    pieces.filter((p) => p.zoneId === zoneId).reduce((total, p) => total + p.area, 0);
  return (
    roofSlopeFactor(result.building) * sum(result.roof.pieces) +
    sum(result.walls.pieces) +
    (result.step ? sum(result.step.upperWalls.pieces) : 0)
  );
}

/** Shared entry point for both single and adjoining rectangular sections. */
function analyzeLayout({ structures, aBasis }: BuildingModel, asce: boolean, boardSize?: number): LayoutResult {
  const [building, second] = structures;
  if (!building || structures.length > 2) throw new Error('Expected one or two sections.');
  if (boardSize !== undefined && (!Number.isFinite(boardSize) || boardSize <= 0))
    throw new Error('Invalid board width.');
  for (const node of structures) {
    const pitch = node.roof.pitchDegrees;
    if (!(pitch >= 0 && pitch < 90)) throw new Error('Roof pitch must be at least 0° and under 90°.');
    if (!(node.eaveHeight > 0 && Number.isFinite(node.eaveHeight))) throw new Error('Invalid eave height.');
    if (second && node.roofType !== 'flat') throw new Error('Stepped sections must be flat.');
  }
  if (asce) {
    if (second) throw new Error('ASCE 7-22 stepped roofs are pending verification.');
    return { building, roof: asceRoof(building, boardSize), walls: { source: 'Unavailable', pieces: [] } };
  }
  if (second) {
    const roof = computeSteppedRoofZones([building, second], aBasis, boardSize);
    // computeSteppedRoofZones identifies lower/upper by elevation, which may
    // not be the order they were passed in — follow its answer rather than
    // assuming the primary section is the lower one.
    const lowerIsPrimary = roof.lower.id === building.id;
    const lower = lowerIsPrimary ? building : second;
    const upper = lowerIsPrimary ? second : building;
    const walls = computeSteppedWallZones(lower, upper, roof.abutment, roof.lower.elevation, aBasis);
    return {
      building: lower,
      roof,
      walls: walls.sections[0].walls,
      step: {
        upper,
        upperWalls: walls.sections[1].walls,
        treatment: roof.treatment,
        heightDifference: roof.heightDifference,
      },
    };
  }

  const pitch = building.roof.pitchDegrees;
  // Which low-slope figure applies turns on height, not just slope: Fig.
  // 3.2.2a stops at 60 ft (90 ft where h/w <= 1) and Fig. 3.2.2f takes over.
  const lowSlope = (): RoofZoneResult =>
    heightRegime(building, aBasis).regime === 'tall'
      ? computeTallRoofZones(building, aBasis, boardSize)
      : computeLowSlopeRoofZones(building, aBasis, boardSize);
  let roof: RoofZoneResult;
  if (building.roofType === 'monoslope') {
    // §3.4.1.A: monoslope ≤3° is treated the same as low-slope gable;
    // 3°-30° uses its own figures (Fig 3.4.1a/b) — a narrower low-slope
    // cutoff than gable/hip's 7°.
    roof =
      pitch <= MONOSLOPE_LOW_SLOPE_MAX_DEGREES
        ? lowSlope()
        : computeMonoslopeRoofZones(building, aBasis, boardSize);
  } else {
    roof = pitch <= GABLE_LOW_SLOPE_MAX_DEGREES ? lowSlope() : computeSteepRoofZones(building, aBasis, boardSize);
  }
  const walls = computeWallZones(building, aBasis);
  return { building, roof, walls };
}

export interface ComputationResult extends LayoutResult {
  exact: LayoutResult;
  rounded?: LayoutResult;
  layout: 'exact' | 'rounded';
  boardSizeFt?: number;
  treatment: { eligible: boolean; applied: boolean };
  reference: {
    basis: Basis;
    standard: string;
    revision: string;
    engineVersion: string;
    applicationVersion?: string;
    ruleIds: string[];
    assumptions: string[];
    warnings: string[];
    verificationStatus: string;
    method: string;
  };
}

// Keep the positional FM contract while new callers choose their basis.
// FM128-P01 changes treatment quantities only. Never overwrite geometric IDs.
export function analyzeBuilding(
  model: BuildingModel,
  options: AnalysisOptions | number = { basis: 'fm1-28' }
): ComputationResult {
  const opts: AnalysisOptions = typeof options === 'number' ? { basis: 'fm1-28', boardSizeFt: options } : options;
  const { basis, boardSizeFt, applicationVersion } = opts;
  const asce = basis === 'asce7-22';
  if (!asce && basis !== 'fm1-28') throw new Error('Unsupported basis.');
  const layout = opts.layout ?? (boardSizeFt === undefined ? 'exact' : 'rounded');
  if (layout !== 'exact' && layout !== 'rounded') throw new Error('Unsupported layout.');
  if (layout === 'rounded' && boardSizeFt === undefined) throw new Error('Rounded layout requires board width.');
  const parapets = model.structures.map(
    (n) => n.roof.parapet ?? { heightFt: n.roof.parapetHeight ?? 0, continuous: false }
  );
  if (parapets.some((p) => !Number.isFinite(p.heightFt) || p.heightFt < 0 || typeof p.continuous !== 'boolean'))
    throw new Error('Invalid parapet.');
  const run = (board?: number) => analyzeLayout(model, asce, board);
  const exact = run(),
    rounded = boardSizeFt === undefined ? undefined : run(boardSizeFt);
  const active = layout === 'rounded' ? rounded! : exact;
  const { roof, building } = active;
  const eligible =
    !asce &&
    model.structures.every((n) => n.roofType === 'flat') &&
    parapets.every((p) => p.heightFt >= PARAPET_CORNER_CREDIT_THRESHOLD_FT && p.continuous);
  const applied = eligible && opts.applyParapetTreatment === true;
  const assumptions = [
    roof.kind === 'stepped'
      ? 'Step dimension basis ' + model.aBasis + '.'
      : 'Least dimension uses the shorter rectangle side (' + model.aBasis + ').',
  ];
  const warnings: string[] = [];
  if (roof.kind === 'lowSlope' || roof.kind === 'tall') {
    const { h, w } = roof.regime;
    assumptions.push(
      'h = ' +
        h +
        ' ft at ' +
        (building.roofType === 'monoslope' ? 'low eave' : 'eave') +
        ' above grade. Least dimension ' +
        Number(w.toFixed(4)) +
        ' ft.'
    );
    if (h > 60 && h < 90 && h <= w && building.roofType === 'flat')
      warnings.push(
        asce
          ? 'Between 60 and 90 ft with h/w ≤ 1, FM 1-28 would use height-based bands here. The ASCE alternative below 90 ft is disabled, so the a-based layout applies.'
          : 'Between 60 and 90 ft with h/w ≤ 1, FM 1-28 uses height-based bands. ASCE 7-22 in this tool uses the a-based layout above 60 ft.'
      );
  }
  if (asce && building.roofType !== 'flat')
    warnings.push('Provisional low-slope interpretation. Confirm pitch and height applicability.');
  if (asce)
    warnings.push(
      'Preliminary roof geometry only. Verify governing requirements independently. Wall zones unavailable.'
    );
  if (parapets.some((p) => p.heightFt > 0))
    assumptions.push(
      'Parapets ' +
        parapets
          .map((p) => p.heightFt + ' ft ' + (p.continuous ? 'continuous' : 'continuity unconfirmed'))
          .join(', ') +
        '. ' +
        (asce
          ? 'ASCE treatment disabled.'
          : applied
            ? 'Use Zone 2 values in Zone 3.'
            : eligible
              ? 'Eligible, treatment off.'
              : 'No credit. Requires a continuous 3 ft minimum on every flat section.')
    );
  if (opts.applyParapetTreatment && !eligible)
    warnings.push('Requested parapet treatment unavailable. Standard quantities retained.');
  const ruleIds = asce
    ? ['ASCE22-H01', 'ASCE22-A01', ...(roof.kind === 'tall' ? ['ASCE22-R03'] : ['ASCE22-R01', 'ASCE22-R02'])]
    : [
        'FM128-W01',
        ({ lowSlope: 'FM128-R01', tall: 'FM128-R02', stepped: 'FM128-S01' } as Record<string, string>)[
          roof.kind
        ] ?? 'FM128-G01',
      ];
  if (parapets.some((p) => p.heightFt > 0))
    ruleIds.push(asce ? (roof.kind === 'tall' ? 'ASCE22-P02' : 'ASCE22-P01') : 'FM128-P01');
  return {
    ...active,
    exact,
    rounded,
    layout,
    boardSizeFt,
    treatment: { eligible, applied },
    reference: {
      basis,
      standard: asce ? 'ASCE 7-22' : 'FM 1-28',
      revision: asce ? '2022' : 'April 2026',
      engineVersion: ENGINE_VERSION,
      applicationVersion,
      method: roof.source,
      verificationStatus: asce
        ? 'Preliminary'
        : roof.kind === 'stepped'
          ? 'Check step assumptions'
          : 'FM geometry',
      ruleIds,
      assumptions,
      warnings,
    },
  };
}
