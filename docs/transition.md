# Wind zone transition

New buildings use ASCE 7-22 once the selector ships. Existing work opens in FM 1-28. A basis change is always explicit. Coverage and source status are tracked in the [rule register](source-register.md). Only the documented rectangular roof subset is available in preliminary ASCE mode. Wall, stepped and additional shape support require independent source checks before activation.

1. Preserve production fixtures before changing behavior.
2. Separate nominal dimensions from clipped extents and classify the resulting partition.
3. Keep exact and board-rounded partitions together. Round each absolute boundary away from its origin, then clip. No roof location may lose zone priority. Apply qualifying FM treatment separately.
4. Version rule changes independently from app builds. Keep the positional FM adapter.
5. Select ASCE or FM explicitly on versioned projects, drawings and reports. Preserve prior work and never substitute a method for unsupported input.

Run npm test, npm run typecheck and the browser smoke suite before publishing the generated site. Check changes to historical outputs and update the rules changelog.

## Engine 2.0.0

- Version 1 files, old links, autosaves and history use FM 1-28. New rectangular CAD imports and new buildings use ASCE 7-22. Reject future file versions and invalid basis or layout values. Version 2 stores the method, board size, drawing selection, parapet decisions and originating engine version. Opening older inputs recomputes them with current rules.
- The earliest tracked low-slope implementation (5fef677) already used FM geometry. Reuse the rectangular partition only after separate applicability checks. ASCE uses the eave for the supported pitches, provisionally the low eave for monoslope. Through 60 ft the height figure includes narrow roofs. Above 60 ft use the flat-roof a layout. The alternative below 90 ft is disabled. FM retains the h/W exception below 90 ft.
- Each layout owns its pieces. Dimensions separate the nominal value, board target and applied extent along each axis. Fields that vanish after clipping have no callout. Opposing corners meet on one axis when part of the perimeter remains in Zone 2. A continuous corner perimeter leaves Zone 2 inside a closed Zone 3 ring.
- Compare priority at each point in the overlay. Zone 3 may absorb Zone 2 and Zone 2 may absorb Zone 1. Individual areas cannot all increase. The cumulative area at or above each priority must never decrease. Areas use the roof surface and dimensions use plan distances.
- Geometric corners remain Zone 3 for every parapet. The optional FM row combines 2 and 3 for treatment only. Do not add it to roof totals. The original FM captures remain immutable. Reviewed deltas in fm-corrections.json cover the changed corner allocation, clipped dimensions, vanished fields and report pagination.
- Separate ASCE wall calculations, parapet substitutions, overhangs, additional pitches, irregular shapes and stepped roofs remain unavailable. The isolated research cases in asceReview.ts exercise Elevate pp20–21 dimensions and approval boundaries. They cannot generate an order or be selected in the UI. Before enabling them, check the complete figures, corrections and special cases and add independent fixtures, including step cross-hatching.
