# Wind zone rules and sources

The scope is preliminary roof geometry for ordinary rectangular enclosed buildings. No pressure, attachment or product design. Check the adopted edition, amendments and project conditions independently. A corroborated diagram is not a full standards review.

| Stable ID | Geometry and limits | Evidence | Status |
|---|---|---|---|
| ASCE22-H01 | Eave elevation above reference grade for the supported low pitches. Low eave for monoslope is a working assumption. | Ch 26 definitions. Elevate p17 illustrates the convention for 7-10 only | Provisional for monoslope |
| ASCE22-A01 | Part 1 through 60 ft, including narrow rectangles. Above 60 ft use Part 2 for flat roofs. | ICC slides 64–65, Elevate pp18–19 | Corroborated |
| ASCE22-R01 | Fig 30.3-2A. Edge 0.6h, corner 0.6h × 0.6h × 0.2h, field to 1.2h. Flat and gable/hip through 7°, monoslope through 3° only. | Elevate table 11, SPRI | Corroborated for flat roofs, provisional for pitched |
| ASCE22-R02 | Merge intersecting corners and clip to footprint. Interior only above 2.4h on both axes. | Elevate table 12 and C30-1 examples | Corroborated |
| ASCE22-R03 | §30.4.2 Fig 30.4-1, notation a. Flat roofs above 60 ft. a = max(0.10 LHD, 3 ft), legs 2a. No 0.4h cap. | Elevate table 11 for roof dimensions. NIST worked example p23 confirms the notation for wall Zone 5 | Provisional. Original roof notation and note numbering require the licensed figure. Note 7 addresses parapets only. |
| ASCE22-R04 | Alternative below 90 ft when h ≤ LHD | §30.4.2 exception | Pending, disabled |
| ASCE22-P01 | ≥3 ft perimeter parapet, pressure treatment | Fig 30.3-2A notes | Pending, disabled |
| ASCE22-P02 | Tall-roof parapet treatment | Fig 30.4-1 note 7 via NIST | Corroborated, disabled |
| ASCE22-W01 | Wall widths, applicability and wide-building exceptions | Figs 30.3-1 and 30.4-1 | Pending, no public wall calculations |
| ASCE22-S01 | Step transitions, corrected upper-wall intersection treatments and cross-hatching | Fig 30.3-3, errata E21, Elevate p21 | Provisional, experimental only |
| ASCE22-I01 | Offsets and angles require designer or AHJ review | Elevate p20 | Pending, disabled |
| ASCE22-G01 | Pitched and tall roof figure families including Note 6 | GAF, errata E19 | Pending beyond R01 |
| FM128-R01 | Low-slope through 60 ft or below 90 ft with h/W ≤ 1 | FM §3.2.2 Fig 3.2.2a | Directly verified |
| FM128-R02 | Tall 2a corner legs, a ≥ 3 ft | FM Table 3.2.2f note 1 | Directly verified |
| FM128-S01 | Two adjoining sections, 10 ft split | FM Figs 3.2.2b/c | Directly verified for depicted cases, extensions provisional |
| FM128-P01 | 3 ft minimum around perimeter for equivalent Zone 2 treatment | FM Tables 3.2.2a/f note 2 | Directly verified |
| FM128-W01 | Wall geometry | FM Figs 3.2.2e/f | Existing implementation |
| FM128-G01 | Pitched and monoslope figures | FM §§3.2.2, 3.4.1, 3.4.6 | Existing implementation |

## References

- Elevate Attachment Guide, supplied Dec 17 2026 excerpt pp17–21. [Manufacturer guide](https://www.holcimelevate.com/content/dam/elevateamericas/migrated-document/us/en/16/166874.pdf)
- [ICC training](https://www.iccsafe.org/wp-content/uploads/DemystifyingLoads_24IBC_ASCE7-22_EC-85122-Part2.pdf) and [SPRI](https://www.spri.org/wp-content/uploads/2025/10/Intro-to-ASCE-7-Powerpoint-PDF.pdf)
- [NIST/FEMA worked example](https://tsapps.nist.gov/publication/get_pdf.cfm?pub_id=935883#page=23)
- [ASCE corrections](https://ascelibrary.com/doi/pdf/10.1061/9780784415788.err) and [supplements](https://www.asce.org/communities/institutes-and-technical-groups/structural-engineering-institute/asce-7-and-sei-standards/)
- [GAF](https://www.gaf.com/en-us/blog/building-science/prevailing-winds-and-prevailing-codes-a-summary-of-roof-related-asce-7-22-changes-835016aa-149c-4b06-9914-7e30e2aa575d)
- [FM 1-28 April 2026](reference/FMDS0128.pdf)

## Regression policy

Historical fixtures under apps/web/test/golden capture d7c7f87, app 2026-12-17.1. Each JSON includes the saved input, link, regime, ordered piece geometry, walls, table figures, plan chains and PDF page count. SVGs illustrate the plan geometry. Never overwrite these files. Record intentional changes explicitly in tests. See fm-baseline.test.ts for FM checks and transition.test.ts for rule-specific cases.
