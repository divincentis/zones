import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_PROJECT, projectToFragment, type Project } from '../src/lib/project';
import { previousProjects, readAutosave, readLink, writeAutosave } from '../src/lib/projectStorage';
import { formWith } from './fixtures';

afterEach(() => vi.unstubAllGlobals());

const job = (projectName: string, length: number): Project => ({
  ...DEFAULT_PROJECT,
  basis: 'fm1-28',
  form: formWith({ projectName, length }),
});

function storage(failing = () => false) {
  const data = new Map<string, string>();
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (failing()) throw new Error('QuotaExceededError');
        data.set(key, value);
      },
    },
  });
  return data;
}

it('reads a link the same way however it was followed', () => {
  const b = job('Bravo', 90);
  expect(readLink('#' + projectToFragment(b))).toMatchObject({ ok: true, project: b, notice: { text: /Previewing/ } });
  expect(readLink('#v=9')).toMatchObject({ ok: false, notice: { error: true, text: /could not be read/ } });
  // Somebody else's anchor, or no fragment at all, leaves the open building alone.
  for (const other of ['', '#', '#top', '#section-2']) expect(readLink(other)).toBeNull();
});

it('leaves the autosave alone for an untouched preview and keeps the prior job on the first edit', () => {
  storage();
  const a = job('Alpha', 150);
  writeAutosave(a);
  // Previewing B writes nothing; the page only shows it.
  const b = job('Bravo', 90);
  expect(readAutosave()).toEqual(a);
  // B's first edit saves with B as the checkpoint, as on a fresh load.
  const edited = job('Bravo', 91);
  expect(writeAutosave(edited, b)).toBe(true);
  expect(readAutosave()).toEqual(edited);
  expect(previousProjects()).toEqual(expect.arrayContaining([a, b]));
});

it('reports a failed save and keeps the job that was there', () => {
  let failing = false;
  storage(() => failing);
  const a = job('Alpha', 150);
  writeAutosave(a);
  failing = true;
  expect(writeAutosave(job('Alpha', 151), a)).toBe(false);
  failing = false;
  expect(readAutosave()).toEqual(a);
});
