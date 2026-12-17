import { computeLowSlopeRoofZones, type LowSlopeRoofZoneResult } from './lowSlopeRoofZones.js';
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

// Edition of docs/reference/FMDS0128.txt used for the existing zone figures.
const reference = { standard: 'FM 1-28', revision: 'April 2026' } as const;

export interface ComputationResult {
  reference: typeof reference;
  /** The only section for a plain building; the LOWER section when stepped. */
  building: FootprintNode;
  roof: RoofZoneResult;
  walls: WallZoneResult;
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
export function analyzeBuilding({ structures, aBasis }: BuildingModel, boardSize?: number): ComputationResult {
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
      reference,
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
  return { reference, building, roof, walls };
}
