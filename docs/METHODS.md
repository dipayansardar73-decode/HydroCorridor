# Engineering methods register — HC-1.0.0
All calculations use SI and g=9.81 m/s². Synthetic golden fixtures were supplied by the user and are not field measurements. Independent recomputation precedes UI integration.

| ID | Implemented method | Provenance / verification |
|---|---|---|
| HYD-01 | Q=0.278 C i A (m³/s, mm/h, km²) | Master prompt §6.1; rounded factor intentionally retained. Exact conversion is 1/3.6. Fixtures exercise rounded convention. |
| HYD-02 | C=Σ(Cj Aj)/ΣAj | Area balance; master prompt §6.1. Coefficients explicitly assumed unless user supplies evidence. |
| HYD-03 | rainfall rate = accumulation × scale × 60/interval_minutes | Dimensional conversion; NASA IMERG data page, “Popular IMERG Data Downloads” units and scale warnings. No default IMERG scale assumed. |
| CH-01 | rectangle A=by, P=b+2y, T=b; trapezoid A=y(b+zy), P=b+2y√(1+z²), T=b+2zy | Exact Euclidean geometry, master prompt §6.2. |
| CH-02 | R=A/P; Q=A R^(2/3)√Sf/n; V=Q/A; Fr=V/√(gA/T) | Steady uniform free-surface Manning screening only, master prompt §6.2; source manual verification recorded in SOURCES.json. |
| CH-03 | bracketed bisection (90 iterations), y∈[0,allowable depth] | Monotone rectangle/trapezoid positive width; null if demand exceeds upper reference, zero demand returns zero. Residual checked against fixtures. |
| CH-04 | rectangle critical depth yc=(Q²/(g b²))^(1/3) | Fr²=Q² T/(gA³)=1 analytical solution. No trapezoid critical-depth claim. |
| SED-01 | τ=ρw g R Sf; θ=τ/[(ρs−ρw) g d50]; τc=θc(ρs−ρw)g d50 | Uniform-flow force balance and USACE HEC-RAS 6.1 “Critical Thresholds for Transport and Erosion”, Noncohesive Sediments eq. (1). Only an explicit user/scenario threshold is used. |
| GIS-01 | Priority-flood spill elevation with optional preserved depressions; equal-elevation routing to earlier flood rank | Original transparent implementation; priority-flood literature reference to be registered. Not equivalent to GRASS Aᵀ algorithm. No stream burning. Saves correction mask/difference. |
| GIS-02 | D8 steepest distance-corrected strictly downhill gradient; flat routing follows earlier flood rank; inclusive accumulation via topological order | Tested on supplied 3×3, sinks/flats/NoData/diagonals; no GRASS numerical agreement claim without a run. |
| GIS-03 | stream segment/alignment intersection, deduplication within 1.5 cell diagonals, nearest stream-cell outlet | Original research screening heuristic. Retains constituent IDs, source coordinates, snap distances. Not actual culvert inventory. |
| GIS-04 | cell count×projected pixel area; polygonisation; overlapping basin flags; route.project distance | Metric projected grid only. Boundary/NoData adjacency flags incomplete upstream coverage. |

Open-channel depth is user specified and does not predict culvert headwater, inlet/outlet control, overtopping, backwater or scour. All cases require full hydraulic assessment. Blockage is an effective-width obstruction scenario with geometry recomputed, not a validated blockage capacity model. Circular profiles and full-barrel flow are not released. Advanced HDS-5 is NOT VALIDATED / UNAVAILABLE.

Slope: second-order central gradient (one-sided grid edges) on original terrain, degrees from atan(hypot(dz/dx,dz/dy)); nearest valid interpolation only for gradient support near missing cells, with NoData-adjacency flags. Hillshade: Lambertian illumination, azimuth 315°, altitude 45°, qualitative 0–1.

## Official manual consultation completed
FHWA HEC-22 fourth edition (2024), retrieved PDF: §4.2.2 eq. 4.1 (uses hectares and SI divisor 360; converted here to km² and rounded factor 0.278), §4.2.2.1 eq. 4.2 (weighted C), §6.1.4 eq. 6.5 (Manning, SI multiplier 1), §6.2.2 eqs. 6.7–6.9 (trapezoid A/P/T). §6.1.2 eq. 6.4 covers rectangular Froude; general hydraulic-depth expression here follows the supplied master prompt and dimensional derivation. No tabulated roughness or runoff limits were adopted as Indian criteria. RichDEM C++ Reference “PriorityFlood_Original” description was consulted for the filling logic; our flat tie/routing implementation is separately tested.
