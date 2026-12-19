import { comparisonRows, reportNotes } from './zoneDimensions';
import type { CapturedView } from './captureView';
import { jsPDF } from 'jspdf';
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
import { formatLength, lengthUnitsNote, type LengthUnits } from './lengthFormat';
import { pdfSafe } from './pdfText';
import { buildPlanSheet } from './planSheet';
import { drawPlanSheet } from './planSheetPdf';
import { readZoneHexes, ZONE_LABELS, type AnyZoneId } from './zoneColors';
import { describeBranch, WALL_NAMES } from './terms';
import { layoutDescription, calculationBasis, computeZoneTables } from './zoneDimensions';

const PRELIMINARY_NOTICE =
  'Preliminary — for coordination and takeoff. Not for construction. Not sealed. ' +
  'Geometry only; no pressures, no design loads.';

export interface ZonePdfInput {
  result: ComputationResult;
  form: FormState;
  boardSize?: number;
  units: LengthUnits;
  /** The framed 3D view, or null when there isn't one to show (exporting from the plan). */
  view: CapturedView | null;
  zoneHexes: Record<AnyZoneId, string>;
  /** Which page comes first — the one the user was looking at when they exported. */
  lead: 'view' | 'plan';
  version: string;
}

const LETTER = { short: 612, long: 792 };

/** One line describing the building, for the plan sheet's title block. */
function buildingSummary(form: FormState, result: ComputationResult, units: LengthUnits): string {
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

/**
 * The whole export: a report page (the framed 3D view when there is one, the
 * derived parameters, the zone tables) and the plan sheet, drawn to scale as
 * vector line work. No DOM in here — the caller captures the view and reads
 * the colours — so the document can be built, and looked at, headlessly.
 */
export function buildZonePdf(input: ZonePdfInput): jsPDF {
  const { result, form, boardSize, units, zoneHexes, lead } = input;
  const doc = new jsPDF({ orientation: lead === 'plan' ? 'landscape' : 'portrait', unit: 'pt', format: 'letter' });

  const plan = () => {
    const sheet = buildPlanSheet(result, {
      mode: 'print',
      units,
      title: form.projectName.trim() || 'Wind zone plan',
      subtitle: `${result.reference.standard} · ${result.layout} — ${buildingSummary(form, result, units)}`,
      notice: PRELIMINARY_NOTICE,
      tables: computeZoneTables(result, boardSize, units),
      notes: [
        boardSize && boardSize > 0
          ? `Roof bands are drawn rounded up to ${boardSize} ft boards; each exact width is shown as a minimum.`
          : undefined,
        result.walls.a
          ? 'Coloured bars outside the roof edge show the wall zone along that side.'
          : 'Roof only. Wall zones unavailable.',
        form.roofType === 'gable' && form.pitchDegrees > 0
          ? 'Dash-dot line: ridge. Arrows point down the slope.'
          : undefined,
        form.roofType === 'monoslope' && form.pitchDegrees > 0 ? 'The arrow points down the slope.' : undefined,
        result.building.roof.overhangDepth > 0 ? 'Dashed line: the wall face under the overhang.' : undefined,
        result.step ? 'Heavy line: the step between the two roof levels.' : undefined,
        calculationBasis(result),
      ].filter((note): note is string => note !== undefined),
      footer: `Wind Zone Visualizer v${input.version} · zbcad.com/zones`,
    });
    drawPlanSheet(doc, sheet, zoneHexes);
  };

  if (lead === 'plan') {
    plan();
    doc.addPage('letter', 'portrait');
  }
  drawReport(doc, input);
  if (lead !== 'plan') {
    doc.addPage('letter', 'landscape');
    plan();
  }
  for (let i = 1; i <= doc.getNumberOfPages(); i++) {
    doc.setPage(i);
    doc.setFontSize(7);
    doc.setTextColor(90, 90, 90);
    doc.text(
      pdfSafe(
        result.reference.standard +
          ' · ' +
          result.layout +
          ' · Engine ' +
          result.reference.engineVersion +
          ' · App ' +
          input.version +
          ' · ' +
          i +
          '/' +
          doc.getNumberOfPages()
      ),
      doc.internal.pageSize.getWidth() / 2,
      doc.internal.pageSize.getHeight() - 10,
      { align: 'center' }
    );
  }
  return doc;
}

/** The report pages: the framed 3D view, the derived parameters, and the zone tables (scope §8 Phase 1, §10.2). */
function drawReport(doc: jsPDF, { result, form, boardSize, units, view, zoneHexes }: ZonePdfInput): void {
  const pageWidth = LETTER.short;
  const pageHeight = LETTER.long;
  const margin = 40;
  // Every string goes through pdfSafe: see pdfText.ts.
  const put = (text: string, x: number, y: number, options?: { maxWidth?: number }) =>
    doc.text(pdfSafe(text), x, y, options);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(0, 0, 0);

  const title = form.projectName.trim() || 'Wind Zone Geometry Report';
  doc.setFontSize(16);
  put(title, margin, 46);

  let noticeY = 64;
  if (form.projectName.trim()) {
    doc.setFontSize(9);
    doc.setTextColor(100, 100, 100);
    put('Wind Zone Geometry Report', margin, noticeY);
    doc.setTextColor(0, 0, 0);
    noticeY += 14;
  }

  doc.setFontSize(9);
  doc.setTextColor(140, 100, 0);
  put(PRELIMINARY_NOTICE, margin, noticeY, { maxWidth: pageWidth - margin * 2 });
  doc.setTextColor(0, 0, 0);

  let y = noticeY + 28;
  if (view) {
    const imgW = pageWidth - margin * 2;
    // A tall, narrow viewport would otherwise push everything else off the page.
    const imgH = Math.min(imgW * view.aspect, pageHeight * 0.45);
    const drawnW = imgH / view.aspect;
    doc.addImage(view.dataUrl, 'JPEG', margin + (imgW - drawnW) / 2, y, drawnW, imgH);
    y += imgH + 28;
  }

  doc.setFontSize(11);
  put('Building & derived parameters', margin, y);
  y += 16;
  doc.setFontSize(9);
  const roof = result.roof;
  const len = (feet: number) => formatLength(feet, units);
  const cornerWidth = (walls: ComputationResult['walls']) =>
    `${len(walls.a!.a)} (${describeBranch(walls.a!.governingBranch)})`;
  const footprint = `${len(form.length)} long by ${len(form.width)} wide`;
  const paramLines = (
    !result.walls.a
      ? [
          buildingSummary(form, result, units),
          roof.source,
          roof.kind === 'tall' ? 'a = ' + len(roof.a) : 'Height-based layout',
        ]
      : isSteppedRoofResult(roof)
        ? [
            `Stepped building: two abutting low-slope sections, sharing ${len(roof.abutment.length)} of wall.`,
            `Section 1: ${footprint}, roof at ${len(form.eaveHeight)}.`,
            `Section 2: ${len(form.stepSpan)} along the ${WALL_NAMES[form.stepEdge]} by ${len(form.stepDepth)} out from it, ` +
              `starting ${len(form.stepOffset)} along that wall; roof at ${len(form.stepEaveHeight)}.`,
            `The roofs differ by ${len(roof.heightDifference)}: ${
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
            `Wall corner width a: ${cornerWidth(result.walls)} lower, ${cornerWidth(result.step!.upperWalls)} upper.`,
            roof.hBasis === 'tallerSection'
              ? 'The one roof takes its h from the taller section (Fig. 3.2.2c does not say whose applies when the levels differ), which is the conservative choice.'
              : 'Each roof is zoned with its own h. The taller section keeps full perimeter and corner treatment on the shared edge; the lower section is sheltered there.',
            "Walls: the lower section's buried wall is left out, and the upper section's shared wall starts at the lower roof. Overhangs are not modeled where sections meet.",
          ]
        : isMonoslopeRoofResult(roof)
          ? [
              `Building: ${footprint}, ${len(form.eaveHeight)} to the low eave. Monoslope roof at ${form.pitchDegrees}°, high along the ${WALL_NAMES[form.monoslopeHighSide]}.`,
              `Corner width a (walls and roof bands): ${cornerWidth(result.walls)}. Least plan dimension ${len(result.walls.a!.lMin)}.`,
              `Pitch band ${pitchBandLabel(roof.pitchBand)} (${roof.source}).`,
              `High side: band ${len(roof.highBand)}, corner ${len(roof.highCornerBand)}. ` +
                (roof.pitchBand === '3-10'
                  ? `Low side: band ${len(roof.lowBand)}, corner ${len(roof.lowCornerBand)}.`
                  : `Low side and both ends: band ${len(roof.lowBand)}.`),
              'Overhang and parapet are not modeled for monoslope roofs. Walls are built up to the roof: the high wall and the sloped side walls are in the Zone 4 and 5 areas.',
            ]
          : isSteepRoofResult(roof)
            ? [
                `Building: ${footprint}, ${len(form.eaveHeight)} to the eave. Gable roof at ${form.pitchDegrees}°, ridge along the ${form.ridgeAlong}.`,
                `Corner width a (walls and roof bands): ${cornerWidth(result.walls)}. Least plan dimension ${len(result.walls.a!.lMin)}.`,
                `Pitch band ${pitchBandLabel(roof.pitchBand)} (${roof.source}).`,
                roof.pitchBand === '45+'
                  ? `Rake band ${len(roof.rakeBand)}. Peak band: a drop of ${len(roof.ridgeBandDrop ?? 0)}, which is ${len(roof.ridgeOrEaveBand)} in plan each side of the ridge.`
                  : `Rake band ${len(roof.rakeBand)}. ${roof.pitchBand === '7-27' ? 'Ridge' : 'Eave'} band ${len(roof.ridgeOrEaveBand)}.`,
                roof.pitchBand === '45+'
                  ? 'Above 45° the roof is zoned as wall construction (FM 1-28 section 3.4.6): its slopes carry Zones 4 and 5. The peak band is taken as a vertical drop of a.'
                  : undefined,
                'Overhang and parapet are not modeled for gable roofs. Gable-end walls run up to the rake and are in the Zone 4 and 5 areas.',
              ]
            : isTallRoofResult(roof)
              ? [
                  `Building: ${buildingSummary(form, result, units)}. Parapet ${len(result.building.roof.parapet?.heightFt ?? result.building.roof.parapetHeight ?? 0)}, overhang ${len(result.building.roof.overhangDepth)}.`,
                  `Tall building (${heightRegimeReason(roof.regime, units)}): roof zones follow Fig. 3.2.2f, not the h-based Fig. 3.2.2a.`,
                  `Roof a: ${len(roof.a)} (${describeBranch(roof.aGoverningBranch)}). Zone 2 band a; Zone 3 legs 2a = ${len(roof.cornerLeg)} by a. No Zone 1'.`,
                  `Wall corner width a: ${cornerWidth(result.walls)}. Least plan dimension ${len(result.walls.a!.lMin)}.`,
                ]
              : [
                  `Building: ${buildingSummary(form, result, units)}. Parapet ${len(result.building.roof.parapet?.heightFt ?? result.building.roof.parapetHeight ?? 0)}, overhang ${len(result.building.roof.overhangDepth)}.`,
                  `Mean roof height h: ${len(roof.h)} (${heightRegimeReason(roof.regime, units)}, so Fig. 3.2.2a applies).`,
                  `Wall corner width a: ${cornerWidth(result.walls)}. Least plan dimension ${len(result.walls.a!.lMin)}.`,
                  `Zone 1' ${roof.hasZone1Prime ? 'applies' : 'does not apply'}: the least plan dimension has to exceed 2.4h = ${len(roof.wideThreshold)}.`,
                ]
  ).filter((line): line is string => line !== undefined);
  paramLines.push(
    ...reportNotes(result),
    ...comparisonRows(result, units).map((row) => row.join('    |    ')),
    layoutDescription(result, boardSize, units),
    lengthUnitsNote(units)
  );
  for (const line of paramLines) {
    // Wrapped: several of these run well past the page's width.
    for (const wrapped of doc.splitTextToSize(pdfSafe(line), pageWidth - margin * 2) as string[]) {
      if (y > pageHeight - margin) {
        doc.addPage('letter', 'portrait');
        y = margin;
      }
      doc.text(wrapped, margin, y);
      y += 12;
    }
    y += 1;
  }

  y += 14;
  const tables = computeZoneTables(result, boardSize, units);
  const swatchSize = 8;
  const labelX = margin + swatchSize + 6;
  const valueX = margin + 160;
  const pageBreak = () => {
    if (y > pageHeight - margin) {
      doc.addPage('letter', 'portrait');
      y = margin;
    }
  };

  // One block per roof — a stepped building is listed per level, matching the
  // panel, since every figure on it is per level.
  for (const table of tables) {
    pageBreak();
    doc.setFontSize(11);
    put(
      table.elevation !== undefined
        ? `${table.title} — roof at ${formatLength(table.elevation, units)}`
        : table.title,
      margin,
      y
    );
    y += 16;
    doc.setFontSize(9);
    if (table.areaNote) {
      doc.setFontSize(8);
      doc.setTextColor(120, 120, 120);
      put(table.areaNote, margin, y);
      doc.setTextColor(0, 0, 0);
      doc.setFontSize(9);
      y += 14;
    }
    if (boardSize && boardSize > 0) {
      doc.setFontSize(8);
      doc.setTextColor(120, 120, 120);
      put(`Widths rounded up to ${boardSize} ft boards where shown (exact width shown as a minimum).`, margin, y);
      doc.setTextColor(0, 0, 0);
      doc.setFontSize(9);
      y += 14;
    }

    for (const { zoneId, area, rows } of table.zones) {
      pageBreak();
      doc.setFillColor(zoneHexes[zoneId]);
      doc.rect(margin, y - swatchSize + 2, swatchSize, swatchSize, 'F');
      put(ZONE_LABELS[zoneId], labelX, y);
      put(`${area.toFixed(1)} ft²`, valueX, y);
      y += 12;

      // One line per figure, mirroring the panel's sub-rows: name and
      // multiplier on the left, the figure itself in the value column.
      for (const row of rows) {
        pageBreak();
        doc.setFontSize(8);
        doc.setTextColor(120, 120, 120);
        put(row.formula ? `${row.label} — ${row.formula}` : row.label, margin + 14, y);
        put(row.value, valueX, y);
        doc.setTextColor(0, 0, 0);
        doc.setFontSize(9);
        y += 12;
      }
      y += 4;
    }
    for (const [label, area] of [
      ['Roof total', table.totals.roof],
      ['Wall total', table.totals.walls],
    ] as const) {
      if (label === 'Wall total' && !area) continue;
      pageBreak();
      put(label, labelX, y);
      put(`${area.toFixed(1)} ft²`, valueX, y);
      y += 12;
    }
    y += 10;
  }

  y += 14;
  if (y > pageHeight - margin - 20) {
    doc.addPage('letter', 'portrait');
    y = margin;
  }
  doc.setFontSize(7);
  doc.setTextColor(120, 120, 120);
  put(calculationBasis(result), margin, y, { maxWidth: pageWidth - margin * 2 });
}

/**
 * Builds the PDF from the snapshot taken at click time. The view is the 3D
 * viewport when exporting from it, and null from the plan view, where there
 * is no framed view to include.
 */
export function exportZonePdf(
  view: CapturedView | null,
  result: ComputationResult,
  form: FormState,
  boardSize: number | undefined,
  units: LengthUnits,
  version: string
): void {
  const doc = buildZonePdf({
    result,
    form,
    boardSize,
    units,
    view,
    zoneHexes: readZoneHexes(),
    lead: view ? 'view' : 'plan',
    version,
  });
  const fileSlug = form.projectName.trim()
    ? form.projectName
        .trim()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase()
    : 'wind-zone-report';
  doc.save(`${fileSlug || 'wind-zone-report'}.pdf`);
}
