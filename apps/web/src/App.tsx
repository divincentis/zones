import { ENGINE_VERSION } from '@zones/engine';
import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BuildingForm } from './components/BuildingForm';
import { PlanView2D } from './components/PlanView2D';
import { AssumptionsPanel } from './components/AssumptionsPanel';
import { DisclaimerModal } from './components/DisclaimerModal';
import { HelpModal } from './components/HelpModal';
import { ProjectBar } from './components/ProjectBar';
import { boardRoundingApplies, computeZones, type FormState } from './lib/buildModel';
import type { StandardView, ViewRequest } from './components/CameraRig';
import type { HoverInfo } from './lib/hoverInfo';
import type { LengthUnits } from './lib/lengthFormat';
import { captureView } from './lib/captureView';
import { checkProject, type Project } from './lib/project';
import { clearLinkFromAddress, loadInitialProject, readLink, writeAutosave, type Notice } from './lib/projectStorage';
import { ZONE_LABELS } from './lib/zoneColors';
import { APP_VERSION } from './version';

type ViewMode = '3d' | '2d';

/**
 * The 3D view is most of the app's weight (three.js is over a megabyte) and
 * none of what a visitor needs first: the form, the figures and the plan all
 * work without it. So it is a chunk of its own — asked for here, as the app's
 * own script starts, rather than when the view first renders, so that it
 * downloads alongside everything else instead of after it.
 */
const scene3dModule = import('./components/Scene3D');
// Observed here so that a failed download is not also an unhandled rejection;
// the view's error boundary reports it when the view is actually wanted.
scene3dModule.catch(() => undefined);
const Scene3D = lazy(() => scene3dModule.then((module) => ({ default: module.Scene3D })));

/**
 * Catches the 3D view failing to load or to start — a dropped connection, or
 * a page left open across a deploy, whose chunk is no longer on the server —
 * and says what to do about it, where it would otherwise blank the whole app.
 */
class ViewBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="app-error" role="alert">
        <h2>The 3D view didn&apos;t load</h2>
        <p>
          The plan, the figures and the PDF still work — choose 2D above. Reloading the page usually brings the 3D
          view back.
        </p>
        <p style={{ marginTop: 12 }}>
          <button type="button" className="view-button" onClick={() => window.location.reload()}>
            Reload
          </button>
        </p>
      </div>
    );
  }
}

type ExportState = 'idle' | 'working' | 'done' | { error: string };

/**
 * The three panels. Side by side on a wide screen; on a phone only one is
 * shown at a time, picked from the tab bar. Which one is "active" is always
 * tracked, and it is the stylesheet (theme.css, "Layout") that decides
 * whether that hides the others — so nothing here asks how wide the screen is.
 */
type Panel = 'inputs' | 'view' | 'results';

const PANEL_LABELS: Record<Panel, string> = {
  inputs: 'Building',
  view: 'View',
  results: 'Zones',
};

export function App() {
  // Where the building came from as the page opens: a followed link, else
  // what was here last time, else the default. A link followed later in the
  // same page is picked up on hashchange, below.
  const [initial] = useState(loadInitialProject);
  const [notice, setNotice] = useState<Notice | undefined>(initial.notice);
  const [building, setBuilding] = useState<FormState>(initial.project.form);
  const [title, setTitle] = useState(initial.project.form.projectName);
  const form = useMemo(
    () => (building.projectName === title ? building : { ...building, projectName: title }),
    [building, title]
  );
  const [view, setView] = useState<ViewMode>('3d');
  const [panel, setPanel] = useState<Panel>('view');
  const [hovered, setHovered] = useState<HoverInfo | null>(null);
  /**
   * The last zone pointed at, kept after the pointer leaves. A finger has no
   * hover: it touches a zone and lifts, and on a phone the panel that would
   * have described the zone is on another tab. The view shows this instead.
   */
  const [touched, setTouched] = useState<HoverInfo | null>(null);
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);
  /** Board width (ft) to round zone widths up to for takeoff, e.g. 4 or 8 ft. null = off. */
  const [basis, setBasis] = useState(initial.project.basis);
  const [layout, setLayout] = useState(initial.project.layout);
  const [savedEngine, setSavedEngine] = useState(initial.project.engineVersion);
  const [boardSize, setBoardSize] = useState<number | null>(initial.project.boardSize);
  const [units, setUnits] = useState<LengthUnits>(initial.project.units);
  const [disclaimerAcknowledged, setDisclaimerAcknowledged] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [exporting, setExporting] = useState<ExportState>('idle');
  // How the 3D view is looked at — not part of the building, so not saved with it.
  const [showLabels, setShowLabels] = useState(true);
  const [viewRequest, setViewRequest] = useState<ViewRequest>({ view: 'corner', id: 0 });
  const lookFrom = (next: StandardView) => setViewRequest((last) => ({ view: next, id: last.id + 1 }));

  // A name edit changes the report title but leaves every coordinate intact.
  // Parapet treatment only exists for FM 1-28 flat roofs, the only place its checkbox shows. Elsewhere the
  // saved choice is kept but not sent, so it cannot raise a warning the user has no control to clear.
  const outcome = useMemo(() => {
    const treatable = basis === 'fm1-28' && building.roofType === 'flat';
    const input = treatable ? building : { ...building, applyParapetTreatment: false };
    return computeZones(input, boardSize ?? undefined, { basis, layout });
  }, [building, boardSize, basis, layout]);
  // A board width can be set and still change nothing (a gable over 45°). computeZones then lays the
  // building out exact, and so does everything drawn or exported from it; the stored choice is untouched.
  const roundingApplies = !outcome.ok || boardRoundingApplies(outcome.result);
  const activeBoard = layout === 'rounded' && roundingApplies ? boardSize : null;
  // Whether FM 1-28 could zone what ASCE rejects; only asked while the ASCE error is showing.
  const fmCanZone = useMemo(
    () => !outcome.ok && basis === 'asce7-22' && computeZones(building, boardSize ?? undefined).ok,
    [outcome, basis, building, boardSize]
  );
  const project = useMemo(
    () => ({ form, boardSize, units, basis, layout, engineVersion: ENGINE_VERSION }),
    [form, boardSize, units, basis, layout]
  );
  // The untouched default is not a job anyone made, so it is not worth keeping in History.
  const checkpoint = useRef<Project | undefined>(initial.isDefault ? undefined : initial.project);
  // Idempotent, so StrictMode's second run is harmless.
  useEffect(() => {
    if (initial.badLink && window.location.hash) clearLinkFromAddress();
  }, [initial]);
  const lastSaved = useRef(initial.project);
  const [saveFailed, setSaveFailed] = useState(false);
  /** The fragment of the link the open building was previewed from, until that building is first saved. */
  const linkOrigin = useRef<string | null>(initial.hadLink && !initial.badLink ? window.location.hash : null);
  /** Saves edits still waiting for the autosave timer; true when there are none left. */
  const pendingFlush = useRef<(() => boolean) | null>(null);
  useEffect(() => {
    const previous = lastSaved.current;
    if (
      previous.form === form &&
      previous.units === units &&
      previous.boardSize === boardSize &&
      previous.layout === layout &&
      previous.basis === basis
    )
      return;
    if (!checkProject(project).ok) return;
    const origin = linkOrigin.current;
    const flush = () => {
      if (lastSaved.current === project) return true;
      const saved = writeAutosave(project, checkpoint.current);
      setSaveFailed(!saved);
      if (saved) {
        lastSaved.current = project;
        checkpoint.current = undefined;
        // Stored with the current engine now, so the legacy-rules notice has served its purpose.
        setSavedEngine(ENGINE_VERSION);
        // The link this building was previewed from comes off the address, and only that one: a link
        // followed since then belongs to the building now open, and stays for it.
        if (origin !== null && linkOrigin.current === origin) {
          if (window.location.hash === origin) clearLinkFromAddress();
          linkOrigin.current = null;
        }
      }
      return saved;
    };
    pendingFlush.current = flush;
    const timer = window.setTimeout(flush, 300);
    const hide = () => {
      if (document.hidden) flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hide);
    return () => {
      if (pendingFlush.current === flush) pendingFlush.current = null;
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [project]);

  // A link followed within the open page — pasted over this one, or reached with Back or Forward — changes
  // only the fragment, so the page does not reload. It opens as a preview, as it would on a fresh load: shown,
  // not saved until edited, with the job before it kept in History by that first save.
  useEffect(() => {
    const follow = () => {
      const linked = readLink(window.location.hash);
      if (!linked) return;
      if (!linked.ok) {
        setNotice(linked.notice);
        clearLinkFromAddress();
        return;
      }
      // Whatever was typed into the open building is saved before the link replaces it on screen.
      if (pendingFlush.current && !pendingFlush.current()) {
        setNotice({
          text: 'The shared building was not opened: your changes could not be saved first. Save a file, then follow the link again.',
          error: true,
        });
        return;
      }
      const next = linked.project;
      linkOrigin.current = window.location.hash;
      // A preview: nothing to save until it is edited. Its first save keeps it and the job before it in History.
      lastSaved.current = next;
      checkpoint.current = next;
      setBuilding(next.form);
      setTitle(next.form.projectName);
      setBasis(next.basis);
      setLayout(next.layout);
      setSavedEngine(next.engineVersion);
      setBoardSize(next.boardSize);
      setUnits(next.units);
      setNotice(linked.notice);
    };
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);

  const openProject = (next: Project) => {
    checkpoint.current = project;
    setBuilding(next.form);
    setTitle(next.form.projectName);
    setBasis(next.basis);
    setLayout(next.layout);
    setSavedEngine(next.engineVersion);
    setBoardSize(next.boardSize);
    setUnits(next.units);
  };

  // F1 is blocked rather than bound, as on every zbCAD tool: an accidental press
  // should cost nothing, and left alone Chrome opens its own help in a new tab.
  // Help is the button over the view.
  useEffect(() => {
    const blockF1 = (e: KeyboardEvent) => {
      if (e.key === 'F1') e.preventDefault();
    };
    window.addEventListener('keydown', blockF1);
    return () => window.removeEventListener('keydown', blockF1);
  }, []);

  // Its area is stale the moment the building changes.
  useEffect(() => {
    setTouched(null);
    setHovered(null);
  }, [outcome, units]);

  useEffect(() => {
    if (exporting !== 'done') return;
    const timer = window.setTimeout(() => setExporting('idle'), 5000);
    return () => window.clearTimeout(timer);
  }, [exporting]);

  // The PDF writer is the other heavy piece, wanted only when asked for.
  const exportPdf = async () => {
    if (!outcome.ok) return;
    setExporting('working');
    try {
      const snapshot = view === '3d' && canvasEl ? captureView(canvasEl) : null;
      const { exportZonePdf } = await import('./lib/pdfExport');
      // From the 3D view the PDF leads with that view as framed; from the
      // plan there is no framed view, so it leads with the plan.
      exportZonePdf(snapshot, outcome.result, form, activeBoard ?? undefined, units, APP_VERSION);
      setExporting('done');
    } catch (error) {
      setExporting({ error: error instanceof Error ? error.message : String(error) });
    }
  };

  const handleHover = (info: HoverInfo | null) => {
    setHovered(info);
    if (info) setTouched(info);
  };

  return (
    <div className="app">
      {!disclaimerAcknowledged && <DisclaimerModal onAcknowledge={() => setDisclaimerAcknowledged(true)} />}
      {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
      <aside className="app-panel app-inputs" data-active={panel === 'inputs'}>
        <h1 style={{ fontSize: 15, margin: '0 0 4px' }}>
          <a href="/" className="brand-link">
            zbCAD
          </a>
          <span className="brand-sep">/</span>
          Wind Zone Visualizer
        </h1>
        <div style={{ fontSize: 11, color: 'var(--text-secondary)', margin: '0 0 4px', opacity: 0.7 }}>
          v{APP_VERSION}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '0 0 10px', minHeight: 15 }}>
          {form.projectName.trim()}
        </div>
        <ProjectBar project={project} onOpen={openProject} notice={notice} />
        {saveFailed && <p role="alert">Autosave failed. Save a file before leaving.</p>}
        <div className="basis-controls">
          <label>
            Calculation basis
            <select value={basis} onChange={(e) => setBasis(e.target.value as Project['basis'])}>
              <option value="asce7-22">ASCE 7-22 · preliminary</option>
              <option value="fm1-28">FM 1-28 · April 2026</option>
            </select>
          </label>
          {savedEngine !== ENGINE_VERSION && (
            <p>
              Opened from {savedEngine} rules. Recalculated with engine {ENGINE_VERSION}. Review dimensions and
              parapet treatment.
            </p>
          )}
          {basis === 'asce7-22' && (
            <p>Rectangular roofs only. Wall zones and parapet treatment are unavailable.</p>
          )}
          {outcome.ok &&
            outcome.result.reference.warnings
              .filter((w) => w.startsWith('Between'))
              .map((w) => <p key={w}>{w}</p>)}
        </div>
        <BuildingForm
          asce={basis === 'asce7-22'}
          form={form}
          onChange={setBuilding}
          onNameChange={setTitle}
          boardSize={boardSize}
          boardRoundingApplies={roundingApplies}
          onBoardSizeChange={(v) => {
            // Only toggling the board takeoff picks a layout; a width change keeps the user's choice.
            if ((v === null) !== (boardSize === null)) setLayout(v === null ? 'exact' : 'rounded');
            setBoardSize(v);
          }}
          units={units}
          onUnitsChange={setUnits}
        />
        <div className="basis-controls">
          {boardSize !== null && (
            <label>
              Drawing and export
              <select
                value={roundingApplies ? layout : 'exact'}
                disabled={!roundingApplies}
                onChange={(e) => setLayout(e.target.value as Project['layout'])}
              >
                <option value="exact">Exact</option>
                <option value="rounded">Board-rounded</option>
              </select>
            </label>
          )}
          {basis === 'fm1-28' && form.roofType === 'flat' && (
            <>
              {form.parapetHeight > 0 && (
                <label>
                  <input
                    type="checkbox"
                    checked={form.parapetContinuous}
                    onChange={(e) => setBuilding({ ...form, parapetContinuous: e.target.checked })}
                  />{' '}
                  Continuous perimeter parapet
                </label>
              )}
              {form.stepEnabled && form.stepParapetHeight > 0 && (
                <label>
                  <input
                    type="checkbox"
                    checked={form.stepParapetContinuous}
                    onChange={(e) => setBuilding({ ...form, stepParapetContinuous: e.target.checked })}
                  />{' '}
                  Continuous on section 2
                </label>
              )}
              {outcome.ok && (outcome.result.treatment.eligible || form.applyParapetTreatment) && (
                <label>
                  <input
                    type="checkbox"
                    checked={form.applyParapetTreatment}
                    onChange={(e) => setBuilding({ ...form, applyParapetTreatment: e.target.checked })}
                  />{' '}
                  Use Zone 2 values for qualifying corners
                </label>
              )}
            </>
          )}
        </div>
      </aside>

      <main className="app-panel app-view" data-active={panel === 'view'}>
        <div className="view-bar">
          <div className="view-left">
            <div role="group" aria-label="View" className="view-toggle">
              {(['3d', '2d'] as ViewMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className="view-button"
                  aria-pressed={view === mode}
                  onClick={() => setView(mode)}
                >
                  {mode.toUpperCase()}
                </button>
              ))}
            </div>
            {view === '3d' && outcome.ok && (
              <div role="group" aria-label="3D view" className="view-toggle">
                {(
                  [
                    ['corner', 'Reset'],
                    ['top', 'Top'],
                    ['front', 'Front'],
                  ] as const
                ).map(([standard, label]) => (
                  <button
                    key={standard}
                    type="button"
                    className="view-button view-button-small"
                    onClick={() => lookFrom(standard)}
                  >
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  className="view-button view-button-small"
                  aria-pressed={showLabels}
                  onClick={() => setShowLabels((on) => !on)}
                >
                  Labels
                </button>
              </div>
            )}
          </div>
          <div className="view-export">
            {outcome.ok && (
              <>
                {typeof exporting === 'object' ? (
                  <span role="alert">PDF export failed. {exporting.error}</span>
                ) : (
                  <span role="status">{exporting === 'done' ? 'PDF saved' : ''}</span>
                )}
                <button
                  type="button"
                  className="view-button view-button-primary"
                  onClick={exportPdf}
                  disabled={exporting === 'working' || (view === '3d' && !canvasEl)}
                >
                  {exporting === 'working' ? 'Preparing…' : 'Export PDF'}
                </button>
              </>
            )}
            <button type="button" className="view-button" onClick={() => setHelpOpen(true)}>
              Help
            </button>
          </div>
        </div>

        <div className="basis-stamp">
          {basis === 'asce7-22' ? 'ASCE 7-22 · preliminary' : 'FM 1-28'} ·{' '}
          {activeBoard ? activeBoard + ' ft boards' : 'Exact'} · Engine {ENGINE_VERSION}
        </div>
        {outcome.ok ? (
          view === '3d' ? (
            <ViewBoundary>
              {/* While the 3D chunk is on its way the plan stands in for it:
                  the same building, drawn by code that is already here. */}
              <Suspense
                fallback={
                  <>
                    <PlanView2D result={outcome.result} onHover={handleHover} hovered={hovered} units={units} />
                    <div className="view-loading" role="status">
                      Loading the 3D view…
                    </div>
                  </>
                }
              >
                <Scene3D
                  result={outcome.result}
                  onHover={handleHover}
                  hovered={hovered}
                  onCanvasReady={setCanvasEl}
                  boardSize={activeBoard}
                  units={units}
                  showLabels={showLabels}
                  viewRequest={viewRequest}
                />
              </Suspense>
            </ViewBoundary>
          ) : (
            <PlanView2D result={outcome.result} onHover={handleHover} hovered={hovered} units={units} />
          )
        ) : (
          <div className="app-error" role="alert">
            <h2>This building can&apos;t be zoned yet</h2>
            <p>{outcome.error}</p>
            {fmCanZone && (
              <button className="view-button" onClick={() => setBasis('fm1-28')}>
                Switch to FM 1-28
              </button>
            )}
          </div>
        )}

        {outcome.ok && touched && (
          <button
            type="button"
            className="zone-chip"
            aria-label="Dismiss zone details"
            onClick={() => {
              setTouched(null);
              setHovered(null);
            }}
          >
            <strong>
              {ZONE_LABELS[touched.zoneId]} ({touched.source})
            </strong>{' '}
            {touched.area.toFixed(1)} ft²
            <span aria-hidden="true" className="zone-chip-close">
              ×
            </span>
          </button>
        )}
      </main>

      <aside className="app-panel app-results" data-active={panel === 'results'}>
        {outcome.ok ? (
          <AssumptionsPanel
            result={outcome.result}
            form={form}
            hovered={hovered}
            boardSize={activeBoard}
            units={units}
          />
        ) : (
          <p className="app-empty">Zone areas and figures appear here once the building can be zoned.</p>
        )}
      </aside>

      <nav className="app-tabs" aria-label="Panels">
        {(Object.keys(PANEL_LABELS) as Panel[]).map((key) => (
          <button
            key={key}
            type="button"
            className="app-tab"
            aria-pressed={panel === key}
            onClick={() => setPanel(key)}
          >
            {PANEL_LABELS[key]}
          </button>
        ))}
      </nav>
    </div>
  );
}
