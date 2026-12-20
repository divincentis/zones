import { rectangleMeasures, resolveMonoslopeGeometry } from '@zones/engine';
import {
  heightRegimeReason,
  isMonoslopeRoofResult,
  isSteepRoofResult,
  isSteppedRoofResult,
  isTallRoofResult,
  pitchBandLabel,
  type ComputationResult,
  type FormState,
} from './buildModel';
import {
  formatLength,
  formatStepDifference,
  lengthUnitsNote,
  stepLevelsLookSeparate,
  type LengthUnits,
} from './lengthFormat';
import { describeBranch, WALL_NAMES } from './terms';
import { gableDimensions, monoslopeSummary, layoutDescription, shownExtent } from './zoneDimensions';

/** One line describing the building, for the plan sheet's title block. */
export function buildingSummary(form: FormState, result: ComputationResult, units: LengthUnits): string {
  const len = (feet: number) => formatLength(feet, units);
  if (result.step) {
    return (
      `Stepped building: ${len(form.length)} × ${len(form.width)} at ${len(form.eaveHeight)}, ` +
      `and ${len(form.stepSpan)} × ${len(form.stepDepth)} at ${len(form.stepEaveHeight)}`
    );
  }
  const size = `${len(form.length)} × ${len(form.width)}`;
  if (result.building.roofType !== 'flat') {
    return `${size}, eave height ${len(form.eaveHeight)}, ${result.building.roofType} roof at ${Math.round(form.pitchDegrees * 100) / 100}°`;
  }
  return `${size}, height ${len(form.eaveHeight)}, flat / low-slope roof`;
}

export function asceGoverningTerm(branch: '0.1*Lmin' | '3ft floor') {
  return branch === '3ft floor' ? '3 ft minimum' : '0.1 × least dimension';
}

type Figure = { label: string; value: string };
function asceFigures(result: ComputationResult, board: number | undefined, units: LengthUnits): Figure[] {
  const { roof, building, reference } = result;
  if (roof.kind !== 'lowSlope' && roof.kind !== 'tall') throw new Error('Unsupported ASCE roof');
  const { h, w } = roof.regime;
  const len = (v: number) => formatLength(v, units);
  const m = rectangleMeasures(roof, board);
  const extent = (e: typeof m.band) => {
    const show = (v: number) => shownExtent(v, e.nominal, board, units);
    return e.x === e.y ? show(e.x) : show(e.x) + ' × ' + show(e.y) + ' (applied L × B)';
  };
  let height = len(h) + ' at eave';
  if (building.roofType === 'monoslope') {
    const { span } = resolveMonoslopeGeometry(building);
    const high = building.eaveHeight + span * Math.tan((building.roof.pitchDegrees * Math.PI) / 180);
    height = len(h) + ' at low eave (high eave ' + len(high) + ')';
  }
  const tall = roof.kind === 'tall';
  const rows = [
    { label: 'Roof height h', value: height },
    { label: 'Roof figure', value: roof.source + (tall ? ' — h > 60 ft' : ' — h ≤ 60 ft') },
  ];
  const thickness = shownExtent(m.strip, m.thickness.nominal, board, units);
  const legs = extent(m.leg) + (m.leg.x === m.leg.y ? ' × ' : ' by ') + thickness;
  if (tall) {
    rows.push(
      {
        label: 'a',
        value:
          'max(0.1 × least dimension, 3 ft) = ' +
          len(roof.a) +
          ' (' +
          asceGoverningTerm(roof.aGoverningBranch) +
          ' governs)',
      },
      { label: 'Zone 3 legs', value: '2a × a = ' + legs },
      { label: 'Zone 2 width', value: m.zone2 ? 'a = ' + extent(m.band) : 'None' },
      { label: 'Zone 1′', value: 'None above 60 ft' }
    );
    if (h < 90) rows.push({ label: 'Note', value: 'ASCE alternative below 90 ft not enabled' });
  } else {
    const status = m.prime ? 'Present' : roof.zone1PrimeEligible ? 'Removed by rounding' : 'None';
    rows.push(
      { label: 'Zone 2 width', value: m.zone2 ? '0.6h = ' + extent(m.band) : 'None' },
      { label: 'Zone 3 legs', value: '0.6h × 0.2h = ' + legs },
      {
        label: 'Zone 1 boundary',
        value: '1.2h = ' + (m.prime ? extent(m.inner) : len(roof.dInterior) + ' (nominal)'),
      },
      {
        label: 'Zone 1′',
        value: status + ' — least dimension ' + len(w) + ' vs 2.4h = ' + len(roof.wideThreshold),
      },
      { label: 'Layout', value: layoutDescription(result, board, units) }
    );
  }
  return [
    ...rows,
    { label: 'Walls', value: 'Wall zones unavailable in preliminary ASCE mode' },
    { label: 'Rules', value: reference.ruleIds.join(', ') },
    { label: 'Status', value: 'Preliminary — verify independently' },
  ];
}

// FM's compact panel and narrative PDF have separate established wording.
// Keep both projections beside the facts they share in each roof branch.
export function keyFigures(
  result: ComputationResult,
  form: FormState,
  boardSize: number | undefined,
  units: LengthUnits
) {
  if (result.reference.basis === 'asce7-22') {
    const rows = asceFigures(result, boardSize, units);
    return {
      rows,
      paramLines: [buildingSummary(form, result, units), ...rows.map(({ label, value }) => label + ': ' + value)],
    };
  }
  const { roof, walls, step } = result;
  const rows: Figure[] = [];
  const add = (label: string, value: string) => rows.push({ label, value });
  const len = (feet: number) => formatLength(feet, units);
  function wallFacts(w: ComputationResult['walls']) {
    if (!w.a) throw new Error('FM wall parameters unavailable');
    const width = len(w.a.a),
      branch = describeBranch(w.a.governingBranch);
    return { panel: width + ' — ' + branch, pdf: width + ' (' + branch + ')', least: len(w.a.lMin) };
  }
  const wall = wallFacts(walls);
  const footprint = `${len(form.length)} long by ${len(form.width)} wide`;
  let lines: (string | undefined)[];
  if (isSteppedRoofResult(roof)) {
    const upper = wallFacts(step!.upperWalls);
    add(
      'Roof levels',
      `${len(roof.lower.elevation)} and ${len(roof.upper.elevation)}` +
        (stepLevelsLookSeparate(roof.lower.elevation, roof.upper.elevation, roof.treatment, roof.threshold, units)
          ? ' (each rounded up), '
          : ', ') +
        `${formatStepDifference(roof, roof.threshold, units)} apart`
    );
    add(
      'Zoned as',
      roof.treatment === 'separate'
        ? `Two roofs — the step is ${roof.threshold} ft or more (Fig. 3.2.2b)`
        : `One roof — the step is under ${roof.threshold} ft (Fig. 3.2.2c)`
    );
    for (const r of roof.regions) {
      const tall = r.regime.regime === 'tall';
      add('Height h, ' + r.role + ' roof', `${len(r.h)}; edge band ${len(r.dEdge)} (${tall ? 'a' : '0.6h'})`);
      add(
        "Zone 1', " + r.role + ' roof',
        tall
          ? "None — Fig. 3.2.2f has no Zone 1'"
          : `${r.hasZone1Prime ? 'Present' : 'None'} — least plan dimension ${len(r.lMin)} against 2.4h = ${len(r.wideThreshold)}`
      );
    }
    add('Wall corner width a', wall.panel + ' (lower); ' + upper.panel + ' (upper)');
    add('Shared wall', len(roof.abutment.length));
    lines = [
      `Stepped building: two abutting low-slope sections, sharing ${len(roof.abutment.length)} of wall.`,
      `Section 1: ${footprint}, roof at ${len(form.eaveHeight)}.`,
      `Section 2: ${len(form.stepSpan)} along the ${WALL_NAMES[form.stepEdge]} by ${len(form.stepDepth)} out from it, ` +
        `starting ${len(form.stepOffset)} along that wall; roof at ${len(form.stepEaveHeight)}.`,
      `The roofs differ by ${formatStepDifference(roof, roof.threshold, units)}: ${
        roof.treatment === 'separate'
          ? `${roof.threshold} ft or more, so they are zoned as two roofs (Fig. 3.2.2b).`
          : `under ${roof.threshold} ft, so they are zoned as one roof over the whole footprint (Fig. 3.2.2c).`
      }`,
      ...roof.regions.map((r) =>
        r.regime.regime === 'tall'
          ? `${r.role === 'combined' ? 'The one' : r.role === 'lower' ? 'Lower' : 'Upper'} roof: h = ${len(r.h)}, over Fig. 3.2.2a's height limit, so Fig. 3.2.2f's dimensions are used by extrapolation: ` +
            `Zone 2 band a = ${len(r.dEdge)}, Zone 3 legs 2a = ${len(r.legLength)} by a, no Zone 1'.`
          : `${r.role === 'combined' ? 'The one' : r.role === 'lower' ? 'Lower' : 'Upper'} roof: h = ${len(r.h)}, Zone 2 band 0.6h = ${len(r.dEdge)}, Zone 3 leg 0.2h = ${len(r.legWidth)}. ` +
            `Zone 1' ${r.hasZone1Prime ? 'applies' : 'does not apply'}: least plan dimension ${len(r.lMin)} against 2.4h = ${len(r.wideThreshold)}.`
      ),
      `Wall corner width a: ${wall.pdf} lower, ${upper.pdf} upper.`,
      roof.hBasis === 'tallerSection'
        ? 'The one roof takes its h from the taller section (Fig. 3.2.2c does not say whose applies when the levels differ), which is the conservative choice.'
        : 'Each roof is zoned with its own h. The taller section keeps full perimeter and corner treatment on the shared edge; the lower section is sheltered there.',
      "Walls: the lower section's buried wall is left out, and the upper section's shared wall starts at the lower roof. Overhangs are not modeled where sections meet.",
    ];
  } else if (isMonoslopeRoofResult(roof) || isSteepRoofResult(roof)) {
    const pitch = pitchBandLabel(roof.pitchBand) + ' (' + roof.source + ')';
    add('Corner width a', wall.panel);
    add('Pitch band', pitch);
    if (isMonoslopeRoofResult(roof)) {
      const summary = monoslopeSummary(roof, units);
      add('Applied bands', summary.bands);
      add('Applied corners', summary.corners);
      lines = [
        `Building: ${footprint}, ${len(form.eaveHeight)} to the low eave. Monoslope roof at ${form.pitchDegrees}°, high along the ${WALL_NAMES[form.monoslopeHighSide]}.`,
        `Corner width a (walls and roof bands): ${wall.pdf}. Least plan dimension ${wall.least}.`,
        `Pitch band ${pitch}.`,
        summary.bands,
        summary.corners,
        'Overhang and parapet are not modeled for monoslope roofs. Walls are built up to the roof: the high wall and the sloped side walls are in the Zone 4 and 5 areas.',
      ];
    } else {
      const bands = gableDimensions(roof, units);
      const ridge = roof.pitchBand === '7-27';
      const sideLabel = ridge && result.layout === 'rounded' ? 'Ridge band per side' : ridge ? 'Ridge band' : 'Eave band';
      add('Rake band', bands.rake);
      add(
        roof.pitchBand === '45+' ? 'Peak band' : sideLabel,
        roof.pitchBand === '45+'
          ? `a drop of ${len(roof.ridgeBandDrop ?? 0)} (${bands.side} in plan)`
          : bands.side
      );
      lines = [
        `Building: ${footprint}, ${len(form.eaveHeight)} to the eave. Gable roof at ${form.pitchDegrees}°, ridge along the ${form.ridgeAlong}.`,
        `Corner width a (walls and roof bands): ${wall.pdf}. Least plan dimension ${wall.least}.`,
        `Pitch band ${pitch}.`,
        roof.pitchBand === '45+'
          ? `Rake band ${bands.rake}. Peak band: a drop of ${len(roof.ridgeBandDrop ?? 0)}, which is ${bands.side} in plan each side of the ridge.`
          : `Rake band ${bands.rake}. ${sideLabel} ${bands.side}.`,
        roof.pitchBand === '45+'
          ? 'Above 45° the roof is zoned as wall construction (FM 1-28 section 3.4.6): its slopes carry Zones 4 and 5. The peak band is taken as a vertical drop of a.'
          : undefined,
        'Overhang and parapet are not modeled for gable roofs. Gable-end walls run up to the rake and are in the Zone 4 and 5 areas.',
      ];
    }
  } else {
    const reason = heightRegimeReason(roof.regime, units);
    add('Mean roof height h', len(roof.regime.h));
    if (isTallRoofResult(roof)) {
      const governing = describeBranch(roof.aGoverningBranch);
      add('Roof figure', 'Fig. 3.2.2f, tall building — ' + reason);
      add('Roof a', len(roof.a) + ' — ' + governing);
      add('Zone 3 leg', len(roof.cornerLeg) + ' long (2a), a thick');
      lines = [
        `Building: ${buildingSummary(form, result, units)}. Parapet ${len(result.building.roof.parapet?.heightFt ?? result.building.roof.parapetHeight ?? 0)}, overhang ${len(result.building.roof.overhangDepth)}.`,
        `Tall building (${reason}): roof zones follow Fig. 3.2.2f, not the h-based Fig. 3.2.2a.`,
        `Roof a: ${len(roof.a)} (${governing}). Zone 2 band a; Zone 3 legs 2a = ${len(roof.cornerLeg)} by a. No Zone 1'.`,
        `Wall corner width a: ${wall.pdf}. Least plan dimension ${wall.least}.`,
      ];
    } else {
      add('Roof figure', 'Fig. 3.2.2a — ' + reason);
      add(
        "Zone 1'",
        (roof.hasZone1Prime ? 'Present' : roof.zone1PrimeEligible ? 'Removed by rounding' : 'None') +
          ' · 2.4h = ' +
          len(roof.wideThreshold)
      );
      lines = [
        `Building: ${buildingSummary(form, result, units)}. Parapet ${len(result.building.roof.parapet?.heightFt ?? result.building.roof.parapetHeight ?? 0)}, overhang ${len(result.building.roof.overhangDepth)}.`,
        `Mean roof height h: ${len(roof.h)} (${reason}, so Fig. 3.2.2a applies).`,
        `Wall corner width a: ${wall.pdf}. Least plan dimension ${wall.least}.`,
        `Zone 1' ${roof.hasZone1Prime ? 'applies' : 'does not apply'}: the least plan dimension has to exceed 2.4h = ${len(roof.wideThreshold)}.`,
      ];
    }
    add('Wall corner width a', wall.panel);
  }
  if (!isSteppedRoofResult(roof)) add('Least plan dimension', wall.least);
  return { rows, paramLines: lines.filter((line): line is string => line !== undefined) };
}
