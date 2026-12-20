import {
  checkProject,
  AUTOSAVE_KEY,
  DEFAULT_PROJECT,
  parseProject,
  projectFromFragment,
  projectToFragment,
  serializeProject,
  type Project,
} from './project';

/**
 * The browser side of a project: where the open building comes from when the
 * page loads, and where it is kept between visits. project.ts decides what a
 * valid project is; nothing here trusts what it reads until that has.
 */

/** Something to tell the user about how a building was opened. */
export interface Notice {
  text: string;
  error?: boolean;
}

export interface InitialProject {
  project: Project;
  /** Something to tell the user about how the page opened, if there is anything. */
  notice?: Notice;
  /** The address carried a building, good or bad, which should now come off it. */
  hadLink: boolean;
  /** The address carried a building that could not be read: take it off at once, since there is nothing to preview. */
  badLink: boolean;
  /** Nothing came from a link or an autosave: the page opened on the default building. */
  isDefault: boolean;
}

/**
 * A link wins over the autosave: whoever followed one meant to see that
 * building. Failing either, the default building.
 */
export function loadInitialProject(): InitialProject {
  const linked = readLink(window.location.hash);
  if (linked?.ok) {
    return { project: linked.project, notice: linked.notice, hadLink: true, badLink: false, isDefault: false };
  }
  const notice = linked?.notice;

  const saved = readAutosave();
  return {
    project: saved ?? DEFAULT_PROJECT,
    notice,
    hadLink: linked !== null,
    badLink: linked !== null,
    isDefault: !saved,
  };
}

/**
 * The building an address's fragment carries, with what to tell the user
 * about it: null when the fragment is not one of ours (somebody else's
 * anchor, or none), which leaves the open building alone. Read the same way
 * as the page opens and when a link is followed within an open page.
 */
export function readLink(hash: string): { ok: true; project: Project; notice: Notice } | { ok: false; notice: Notice } | null {
  const linked = projectFromFragment(hash);
  if (!linked) return null;
  if (linked.ok)
    return {
      ok: true,
      project: linked.project,
      notice: { text: 'Previewing a shared building. Editing it starts a new autosave.' },
    };
  return { ok: false, notice: { text: `The link's building could not be read (${linked.error}).`, error: true } };
}

export function readAutosave(): Project | null {
  try {
    const text = window.localStorage.getItem(AUTOSAVE_KEY);
    const read = text ? parseProject(text) : null;
    return read?.ok ? read.project : null;
  } catch {
    // Storage switched off, or private browsing: there is simply no autosave.
    return null;
  }
}

const HISTORY_KEY = AUTOSAVE_KEY + '.history';

export function previousProjects(): Project[] {
  try {
    const entries: unknown = JSON.parse(window.localStorage.getItem(HISTORY_KEY) ?? '[]');
    if (!Array.isArray(entries)) return [];
    return entries.flatMap((entry) => {
      const read = checkProject(entry);
      return read.ok ? [read.project] : [];
    });
  } catch {
    return [];
  }
}

// Keep checkpoints at project boundaries, so typing ten digits cannot
// evict the job that was open before following a link or opening a file.
export function writeAutosave(project: Project, checkpoint?: Project): boolean {
  try {
    if (!checkProject(project).ok) return false;
    const next = serializeProject(project);
    const prior = checkpoint ? readAutosave() : null;
    const backups = [checkpoint, prior].filter(
      (p): p is Project => !!p && checkProject(p).ok && serializeProject(p) !== next
    );
    if (checkpoint && backups.length) {
      const unique = new Map([...backups, ...previousProjects()].map((p) => [serializeProject(p), p]));
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify([...unique.values()].slice(0, 10)));
    }
    window.localStorage.setItem(AUTOSAVE_KEY, next);
    return true;
  } catch {
    return false;
  }
}

/**
 * Takes a followed link's building off the address: a readable one after the
 * first successful save, an unreadable one as soon as the page opens.
 * Left there, it would go stale with the first edit (or repeat its error) and
 * then reopen over the autosave on every reload.
 */
export function clearLinkFromAddress(): void {
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
}

/** The address that opens this building for whoever is sent it. */
export function shareUrl(project: Project): string {
  const fragment = projectToFragment(project);
  return window.location.origin + window.location.pathname + (fragment ? `#${fragment}` : '');
}
