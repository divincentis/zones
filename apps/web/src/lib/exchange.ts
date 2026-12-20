import { zoneLoops } from './zoneLoops';
import { rectFrame, type Vec2 } from '@zones/engine';
import { DEFAULT_PROJECT, checkProject, type Project, type ProjectCheck } from './project';
import type { PlanSheet } from './planSheet';
import type { ZoneTable } from './zoneDimensions';
import { ZONE_LABELS } from './zoneColors';
import { pdfSafe } from './pdfText';

// A drawing declares physical units separately from how it formats dimensions.
// Only import an unambiguous footprint. A bounding box would silently turn
// a courtyard or an angled corner into roof area.
// The drawing supplies a building, not settings: basis, units, board width and
// layout stay as the user has them.
export function importFootprint(text: string, current: Project = DEFAULT_PROJECT): ProjectCheck {
  try {
    const doc = JSON.parse(text);
    const units = new Map([
      ['feet', 1],
      ['inches', 1 / 12],
      ['meters', 1 / 0.3048],
      ['centimeters', 1 / 30.48],
      ['millimeters', 1 / 304.8],
    ]);
    const scale = units.get(doc.units?.drawingUnit);
    if (doc.format !== 'browser-2d-draft' || !scale)
      throw new Error('Expected a zbCAD drawing with declared units.');
    const loops = doc.entities.filter(
      (e: { type: string; closed: boolean }) => e.type === 'PLINE' && e.closed === true
    );
    const loop = loops[0];
    if (loops.length !== 1 || loop.points.length !== 4 || loop.bulges?.some((v: number) => v !== 0))
      throw new Error('Use one closed rectangular polyline without arcs.');
    const points: Vec2[] = loop.points.map(({ x, y }: { x: number; y: number }) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Invalid corner.');
      return [x * scale, y * scale];
    });
    const { length, width } = rectFrame(points);
    return checkProject({ ...current, form: { projectName: doc.name ?? '', length, width } });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid drawing' };
  }
}

/** Zone rows carry the short calculation basis; assumptions and warnings follow as rows of their own. */
export function zoneCsv(
  tables: ZoneTable[],
  basis: string,
  comparison: string[][] = [],
  notes: string[] = []
): string {
  const rows = [['Section', 'Elevation (ft)', 'Zone', 'Area (sq ft)', 'Basis']];
  for (const t of tables) {
    const add = (name: string, area: number) =>
      rows.push([t.title, String(t.elevation ?? ''), name, area.toFixed(4), basis]);
    for (const zone of t.zones) add(ZONE_LABELS[zone.zoneId], zone.area);
    add('Roof total', t.totals.roof);
    if (t.totals.walls) add('Wall total', t.totals.walls);
  }
  if (comparison.length) rows.push([], ...comparison);
  if (notes.length) rows.push([], ...notes.map((note) => ['Note', note]));
  return (
    rows.map((row) => row.map((cell) => '"' + cell.replaceAll('"', '""') + '"').join(',')).join('\r\n') + '\r\n'
  );
}

// Invert the sheet projection so the drawing opens at full size in feet.
// Dimension text stays as TEXT for compatibility with lightweight readers.
export function planDxf(sheet: PlanSheet): string {
  const [ox, oy] = sheet.toSheet(0, 0);
  const scale = sheet.pointsPerFoot;
  const x = (v: number) => (v - ox) / scale;
  const y = (v: number) => (oy - v) / scale;
  const data: (string | number)[] = [
    0,
    'SECTION',
    2,
    'HEADER',
    9,
    '$ACADVER',
    1,
    'AC1015',
    9,
    '$INSUNITS',
    70,
    2,
    0,
    'ENDSEC',
    0,
    'SECTION',
    2,
    'ENTITIES',
  ];
  function line(layer: string, a: Vec2, b: Vec2) {
    data.push(0, 'LINE', 8, layer, 10, x(a[0]), 20, y(a[1]), 11, x(b[0]), 21, y(b[1]));
  }
  const groups = new Map<string, Vec2[][]>();
  data.push(
    0,
    'TEXT',
    8,
    'CALCULATION_INFO',
    10,
    x(0),
    20,
    y(0) + 12 / scale,
    40,
    7 / scale,
    1,
    pdfSafe(sheet.calculation).replace(/[^ -~]/g, '-')
  );
  for (const p of sheet.prims) {
    if (p.kind === 'line') line(p.role === 'dim' ? 'DIMENSIONS' : 'PLAN', [p.x1, p.y1], [p.x2, p.y2]);
    else if (p.kind === 'text') {
      const tx = x(p.x),
        ty = y(p.y);
      const label = pdfSafe(p.text)
        .replaceAll('°', '%%d')
        .replaceAll('×', 'x')
        .replace(/[^ -~]/g, '-');
      data.push(
        0,
        'TEXT',
        8,
        'LABELS',
        10,
        tx,
        20,
        ty,
        40,
        (p.size * 0.75) / scale,
        1,
        label,
        50,
        p.vertical ? 90 : 0,
        72,
        { start: 0, middle: 1, end: 2 }[p.anchor],
        73,
        2,
        11,
        tx,
        21,
        ty
      );
    } else if (p.kind === 'poly') {
      p.points.forEach((a, i) => line('PLAN', a, p.points[(i + 1) % p.points.length]!));
    } else if (p.hover) {
      const layer =
        p.hover.source.toUpperCase() +
        '_ZONE_' +
        p.zoneId.replace("'", '_PRIME') +
        (p.hover.section ? '_UPPER' : '');
      if (!groups.has(layer)) groups.set(layer, []);
      groups.get(layer)!.push(p.points.map((v) => [x(v[0]), y(v[1])]));
    }
  }
  for (const [layer, rectangles] of groups)
    for (const loop of zoneLoops(rectangles)) {
      data.push(0, 'LWPOLYLINE', 100, 'AcDbEntity', 8, layer, 100, 'AcDbPolyline', 90, loop.length, 70, 1);
      for (const [px, py] of loop) data.push(10, px, 20, py);
    }
  return [...data, 0, 'ENDSEC', 0, 'EOF', ''].join('\r\n');
}

export function downloadText(name: string, content: string, type: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
