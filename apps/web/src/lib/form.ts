import type { ABasis, RoofType } from '@zones/engine';

export type RidgeAxisChoice = 'length' | 'width';
export type MonoslopeHighSideChoice = 'lengthNear' | 'lengthFar' | 'widthNear' | 'widthFar';
/** Which wall of the primary section the stepped section abuts. */
export type StepEdgeChoice = 'lengthFar' | 'lengthNear' | 'widthFar' | 'widthNear';

export interface FormState {
  projectName: string;
  length: number;
  width: number;
  eaveHeight: number;
  parapetHeight: number;
  applyParapetTreatment:boolean;
  parapetContinuous:boolean;
  overhangDepth: number;
  aBasis: ABasis;
  roofType: RoofType;
  pitchDegrees: number;
  ridgeAlong: RidgeAxisChoice;
  monoslopeHighSide: MonoslopeHighSideChoice;
  /** Stepped (abutting) second section — FM 1-28 Fig. 3.2.2b/c. Low-slope only. */
  stepEnabled: boolean;
  stepEdge: StepEdgeChoice;
  /** How far the stepped section projects out from the shared wall. */
  stepDepth: number;
  /** Its extent along the shared wall. */
  stepSpan: number;
  /** Offset of its near end along the shared wall, from the primary's origin corner. */
  stepOffset: number;
  stepEaveHeight: number;
  stepParapetHeight: number;
  stepParapetContinuous:boolean;
}

export const V1_FORM_DEFAULTS: FormState = {
  projectName: '',
  length: 120,
  width: 80,
  eaveHeight: 22,
  parapetHeight: 0,
  applyParapetTreatment:false,
  parapetContinuous:false,
  overhangDepth: 0,
  aBasis: 'boundingRect',
  roofType: 'flat',
  pitchDegrees: 20,
  ridgeAlong: 'length',
  monoslopeHighSide: 'lengthFar',
  stepEnabled: false,
  stepEdge: 'widthFar',
  stepDepth: 70,
  stepSpan: 50,
  stepOffset: 0,
  stepEaveHeight: 40,
  stepParapetHeight: 0,
  stepParapetContinuous:false,
};

// Keep v1 immutable when changing the defaults for new buildings.
export const DEFAULT_FORM_STATE = { ...V1_FORM_DEFAULTS };
