import { type MonoslopeRoofZoneResult, rectangleMeasures, roofSlopeFactor, roundUpToBoard } from '@zones/engine';
import {
  isMonoslopeRoofResult,
  isSteepRoofResult,
  isSteppedRoofResult,
  isTallRoofResult,
  zoneSurfaceArea,
  type ComputationResult,
} from './buildModel';
import { formatLength, type LengthUnits } from './lengthFormat';
import { steppedSections, type SteppedSection } from './steppedSections';
import { ZONE_LABELS, type AnyZoneId } from './zoneColors';

/**
 * One figure in a zone's row of the "Zone areas" table: what it measures,
 * the code multiplier it comes from, and the number itself.
 *
 * The multipliers live here rather than in the 3D call-outs: on screen they
 * cost horizontal space the label can't spare (long labels drift off the
 * building as you zoom out), while in the table they sit in their own column
 * and are what makes the figure checkable against the source figure.
 */
export interface ZoneDimension {
  /** What this figure measures — 'Width', 'Leg length', 'High side', … */
  label: string;
  /**
   * The FM 1-28 / a-parameter multiplier behind it ('0.6h', '2a', …), or the
   * residual it's left over from ('B - 2(1.2h)'). Omitted when the figure has
   * no expression worth showing.
   */
  formula?: string;
  /** The figure, board-rounded when takeoff rounding is on (see fmtWidth). */
  value: string;
}

export const fmt = (n: number, units: LengthUnits) => formatLength(n, units);

/** Rounds n up to the next multiple of boardSize, e.g. for board-coverage takeoff. */
export { roundUpToBoard };

/**
 * Formats a width. When boardSize is set, roofers order whole boards
 * (commonly 4 ft, sometimes 8 ft) to cover it, so the board-rounded figure
 * is what actually gets ordered and built — it's shown as the primary
 * figure, with the exact figure kept alongside as the minimum it must cover.
 */
export const fmtWidth = (n: number, boardSize: number | undefined, units: LengthUnits) => {
  if (!boardSize || boardSize <= 0) return fmt(n, units);
  return `${fmt(roundUpToBoard(n, boardSize), units)} (min ${fmt(n, units)})`;
};

/**
 * Formats a band that straddles a centerline symmetrically (the 7°-27° Zone
 * 3 ridge band, `2a`), where `perSide` is the exact per-side distance (`a`).
 * The engine rounds and clamps *that* per-side distance before mirroring it
 * across the centerline to build the piece — rounding the already-doubled
 * total instead (i.e. `roundUpToBoard(2 * perSide, boardSize)`) can land on
 * a different, smaller multiple than `2 * roundUpToBoard(perSide, boardSize)`
 * and disagree with the actual geometry, so this must match the engine's
 * per-side-then-double order, not double-then-round.
 */
export const fmtDoubledWidth = (perSide: number, boardSize: number | undefined, units: LengthUnits) => {
  if (!boardSize || boardSize <= 0) return fmt(2 * perSide, units);
  return `${fmt(2 * roundUpToBoard(perSide, boardSize), units)} (min ${fmt(2 * perSide, units)})`;
};

/**
 * Per-zone dimension rows for the "Zone areas" table (and the PDF's copy of
 * it), computed the same way as the matching call-outs in Scene3D's
 * RoofDimensions / SteepRoofDimensions / MonoslopeRoofDimensions /
 * SteppedRoofDimensions, so the table and the 3D view never disagree — the
 * table just carries the multiplier and the full wording that the on-screen
 * labels drop for space. A zone with no rows renders bare (area only).
 *
 * `boardSize`, when provided, additionally rounds each edge-band width up to
 * the next whole board (see fmtWidth) for material takeoff — except Zone 1/1'
 * (the field/interior), which is a residual (roof dimension minus the edge
 * band(s)) rather than a board-ordered width: it's derived from the *rounded*
 * edge band instead, so it shrinks — never rounds up — as boardSize grows.
 * Zone 3's leg length is the same 0.6h edge distance as the Zone 2 band (the
 * leg runs from the corner in to that line), so it board-rounds right along
 * with it — the leg is cut from the same boards.
 */
/** One zone's line in a table: its total area, and the figures that describe it. */
export interface ZoneTableEntry {
  zoneId: AnyZoneId;
  area: number;
  rows: ZoneDimension[];
}

/**
 * A table of zones covering one roof — the whole building, or one level of a
 * stepped one.
 */
export interface ZoneTable {
  /** Heading, e.g. "Zone areas" or "Lower roof". */
  title: string;
  /** Elevation of this roof plane, ft above grade. Only set when there's more than one table. */
  elevation?: number;
  /** How the areas were measured, when that isn't the obvious way — set for a pitched roof. */
  areaNote?: string;
  /**
   * Roof and wall area in all, by the surface it is on rather than by zone:
   * a gable over 45° carries wall zones on its roof, and those are roof.
   */
  totals: { roof: number; walls: number };
  zones: ZoneTableEntry[];
}

const ZONE_ORDER: AnyZoneId[] = ["1'", '1', '2', '3', '4', '5'];

/**
 * The "Zone areas" content: one table for an ordinary building, and one per
 * level for a stepped one. Splitting by level is what lets every figure drop
 * its "(lower)"/"(upper)" qualifier — the heading carries it — and it matches
 * how the work is actually ordered, per roof rather than per building.
 */
export function computeZoneTables(
  result: ComputationResult,
  boardSize: number | undefined,
  units: LengthUnits
): ZoneTable[] {
  const sections = steppedSections(result);
  if (sections.length === 0) {
    const dims = roofZoneDimensions(result, boardSize, units);
    addWallDimensions(dims, result.walls, units);
    const slope = roofSlopeFactor(result.building);
    return [
      {
        title: 'Zone areas',
        // Bands are plan dimensions, but area is what gets covered, so on a
        // pitched roof it is taken on the slope — and said so, since the two
        // no longer multiply out.
        areaNote:
          slope > 1
            ? `${result.building.roofType === 'hip' ? 'Equal pitch on all sides. ' : ''}Roof areas are measured on the slope (plan area × ${slope.toFixed(3)}); band widths are plan dimensions.`
            : undefined,
        zones: zoneEntries(dims, (zoneId) => zoneSurfaceArea(result, zoneId)),
        totals: {
          roof: slope * result.roof.pieces.reduce((sum, p) => sum + p.area, 0),
          walls: result.walls.pieces.reduce((sum, p) => sum + p.area, 0),
        },
      },
    ];
  }

  const upperWalls = result.step!.upperWalls;
  return sections.map((section) => {
    const dims = steppedZoneDimensions(section, boardSize, units);
    const walls = section.role === 'upper' ? upperWalls : result.walls;
    addWallDimensions(dims, walls, units);
    const area = (zoneId: AnyZoneId) =>
      isWallZone(zoneId) ? sumArea(walls.pieces, zoneId) : (section.extents[zoneId]?.area ?? 0);
    return {
      title: section.role === 'upper' ? 'Upper roof' : 'Lower roof',
      elevation: section.elevation,
      zones: zoneEntries(dims, area),
      totals: {
        roof: Object.values(section.extents).reduce((sum, extent) => sum + (extent?.area ?? 0), 0),
        walls: walls.pieces.reduce((sum, p) => sum + p.area, 0),
      },
    };
  });
}

/**
 * The tables as tab-separated text — what a spreadsheet or an estimate takes
 * on paste. One row per zone, then one per figure under it, with the table's
 * totals after; a stepped building's levels follow one another.
 */
export function tablesToTsv(tables: ZoneTable[]): string {
  const rows: string[][] = [];
  for (const table of tables) {
    if (rows.length) rows.push([]);
    rows.push([table.title, 'Area (sq ft)', 'Figure', 'Basis', 'Value']);
    for (const entry of table.zones) {
      rows.push([ZONE_LABELS[entry.zoneId], entry.area.toFixed(1)]);
      for (const row of entry.rows) rows.push(['', '', row.label, row.formula ?? '', row.value]);
    }
    rows.push(['Roof total', table.totals.roof.toFixed(1)]);
    if (table.totals.walls) rows.push(['Wall total', table.totals.walls.toFixed(1)]);
  }
  return rows.map((row) => row.join('\t')).join('\n') + '\n';
}

const isWallZone = (zoneId: AnyZoneId) => zoneId === '4' || zoneId === '5';

const sumArea = (pieces: Array<{ zoneId: string; area: number }>, zoneId: AnyZoneId) =>
  pieces.filter((p) => p.zoneId === zoneId).reduce((sum, p) => sum + p.area, 0);

/** Zones with any area, in reading order, each with whatever figures describe it. */
function zoneEntries(
  dims: Partial<Record<AnyZoneId, ZoneDimension[]>>,
  area: (zoneId: AnyZoneId) => number
): ZoneTableEntry[] {
  return ZONE_ORDER.map((zoneId) => ({ zoneId, area: area(zoneId), rows: dims[zoneId] ?? [] })).filter(
    (entry) => entry.area > 0
  );
}

// Only the engine knows where bands stop. Compare to the board target to
// decide how to annotate the measured distance, never to position a line.
export function monoslopeDimensions(roof: MonoslopeRoofZoneResult, board: number | undefined, units: LengthUnits) {
  const m = roof.applied;
  const length = (value: number) => fmt(value, units);
  const pair = (rake: number, slope: number) => length(rake) + ' × ' + length(slope);
  const matches = (value: number, nominal: number) =>
    Math.abs(value - (board ? roundUpToBoard(nominal, board) : nominal)) < 1e-9;
  function figure(label: string, formula: string, nominal: number, value: number, dimensions?: string) {
    const rows: ZoneDimension[] = [];
    let text: string;
    if (!matches(value, nominal)) {
      rows.push({ label: 'Nominal ' + label.toLowerCase(), formula, value: length(nominal) });
      text = length(value) + ' (nom. ' + length(nominal) + ')';
      if (!dimensions) rows.push({ label: 'Applied', value: length(value) });
    } else {
      text = fmtWidth(nominal, board, units);
      rows.push({ label, formula, value: text });
    }
    if (dimensions) rows.push({ label: 'Applied L × B', value: dimensions });
    return { rows, text };
  }
  const high = figure('High side', '2a', roof.highBand, m.highBand);
  const wrap = 'sideDepth' in m;
  const low = wrap
    ? figure('Wrap band', 'a', roof.lowBand, m.sideDepth)
    : figure('Low side', 'a', roof.lowBand, m.lowBand);
  const zone2: ZoneDimension[] = [...(wrap || m.lowBand ? low.rows : []), ...high.rows];
  if (wrap && m.sidesMeet)
    zone2.push({ label: 'Wrap strips', value: 'Meet at rake midpoint. No low-edge strip or Zone 1.' });
  const showHighPair =
    !matches(m.highBand, roof.highBand) ||
    !matches(m.highCornerLength, roof.highCornerBand) ||
    !roof.pieces.some((p) => p.zoneId === '2');
  const highCorner = figure(
    'High corner',
    '4a',
    roof.highCornerBand,
    m.highCornerLength,
    showHighPair ? pair(m.highCornerLength, m.highBand) : undefined
  );
  const zone3 = [...highCorner.rows];
  let lowCorner: string | undefined;
  if (!wrap) {
    const simple =
      matches(m.lowCornerLength, roof.lowCornerBand) &&
      matches(m.lowCornerDepth, roof.lowCornerBand) &&
      Math.abs(roof.lowCornerBand - 2 * roof.a.a) < 1e-9;
    if (simple) {
      // Preserve the existing takeoff row only for a real, unclipped square.
      lowCorner = fmtWidth(roof.lowCornerBand, board, units);
      zone3.push({ label: 'Low corner (square)', formula: '2a', value: lowCorner });
    } else {
      const size = pair(m.lowCornerLength, m.lowCornerDepth);
      zone3.push(
        { label: 'Nominal low corner', formula: '2a', value: length(roof.lowCornerBand) },
        { label: 'Applied L × B', value: size }
      );
      lowCorner = size + ' (nom. ' + length(roof.lowCornerBand) + ')';
    }
  }
  return {
    rows: { '2': zone2, '3': zone3 },
    labels: {
      high: high.text,
      highCorner: highCorner.text,
      low: m.lowBand ? low.text : undefined,
      side: wrap ? low.text : undefined,
      lowCorner,
    },
  };
}

// Corners are always given along the rake first, then across the slope.
export function monoslopeSummary(roof: MonoslopeRoofZoneResult, units: LengthUnits) {
  const m = roof.applied;
  const len = (n: number) => fmt(n, units);
  const pair = (rake: number, slope: number) =>
    units === 'decimal' ? rake.toFixed(2) + ' x ' + len(slope) : len(rake) + ' x ' + len(slope);
  const bands = ['high side = ' + len(m.highBand)];
  if (m.lowBand) bands.push('low side = ' + len(m.lowBand));
  const corners = ['high corner = ' + pair(m.highCornerLength, m.highBand)];
  if ('sideDepth' in m) {
    bands.push('wrap strips = ' + len(m.sideDepth));
    if (m.sidesMeet) bands.push('strips meet at the rake midpoint, no low-edge strip or Zone 1');
  } else {
    corners.push('low corner = ' + pair(m.lowCornerLength, m.lowCornerDepth));
  }
  return { bands: bands.join(', '), corners: corners.join(', ') + ' (rake x slope)' };
}

/** Roof zones of a whole (non-stepped) building — computeZoneTables adds the wall zones. */
function roofZoneDimensions(
  result: ComputationResult,
  boardSize: number | undefined,
  units: LengthUnits
): Partial<Record<AnyZoneId, ZoneDimension[]>> {
  const { roof } = result;
  const out: Partial<Record<AnyZoneId, ZoneDimension[]>> = {};

  // A stepped building has no whole-building figures — every one of them is
  // per level, so computeZoneTables goes to steppedZoneDimensions instead.
  if (isSteppedRoofResult(roof)) return out;

  if (isMonoslopeRoofResult(roof)) return monoslopeDimensions(roof, boardSize, units).rows;

  if (isSteepRoofResult(roof) && roof.pitchBand === '45+') {
    // Wall zones on a roof: the rake strip is the wall's own `a` strip (see
    // addWallDimensions), so only the peak band needs figures of its own —
    // both of them, since it is set out as a drop but covers a plan run.
    out['5'] = [
      { label: 'Peak band, vertical', formula: 'a', value: fmt(roof.ridgeBandDrop ?? 0, units) },
      { label: 'Peak band, in plan', formula: 'a / tan θ', value: fmt(roof.ridgeOrEaveBand, units) },
    ];
    return out;
  }

  if (isSteepRoofResult(roof)) {
    out['2'] = [{ label: 'Depth from rake', formula: 'a', value: fmtWidth(roof.rakeBand, boardSize, units) }];
    out['3'] =
      roof.pitchBand === '7-27'
        ? [
            {
              label: 'Width (straddles ridge)',
              formula: '2a',
              value: fmtDoubledWidth(roof.ridgeOrEaveBand, boardSize, units),
            },
          ]
        : [{ label: 'Width from eave', formula: 'a', value: fmtWidth(roof.ridgeOrEaveBand, boardSize, units) }];
    return out;
  }

  const m = rectangleMeasures(roof, boardSize);
  const tall = isTallRoofResult(roof);
  const shown = (value: number, nominal: number) => shownExtent(value, nominal, boardSize, units);
  if (m.zone3 && (m.zone2 || m.field || m.prime)) {
    out['3'] = [{ label: 'Leg width', formula: tall ? 'a' : '0.2h', value: shown(m.strip, m.thickness.nominal) }];
    if (m.layout !== 'Continuous corner perimeter') {
      if (m.leg.x === m.leg.target && m.leg.y === m.leg.target)
        out['3'].push({
          label: 'Leg length',
          formula: tall ? '2a' : '0.6h',
          value: shown(m.leg.x, m.leg.nominal),
        });
      else
        out['3'].push(
          { label: 'Nominal leg', formula: tall ? '2a' : '0.6h', value: fmt(m.leg.nominal, units) },
          { label: 'Applied L × B', value: fmt(m.leg.x, units) + ' × ' + fmt(m.leg.y, units) }
        );
    }
  }
  if (m.field || m.prime) {
    if (m.zone2)
      out['2'] = [{ label: 'Width', formula: tall ? 'a' : '0.6h', value: shown(m.band.y, m.band.nominal) }];
    if (m.field)
      out['1'] = m.prime
        ? [{ label: 'Width', formula: '1.2h - 0.6h', value: fmt(m.inner.y - m.band.y, units) }]
        : [
            {
              label: 'Width',
              formula: tall ? 'B - 2a' : 'B - 2(0.6h)',
              value: fmt(roof.roofWidth - 2 * m.band.y, units),
            },
          ];
    if (m.prime)
      out["1'"] = [
        { label: 'Width', formula: 'B - 2(1.2h)', value: fmt(roof.roofWidth - 2 * m.inner.y, units) },
        { label: 'Length', formula: 'L - 2(1.2h)', value: fmt(roof.roofLength - 2 * m.inner.x, units) },
      ];
  }
  return out;
}

/**
 * One level of a stepped building. The band figures come from the governing
 * region's multipliers — its own `h` when the two roofs are zoned separately,
 * the taller section's when they're zoned as one. The field (Zone 1/1')
 * figures come from the pieces as built, since a stepped roof's field is not
 * a plain inset of the footprint: there's no band along the abutment, and
 * under the combined treatment the roof is an L-shaped union. A field that
 * doesn't fill its own bounding box has no honest width or length, so it
 * contributes no figures — just its area, and the note the panel prints.
 */
function steppedZoneDimensions(
  section: SteppedSection,
  boardSize: number | undefined,
  units: LengthUnits
): Partial<Record<AnyZoneId, ZoneDimension[]>> {
  const { region, extents } = section;
  const out: Partial<Record<AnyZoneId, ZoneDimension[]>> = {};
  const push = (zoneId: AnyZoneId, row: ZoneDimension) => {
    (out[zoneId] ??= []).push(row);
  };

  // A region over Fig. 3.2.2a's height limit is laid out with Fig. 3.2.2f's
  // dimensions instead (see steppedRoofZones.ts), so the multipliers differ.
  const tall = region.regime.regime === 'tall';
  if (extents['2']) {
    push('2', { label: 'Width', formula: tall ? 'a' : '0.6h', value: fmtWidth(region.dEdge, boardSize, units) });
  }
  if (extents['3']) {
    push('3', {
      label: 'Leg width',
      formula: tall ? 'a' : '0.2h',
      value: fmtWidth(region.legWidth, boardSize, units),
    });
    push('3', {
      label: 'Leg length',
      formula: tall ? '2a' : '0.6h',
      value: fmtWidth(region.legLength, boardSize, units),
    });
  }

  const zone1 = extents['1'];
  const zone1Prime = extents["1'"];
  if (zone1 && zone1Prime) {
    // Zone 1 is the ring between the 0.6h and 1.2h lines here — a band
    // figure, like Zone 2's, not an extent.
    const band = Math.max(0, roundIfBoard(region.dInterior, boardSize) - roundIfBoard(region.dEdge, boardSize));
    push('1', { label: 'Width', formula: '1.2h - 0.6h', value: fmt(band, units) });
  } else if (zone1?.rectangular) {
    push('1', { label: 'Width', value: fmt(zone1.width, units) });
    push('1', { label: 'Length', value: fmt(zone1.length, units) });
  }
  if (zone1Prime?.rectangular) {
    push("1'", { label: 'Width', value: fmt(zone1Prime.width, units) });
    push("1'", { label: 'Length', value: fmt(zone1Prime.length, units) });
  }
  return out;
}

/** The board-rounded figure the geometry was actually built from, or the exact one when rounding is off. */
const roundIfBoard = (n: number, boardSize?: number) =>
  boardSize && boardSize > 0 ? roundUpToBoard(n, boardSize) : n;

/**
 * Wall zones of one section. Zone 5 is the corner strip of width `a` running
 * the full wall height; Zone 4 is the field left over, so it has no width of
 * its own. `a` is shown exact — computeWallZones takes no board size, so the
 * wall geometry is never rounded and a rounded figure here would claim
 * otherwise. Each section of a stepped building keeps its own `a`, which is
 * why this takes the walls rather than the whole result.
 */
function addWallDimensions(
  out: Partial<Record<AnyZoneId, ZoneDimension[]>>,
  walls: ComputationResult['walls'],
  units: LengthUnits
): void {
  if (walls.a && walls.pieces.some((p) => p.zoneId === '5')) {
    (out['5'] ??= []).push({ label: 'Width', formula: 'a', value: fmt(walls.a.a, units) });
  }
}

export function calculationBasis(result: ComputationResult): string {
  const walls =
    result.reference.basis === 'asce7-22'
      ? ['Unavailable']
      : [...new Set([result.walls.source, result.step?.upperWalls.source].filter(Boolean))];
  return `${result.reference.standard} (${result.reference.revision} revision). Roof — ${result.roof.source}. Walls — ${walls.join(', ')}. ${result.layout}${result.layout === 'rounded' && result.boardSizeFt ? ' (' + result.boardSizeFt + ' ft boards)' : ''}. Engine ${result.reference.engineVersion} · App ${result.reference.applicationVersion ?? 'standalone'} · ${result.reference.verificationStatus} · ${result.reference.ruleIds.join(', ')}.`;
}

export function layoutDescription(result: ComputationResult, board: number | undefined, units: LengthUnits) {
  const r = result.roof;
  if (r.kind !== 'lowSlope' && r.kind !== 'tall') return '';
  const m = rectangleMeasures(r, board);
  const f = (v: number) => fmt(v, units);
  switch (m.layout) {
    case 'Entire roof corner':
      return 'The entire roof is Zone 3.';
    case 'Continuous corner perimeter':
      return (
        'Zone 3 forms a continuous ' +
        f(m.strip) +
        ' perimeter around a ' +
        f(r.roofLength - 2 * m.strip) +
        ' × ' +
        f(r.roofWidth - 2 * m.strip) +
        ' Zone 2 interior.'
      );
    case 'Opposing corners meet':
      return (
        'Zone 3 strips are ' +
        f(m.strip) +
        ' wide with nominal ' +
        f(m.leg.nominal) +
        ' legs. Opposing corners meet across the ' +
        f(Math.min(r.roofLength, r.roofWidth)) +
        ' dimension.'
      );
    default:
      return m.layout;
  }
}

export function comparisonRows(r: ComputationResult, units: LengthUnits): string[][] {
  if (!r.rounded && !r.treatment.applied) return [];
  const exact = computeZoneTables({ ...r, ...r.exact }, undefined, units);
  const rounded = r.rounded ? computeZoneTables({ ...r, ...r.rounded }, r.boardSizeFt, units) : undefined;

  return exact.flatMap((a, i) => {
    const b = rounded?.[i];
    const rows = [[a.title + ' (ft²)', 'Exact', ...(b ? ['Rounded', 'Change'] : [])]];
    function add(label: string, x: number, y: number) {
      rows.push([label, x.toFixed(2), ...(b ? [y.toFixed(2), (y - x).toFixed(2)] : [])]);
    }
    const area = (table: ZoneTable | undefined, id: string) =>
      table?.zones.find((z) => z.zoneId === id)?.area ?? 0;
    for (const id of new Set([...a.zones, ...(b?.zones ?? [])].map((z) => z.zoneId)))
      add(ZONE_LABELS[id], area(a, id), area(b, id));
    add('Roof total', a.totals.roof, b?.totals.roof ?? 0);
    if (a.totals.walls) add('Wall total', a.totals.walls, b?.totals.walls ?? 0);
    if (r.treatment.applied)
      add('Zone 2 treatment (2 + 3)', area(a, '2') + area(a, '3'), area(b, '2') + area(b, '3'));
    return rows;
  });
}
export function reportNotes(r: ComputationResult) {
  return [
    ...r.reference.assumptions,
    ...r.reference.warnings,
    ...(r.rounded
      ? [
          'Roof boundaries round up independently to ' +
            r.boardSizeFt +
            ' ft boards before clipping.' +
            (r.reference.basis === 'fm1-28' ? ' Wall strips stay exact.' : ''),
        ]
      : []),
  ];
}

export const shownExtent = (value: number, nominal: number, boardSize: number | undefined, units: LengthUnits) =>
  boardSize && value > nominal && value === roundUpToBoard(nominal, boardSize)
    ? fmtWidth(nominal, boardSize, units)
    : fmt(value, units);
