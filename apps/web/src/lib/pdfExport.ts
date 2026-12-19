import type { CapturedView } from './captureView';
import { jsPDF } from 'jspdf';
import { type ComputationResult, type FormState } from './buildModel';
import { formatLength, lengthUnitsNote, type LengthUnits } from './lengthFormat';
import { pdfSafe } from './pdfText';
import { buildPlanSheet } from './planSheet';
import { drawPlanSheet } from './planSheetPdf';
import { readZoneHexes, ZONE_LABELS, type AnyZoneId } from './zoneColors';
import { keyFigures, buildingSummary } from './keyFigures';
import {
  comparisonRows,
  reportNotes,
  layoutDescription,
  calculationBasis,
  computeZoneTables,
} from './zoneDimensions';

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
  const { paramLines } = keyFigures(result, form, boardSize, units);
  paramLines.push(
    ...reportNotes(result),
    ...comparisonRows(result, units).map((row) => row.join('    |    ')),
    ...(result.reference.basis === 'fm1-28' ? [layoutDescription(result, boardSize, units)] : []),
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
