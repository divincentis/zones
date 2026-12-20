import { useEffect, useRef } from 'react';

interface HelpModalProps {
  onClose: () => void;
}

/**
 * The tool's documentation, in the same shape as every other zbCAD tool's
 * Help: what it is, how to use it, then files. A native <dialog> opened
 * modal, so Esc and focus trapping come from the browser; the heading takes
 * focus on open, or the browser would focus "Got it" at the bottom and open
 * the help scrolled to its end.
 */
export function HelpModal({ onClose }: HelpModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog ref={ref} className="help-dialog" aria-labelledby="help-title" onClose={onClose}>
      <form method="dialog">
        <div className="help-head">
          <h2 id="help-title" tabIndex={-1} autoFocus>
            Wind Zone Visualizer
          </h2>
          <button value="close" className="help-x" aria-label="Close">
            ×
          </button>
        </div>
        <div className="help-body">
          <p className="help-about">
            New projects and rectangular CAD imports start in ASCE 7-22. Older projects open in FM 1-28. Switch the
            basis to compare without changing the building. These are preliminary layouts for takeoff only.
          </p>

          <h3>The building</h3>
          <ul>
            <li>
              Enter the building in the <b>Building</b> panel: length <b>L</b>, width <b>B</b> and height, the roof
              type, and any parapet or overhang. The view and the figures follow every change. If the building
              can&apos;t be zoned as entered, the view says why.
            </li>
            <li>
              <b>Open</b> also accepts a .zbCAD.json drawing with one closed rectangular polyline. Its first edge
              sets length. Check the default height and roof after importing. Use History for previous buildings
              and the Zones panel for CSV quantities and a full-size DXF in feet.
            </li>
            <li>
              ASCE covers flat rectangular roofs and, through 60 ft, low slopes up to 7° for gable and hip or 3°
              for monoslope. Height is measured at the eave, using the low eave on monoslope roofs. Above 60 ft
              this tool uses the flat roof a-based method. Gray walls provide context only.
            </li>
            <li>
              FM includes wall zones, supported pitched roofs and two adjoining flat sections. A continuous parapet
              of at least 3 ft on each flat section allows optional Zone 2 treatment in Zone 3. The drawing keeps
              Zone 3 visible.
            </li>
            <li>
              Lengths show in <b>feet and inches</b> or <b>decimal feet</b>. Compare whole-board takeoff rounds
              boundaries into lower priority zones before clipping. Choose exact or rounded for drawing and export.
            </li>
          </ul>

          <h3>Looking at it</h3>
          <ul>
            <li>
              <b>3D</b>: drag to turn the building, scroll to zoom, right-drag to pan. <b>Reset</b>, <b>Top</b> and{' '}
              <b>Front</b> jump to a standard view, and <b>Labels</b> turns the dimensions on and off. <b>2D</b> is
              the dimensioned plan.
            </li>
            <li>Point at a zone, or tap it, for its name, its area and a note on where it comes from.</li>
            <li>
              The <b>Zones</b> panel lists the key figures, such as the corner width <i>a</i> and the mean roof
              height, and every zone&apos;s width and area. <b>Copy table</b> copies the tables for pasting into a
              spreadsheet.
            </li>
            <li>On a phone, the tabs along the bottom switch between the Building, View and Zones panels.</li>
          </ul>

          <h3>PDF and files</h3>
          <ul>
            <li>
              <b>Export PDF</b> makes a letter-size report: the view as you&apos;ve framed it, the key figures and
              the zone tables, and a dimensioned plan sheet. From the 2D view it starts with the plan.
            </li>
            <li>
              The building is kept in this browser as you type. <b>Save</b> writes it to a .json file and{' '}
              <b>Open</b> reads one back. <b>Copy link</b> makes a link that opens this building for whoever you
              send it to. <b>New</b> starts over with the default building.
            </li>
          </ul>

          <p className="help-fine">
            For visualization only, not design. It shows zone geometry for the selected basis and does not
            calculate pressures or cover every configuration or exception. Zone layouts must be determined and
            verified by a licensed design professional against the governing code and the project documents.
          </p>
        </div>
        <div className="help-foot">
          <button value="ok" className="view-button view-button-primary">
            Got it
          </button>
        </div>
      </form>
    </dialog>
  );
}
