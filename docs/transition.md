# Wind zone transition

New buildings use ASCE 7-22 once the selector ships. Existing work opens in FM 1-28. A basis change is always explicit. Coverage and source status are tracked in the [rule register](source-register.md). Only the documented rectangular roof subset is available in preliminary ASCE mode. Wall, stepped and additional shape support require independent source checks before activation.

1. Preserve production fixtures before changing behavior.
2. Separate nominal dimensions from clipped extents and classify the resulting partition.
3. Keep exact and board-rounded partitions together. Round each absolute boundary away from its origin, then clip. No roof location may lose zone priority. Apply qualifying FM treatment separately.
4. Version rule changes independently from app builds. Keep the positional FM adapter.
5. Select ASCE or FM explicitly on versioned projects, drawings and reports. Preserve prior work and never substitute a method for unsupported input.

Run npm test, npm run typecheck and the browser smoke suite before publishing the generated site. Check changes to historical outputs and update the rules changelog.
