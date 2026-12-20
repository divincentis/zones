import {
  analyzeBuilding,
  type AnalysisOptions,
  type RoofZoneResult,
  type ComputationResult,
  type FootprintNode,
  type HeightRegimeResult,
  type MonoslopeRoofZoneResult,
  type SteepRoofZoneResult,
  type SteppedRoofZoneResult,
  type TallRoofZoneResult,
  type Vec2,
} from '@zones/engine';
import { formatLength, type LengthUnits } from './lengthFormat';

import { APP_VERSION } from '../version';
import { checkProject } from './project';
import type { FormState } from './form';
export * from './form';

export function buildFootprint(form: FormState): FootprintNode {
  const vertices: Vec2[] = [
    [0, 0],
    [form.length, 0],
    [form.length, form.width],
    [0, form.width],
  ];

  if (form.roofType === 'gable' || form.roofType === 'hip') {
    const ridgeLine: [Vec2, Vec2] =
      form.ridgeAlong === 'length'
        ? [
            [0, form.width / 2],
            [form.length, form.width / 2],
          ]
        : [
            [form.length / 2, 0],
            [form.length / 2, form.width],
          ];
    return {
      id: 'building-1',
      vertices,
      eaveHeight: form.eaveHeight,
      roofType: form.roofType,
      // Overhang and parapet are not yet modeled for gable/hip roofs
      // (engine limitation — see scope doc §10.1) — kept at 0 regardless of
      // form state so the UI never implies they're applied.
      roof: {
        ridgeLine,
        pitchDegrees: form.pitchDegrees,
        overhangDepth: 0,
        parapetHeight: 0,
      },
    };
  }

  if (form.roofType === 'monoslope') {
    const highEdge: [Vec2, Vec2] =
      form.monoslopeHighSide === 'lengthNear'
        ? [
            [0, 0],
            [form.length, 0],
          ]
        : form.monoslopeHighSide === 'lengthFar'
          ? [
              [0, form.width],
              [form.length, form.width],
            ]
          : form.monoslopeHighSide === 'widthNear'
            ? [
                [0, 0],
                [0, form.width],
              ]
            : [
                [form.length, 0],
                [form.length, form.width],
              ];
    return {
      id: 'building-1',
      vertices,
      eaveHeight: form.eaveHeight,
      roofType: 'monoslope',
      roof: {
        highEdge,
        pitchDegrees: form.pitchDegrees,
        overhangDepth: 0,
        parapetHeight: 0,
      },
    };
  }

  return {
    id: 'building-1',
    vertices,
    eaveHeight: form.eaveHeight,
    roofType: 'flat',
    roof: {
      pitchDegrees: 0,
      // The engine rejects overhangs on stepped buildings. The field is hidden
      // while the step is on, so ignore it rather than block the building, but
      // keep the stored value so turning the step off restores it.
      overhangDepth: form.stepEnabled ? 0 : form.overhangDepth,
      parapetHeight: form.parapetHeight,
      parapet: { heightFt: form.parapetHeight, continuous: form.parapetContinuous },
    },
  };
}

/**
 * The abutting second section, placed against one wall of the primary
 * rectangle. Both sections are flat: FM 1-28 Fig. 3.2.2b/c cover "adjoining
 * low-sloped roofs" only, so the form forces roofType flat when a step is on
 * (see BuildingForm) rather than collecting a pitch the engine would reject.
 */
export function buildStepSection(form: FormState): FootprintNode {
  const { length, width, stepDepth: d, stepSpan: s, stepOffset: o } = form;
  const vertices: Vec2[] =
    form.stepEdge === 'widthFar'
      ? [
          [length, o],
          [length + d, o],
          [length + d, o + s],
          [length, o + s],
        ]
      : form.stepEdge === 'widthNear'
        ? [
            [-d, o],
            [0, o],
            [0, o + s],
            [-d, o + s],
          ]
        : form.stepEdge === 'lengthFar'
          ? [
              [o, width],
              [o + s, width],
              [o + s, width + d],
              [o, width + d],
            ]
          : [
              [o, -d],
              [o + s, -d],
              [o + s, 0],
              [o, 0],
            ];

  return {
    id: 'building-2',
    vertices,
    eaveHeight: form.stepEaveHeight,
    roofType: 'flat',
    roof: {
      pitchDegrees: 0,
      // Overhangs are rejected for stepped buildings by the engine (no source
      // figure shows one at an abutment), so never pass the primary's through.
      overhangDepth: 0,
      parapetHeight: form.stepParapetHeight,
      parapet: { heightFt: form.stepParapetHeight, continuous: form.stepParapetContinuous },
    },
  };
}

export type { ComputationResult, RoofZoneResult, StepResult } from '@zones/engine';
export { zoneSurfaceArea } from '@zones/engine';

export function isSteepRoofResult(roof: RoofZoneResult): roof is SteepRoofZoneResult {
  return roof.kind === 'gable';
}

/**
 * Whether a board width changes anything on this building. Above 45° a gable
 * is zoned as wall construction (FM 1-28 §3.4.6), and wall zones are never
 * rounded to boards, so neither its roof nor its walls are. Decided from the
 * branch the engine took, not from equal areas: a valid rounding can leave a
 * figure where it was.
 */
export function boardRoundingApplies(result: ComputationResult): boolean {
  return !(isSteepRoofResult(result.roof) && result.roof.pitchBand === '45+');
}

export function isMonoslopeRoofResult(roof: RoofZoneResult): roof is MonoslopeRoofZoneResult {
  return roof.kind === 'monoslope';
}

export function isSteppedRoofResult(roof: RoofZoneResult): roof is SteppedRoofZoneResult {
  return roof.kind === 'stepped';
}

/** Why a building falls under the low-slope figure it does, in the terms of FM 1-28 §3.2.2's height limit. */
export function heightRegimeReason(regime: HeightRegimeResult, units: LengthUnits): string {
  const h = `h is ${formatLength(regime.h, units)}`;
  const ratio = `h/w is ${(regime.h / regime.w).toFixed(2)}`;
  switch (regime.clause) {
    case 'ASCE h>60':
      return h + ', above 60 ft';
    case 'h<=60':
      return `${h}, within 60 ft`;
    case 'h<90, h/w<=1':
      return `${h}, under 90 ft, and ${ratio}, within 1`;
    case 'h>60, h/w>1':
      return `${h}, over 60 ft, and ${ratio}, over 1`;
    case 'h>=90':
      return `${h}, 90 ft or more`;
  }
}

/** A steep-roof pitch band as prose: '7-27°', or 'over 45°' for the open-ended one. */
export function pitchBandLabel(band: string): string {
  return band === '45+' ? 'over 45°' : `${band}°`;
}

export function isTallRoofResult(roof: RoofZoneResult): roof is TallRoofZoneResult {
  return roof.kind === 'tall';
}

export type ComputationOutcome = { ok: true; result: ComputationResult } | { ok: false; error: string };

export function computeZones(
  form: FormState,
  boardSize?: number,
  options: AnalysisOptions = { basis: 'fm1-28' }
): ComputationOutcome {
  try {
    if (form.pitchDegrees < 0) return { ok: false, error: 'Roof pitch must be at least 0°.' };
    const checked = checkProject({ form, boardSize });
    if (!checked.ok) return { ok: false, error: checked.error };
    const structures = [buildFootprint(form)];
    if (form.stepEnabled) structures.push(buildStepSection(form));
    const analyze = (board: number | undefined, layout = options.layout) =>
      analyzeBuilding(
        { structures, aBasis: form.aBasis },
        {
          applicationVersion: APP_VERSION,
          applyParapetTreatment: form.applyParapetTreatment,
          boardSizeFt: board,
          ...options,
          layout,
        }
      );
    const result = analyze(boardSize);
    // Nothing on this building is rounded to boards (see boardRoundingApplies),
    // so lay it out exact: a rounded layout would only repeat the exact one
    // while every table, note and export claimed it was rounded. The caller's
    // board width and layout choice are left alone for when it applies again.
    if (boardSize !== undefined && !boardRoundingApplies(result)) return { ok: true, result: analyze(undefined, 'exact') };
    return { ok: true, result };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error && err.message.startsWith('ASCE')
          ? err.message
          : explainFailure(form, err, options.basis),
    };
  }
}

/**
 * Why a building could not be zoned, for the person who entered it. The
 * engine's own messages are written for whoever is calling its functions —
 * they open with the function's name — so the cases a form can actually
 * reach are put in the form's terms here, each with what to change. Anything
 * unforeseen still gets the engine's reason, minus the function name.
 */
export function explainFailure(form: FormState, err: unknown, basis: AnalysisOptions['basis'] = 'fm1-28'): string {
  const lengths: Array<[string, number]> = [
    ['Length', form.length],
    ['Width', form.width],
    ['Height', form.eaveHeight],
    ...(form.stepEnabled
      ? ([
          ['Section 2 length along the wall', form.stepSpan],
          ['Section 2 depth', form.stepDepth],
          ['Section 2 height', form.stepEaveHeight],
        ] as Array<[string, number]>)
      : []),
  ];
  const zero = lengths.find(([, value]) => !(value > 0));
  if (zero) return `${zero[0]} has to be more than zero.`;

  if (form.stepEnabled) {
    const wall = form.stepEdge === 'widthFar' || form.stepEdge === 'widthNear' ? form.width : form.length;
    if (form.stepOffset >= wall) {
      return (
        'Section 2 has to touch the wall it attaches to. Its offset along that wall is as long as the ' +
        'wall itself, which puts it past the end. Reduce the offset.'
      );
    }
  } else {
    const pitch = form.pitchDegrees;
    if (form.roofType !== 'flat' && pitch >= 90) return 'A roof pitch has to be less than 90°.';
    if (basis === 'fm1-28' && form.roofType === 'hip' && pitch > 7) {
      return (
        "Hip roofs steeper than 7° can't be zoned: FM Global 1-28 has no figure for them. " +
        'At 7° or less a hip roof is zoned as low-slope, or choose Gable to see a pitched roof of the same size.'
      );
    }
    if (basis === 'fm1-28' && form.roofType === 'monoslope' && pitch > 30) {
      return "Monoslope roofs steeper than 30° can't be zoned: FM Global 1-28's figures for them stop at 30°.";
    }
  }

  const message = err instanceof Error ? err.message : String(err);
  return message.replace(/^[A-Za-z]+: /, '');
}
