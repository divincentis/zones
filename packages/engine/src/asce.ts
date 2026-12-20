import type { FootprintNode } from './types.js';
import { rectFrame } from './geometry.js';
import { meanRoofHeight } from './meanRoofHeight.js';
import { partitionLow } from './lowSlopeRoofZones.js';
import { partitionTall } from './tallRoofZones.js';

// ASCE22-H01/A01/R01/R02/R03. No Part 2 exception or wall inference.
export function asceRoof(node: FootprintNode, board?: number) {
  const { length, width } = rectFrame(node.vertices);
  const w = Math.min(length, width),
    h = meanRoofHeight(node);
  if (node.roof.overhangDepth !== 0) throw new Error('ASCE 7-22 overhangs are pending verification.');
  // Pitch first: on a steep roof h includes the ridge rise, so a low eave can
  // read as over 60 ft and the user would be sent to the wrong input.
  const limit = { flat: 0, gable: 7, hip: 7, monoslope: 3 }[node.roofType];
  if (!(node.roof.pitchDegrees <= limit))
    throw new Error('ASCE 7-22 ' + node.roofType + ' roofs are limited to ' + limit + '° in this tool.');
  if (h > 60) {
    if (node.roofType !== 'flat' || node.roof.pitchDegrees !== 0)
      throw new Error('ASCE 7-22 above 60 ft currently covers flat roofs only.');
    return partitionTall(node, { regime: 'tall', h, w, clause: 'ASCE h>60' }, 'ASCE 7-22 Fig 30.4-1', board);
  }
  return partitionLow(node, { regime: 'lowRise', h, w, clause: 'h<=60' }, 'ASCE 7-22 Fig 30.3-2A', board);
}
