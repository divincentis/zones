import { expect, it } from 'vitest';
import { formWith, zonesFor } from './fixtures';
import { computeZoneTables } from '../src/lib/zoneDimensions';
import { keyFigures } from '../src/lib/keyFigures';
import { describeRoofHover } from '../src/lib/hoverInfo';

for (const ridgeAlong of ['length', 'width'] as const) {
  for (const pitchDegrees of [20, 35]) {
    it(`uses clipped gable widths at ${pitchDegrees}° with ridge along ${ridgeAlong}`, () => {
      const form = formWith({ roofType: 'gable', length: 40, width: 10, pitchDegrees, ridgeAlong });
      const result = zonesFor(form, 8);
      const { roof } = result;
      if (roof.kind !== 'gable') throw new Error('Expected gable');
      const [u, v] = ridgeAlong === 'length' ? [0, 1] as const : [1, 0] as const;
      const corner = roof.pieces.find((p) => p.zoneId === '3')!;
      const span = (axis: 0 | 1) => {
        const coords = corner.vertices.map((p) => p[axis]);
        return Math.max(...coords) - Math.min(...coords);
      };
      const rake = span(u);
      const across = span(v);
      const side = pitchDegrees === 20 ? across / 2 : across;
      expect(roof.applied).toEqual({ rake, ridgeOrEave: side });
      const table = computeZoneTables(result, 8, 'decimal')[0]!;
      const dimensions = table.zones.flatMap((z) => z.rows);
      const depth = dimensions.find((row) => row.label === 'Depth from rake')!.value;
      const width = table.zones.find((z) => z.zoneId === '3')!.rows[0]!.value;
      expect(parseFloat(depth)).toBe(rake);
      expect(parseFloat(width)).toBe(across);
      const { rows, paramLines } = keyFigures(result, form, 8, 'decimal');
      const band = pitchDegrees === 20 ? 'Ridge band per side' : 'Eave band';
      for (const [label, n] of [['Rake band', rake], [band, side]] as const) {
        expect(parseFloat(rows.find((r) => r.label === label)!.value)).toBe(n);
        expect(paramLines.join(' ')).toContain(label + ' ' + n.toFixed(2) + ' ft');
      }
      const hover = describeRoofHover('3', corner.area, result, 'decimal');
      expect(hover.note).toContain(depth);
      expect(hover.note).toContain(width);
    });
  }
}
