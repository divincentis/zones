import type { Vec2 } from '@zones/engine';

// Plan zones are unions of axis-aligned rectangles. Split at every T-junction
// before cancelling shared edges. Holes retain opposite winding.
export function zoneLoops(rectangles: Vec2[][]): Vec2[][] {
  const axes = ([0, 1] as const).map((d) =>
    Array.from(new Set(rectangles.flat().map((p) => Number(p[d].toFixed(8))))).sort((a, b) => a - b)
  );
  const xs = axes[0]!,
    ys = axes[1]!;
  const stride = xs.length;
  const point = (i: number): Vec2 => [xs[i % stride]!, ys[Math.floor(i / stride)]!];
  const edges = new Map<number, Set<number>>();
  function edge(a: number, b: number) {
    const opposite = edges.get(b);
    if (opposite?.delete(a)) {
      if (!opposite.size) edges.delete(b);
      return;
    }
    if (!edges.has(a)) edges.set(a, new Set());
    edges.get(a)!.add(b);
  }
  const occupied = new Set<number>();
  for (const rect of rectangles) {
    const ix = rect.map((p) => xs.indexOf(Number(p[0].toFixed(8)))),
      iy = rect.map((p) => ys.indexOf(Number(p[1].toFixed(8))));
    for (let y = Math.min(...iy); y < Math.max(...iy); y++)
      for (let x = Math.min(...ix); x < Math.max(...ix); x++) {
        const a = y * stride + x;
        if (occupied.has(a)) throw Error('Overlapping zone rectangles at (' + xs[x] + ', ' + ys[y] + ') ft.');
        occupied.add(a);
        edge(a, a + 1);
        edge(a + 1, a + 1 + stride);
        edge(a + 1 + stride, a + stride);
        edge(a + stride, a);
      }
  }
  const loops: Vec2[][] = [];
  const direction = (a: number, b: number) => [1, stride, -1, -stride].indexOf(b - a);
  while (edges.size) {
    const start = edges.keys().next().value!;
    let current = start,
      heading = 0;
    const path: number[] = [];
    do {
      const choices = edges.get(current);
      if (!choices) throw Error('Open zone boundary');
      // At a diagonal contact take the left turn to keep both loops simple.
      const order = [1, 0, 3, 2].map((turn) => (heading + turn) % 4);
      const score = (v: number) => order.indexOf(direction(current, v));
      const next = Array.from(choices).sort((a, b) => score(a) - score(b))[0]!;
      choices.delete(next);
      if (!choices.size) edges.delete(current);
      path.push(current);
      heading = direction(current, next);
      current = next;
    } while (current !== start);
    const n = path.length;
    loops.push(
      path.filter((v, i) => direction(path[(i + n - 1) % n]!, v) !== direction(v, path[(i + 1) % n]!)).map(point)
    );
  }
  return loops;
}
