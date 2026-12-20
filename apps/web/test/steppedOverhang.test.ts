import { describe, expect, it } from 'vitest';
import { formWith, zonesFor } from './fixtures';
import { computeZones } from '../src/lib/buildModel';
import { computeZoneTables } from '../src/lib/zoneDimensions';
import {
  parseProject,
  projectFromFragment,
  projectToFragment,
  serializeProject,
  type Project,
} from '../src/lib/project';
import { ENGINE_VERSION } from '@zones/engine';

// The overhang field is hidden while a building is stepped, and the engine
// rejects stepped overhangs, so a stored overhang must not block the building.
describe('a flat overhang left behind when the step is turned on', () => {
  for (const stepEaveHeight of [32, 28]) {
    it(`is ignored and gives the zero-overhang takeoff (${stepEaveHeight} ft second section)`, () => {
      const withOverhang = zonesFor({ overhangDepth: 2, stepEnabled: true, stepEaveHeight });
      const without = zonesFor({ overhangDepth: 0, stepEnabled: true, stepEaveHeight });
      expect(withOverhang.building.roof.overhangDepth).toBe(0);
      if (withOverhang.roof.kind !== 'stepped') throw new Error('Expected stepped');
      expect(withOverhang.roof).toEqual(without.roof);
      expect(computeZoneTables(withOverhang, undefined, 'decimal')).toEqual(
        computeZoneTables(without, undefined, 'decimal')
      );
    });
  }

  it('returns when the step is turned off', () => {
    const result = zonesFor({ overhangDepth: 2, stepEnabled: false });
    expect(result.building.roof.overhangDepth).toBe(2);
  });

  it('survives the file and link round trip', () => {
    const project: Project = {
      basis: 'fm1-28',
      layout: 'exact',
      engineVersion: ENGINE_VERSION,
      form: formWith({ overhangDepth: 2, stepEnabled: true }),
      boardSize: null,
      units: 'feetInches',
    };
    for (const read of [parseProject(serializeProject(project)), projectFromFragment(projectToFragment(project))]) {
      if (!read?.ok) throw new Error('Expected a project');
      expect(read.project.form.overhangDepth).toBe(2);
      expect(computeZones(read.project.form).ok).toBe(true);
      expect(computeZones({ ...read.project.form, stepEnabled: false }).ok).toBe(true);
    }
  });

  it('keeps the ASCE stepped-roof error', () => {
    const outcome = computeZones(formWith({ overhangDepth: 2, stepEnabled: true }), undefined, {
      basis: 'asce7-22',
    });
    expect(outcome).toEqual({ ok: false, error: 'ASCE 7-22 stepped roofs are pending verification.' });
  });
});
