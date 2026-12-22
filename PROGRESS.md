# PROGRESS

## State: playable end to end

Built in one pass from `CLAUDE.md` + `docs/RULES.md`. The phases of `PROMPTS.md` were folded
into a single delivery because the whole simulator plus Docker packaging was requested at once.

### What works

**Core & vehicle**
* Fixed 60 Hz simulation step, decoupled rendering, soft pause, 120 s state ring buffer (20 Hz).
* Kinematic bicycle model with longitudinal dynamics, automatic gearbox (P/R/N/D with creep),
  speed-dependent steering limit, wet-road grip, indicator with auto-cancel, hazard lights.
* Keyboard + Gamepad input with smoothed steering.

**World**
* Deterministic Berlin-Neukölln district (seeded): named street grid, Hauptstraße with tram and
  bike lanes, Tempo-30 Kiez, roundabout, two signalled junctions (one with Grünpfeil), one
  junction with the lights switched off, abknickende Vorfahrt, Einbahnstraße, verkehrsberuhigter
  Bereich, car-park exit, zebra crossings, bus and tram stops, Baustelle, Landstraße with bends
  and a level crossing, short Autobahn with acceleration lane and exit.
* Lane/link graph generated from road cross-sections, including roundabout arc connectors.
* Every StVO sign drawn on canvas and derived from the graph (`signs-generator.ts`), so signs can
  never contradict the rules.
* Traffic-light programs (Rot → Rot-Gelb → Grün → Gelb) with per-approach phases.

**Rules (pure, tested)**
* `whoHasPriority` for every control type incl. § 10, § 38, roundabout, bent priority, Grünpfeil
  sign vs. green-arrow signal, voreinander/hintereinander.
* Speed-limit resolution per zone/sign plus the grading thresholds from RULES.md §1.
* Violation detector with 40+ codes, German messages and § references: red light, amber, stop
  sign, Grünpfeil rolling stop, right of way, zebra, bus with hazard lights, cyclist distance,
  wrong way, keep-right, overtaking on the right, missing/late indicator, missing mirror or
  shoulder check, wrong position, junction blocked, tram tracks, level crossing, emergency
  vehicle, collision, instructor intervention, harsh braking.

**Agents**
* Lane-following cars, trucks, cyclists, trams, buses and ambulances that use the rules engine to
  yield, stop at lights and stop signs, dwell at stops (bus with hazard lights), resolve
  rechts-vor-links deadlocks with a tie-break, and include a configurable share of
  "imperfect drivers" who take your right of way.
* Pedestrians at zebra crossings, signalled crossings and tram stops; children running out.

**Exam & training**
* Route guidance with German examiner phrases, spoken via `speechSynthesis` (de-DE).
* Automatic Fahraufgaben detection, two Grundfahraufgaben with one repeat each, pull-over finish.
* e-Prüfprotokoll-style report: verdict, reasons, task × category grid, per-error explanation with
  § and replay button, printable.
* Training mode: soft pause with explanation + replay. 24 drills with briefing and verdict,
  results stored in `localStorage`.

**Rendering & UI**
* Cockpit view with dashboard, A-pillars and a steering wheel that turns; chase and top-down
  cameras; three mirrors as real render passes (flipped, low-res, every other frame).
* Procedural asphalt/pavement/cobble/grass/facade textures, Berlin Altbau building rows, trees,
  instanced parked cars, traffic lights, level-crossing barriers, bus shelters.
* HUD: speedometer, gear, indicators, current limit sign, zone, right-of-way badges, warnings,
  violation toasts, observation lamps, minimap; map overlay coloured by junction control; help
  overlay; German menu with settings and drill list.

**Tests**: 195 passing (`npm test`). `npm run build` clean (tsc strict + vite).

**Docker**: multi-stage build (node:22-alpine → nginx:1.27-alpine, both multi-arch, so Linux and
Apple Silicon work), compose service on :8080, dev profile with hot reload on :5173, optional
`--target test` stage.

### Bugs found and fixed while driving the thing

Found by scripting a reckless and a careful driver through every drill (now a permanent test,
`tests/drive-through.test.ts`):

1. **`whoHasPriority` gave priority away on a missing flag.** `a.emergency !== b.emergency` was
   true when one side left the optional field `undefined` and the other set it to `false`, so the
   engine answered "B goes first" at ordinary junctions. The ego frame never sets `emergency`,
   so the player was reported for ignoring right of way whenever any AI car was near a junction.
   Optional flags are now normalised with `=== true`, and a regression test covers mixed
   `undefined`/`false` input (this also affected `inRoundabout`).
2. **The player was blamed for cars still clearing the junction.** The AI's "anybody inside the
   junction goes first" shortcut was also used for grading. Now grading only counts a vehicle
   inside the junction when it actually had priority; the cautious behaviour stays for the AI,
   and the HUD says „Kreuzung noch belegt" instead of „Vorfahrt gewähren".
3. **Pulling away was graded in the middle of the road.** § 10 observation duties fired whenever
   the car started rolling, e.g. after a red light. It now needs a real standstill *at the kerb*,
   and the car starts parked at the kerb so "Anfahren" is a genuine task.
4. **Drills could pass instantly** because the odometer was never reset when the car was placed.
5. **Random traffic and pedestrians polluted the drills**, so a scripted situation could be
   decided by a car that happened to drive by. Spawning is switched off during drills.
6. **A child running out between parked cars was reported as a zebra-crossing offence.**
   Child hazards now use their own crossing kind, tram-stop passengers get the § 20 wording, and
   zebra crossings keep § 26.
7. **Traffic could spawn on top of the player** (populate only checked other agents).
8. **The level crossing was invisible around the bend** because the distance was measured in a
   straight line; it is now measured along the lane graph, and the drill forces the barrier down.
9. **Crossings and buses stopped being reported right after passing them**, so "has dealt with
   it" checks could never fire.

### Code review fixes (2026-12-22)

Regression tests for all of these are in `tests/review-fixes.test.ts` (16 of its 20 tests fail on the old code).

1. **Lane position was inverted.** The sim negated the lateral offset, so a correct left turn at the centre line
   or a right turn at the kerb was graded `WRONG_LANE_POSITION`. `EgoFrame.lateralOffset` is now positive = left, as documented.
2. **One zebra/bus produced many reports.** Zebra reports were keyed by the car position rounded to 1 m (≈7 reports per
   crossing). The bus key was `x / 5`, so on a north–south street only the first bus was ever reported. Both now key by crossing or bus id.
3. **Overtaking on the right, forbidden overtaking and the Rettungsgasse were reported every frame** (hundreds per manoeuvre). They now report once per episode.
4. **Junction passes were split by a 120 s time bucket.** An approach spanning the boundary lost its stop, indicator and
   crossing history, so a red light or stop sign could go unreported or a correct stop could be reported as rolling.
5. **Amber light:** "could stop" was 1.2 s of travel at the crossing speed. It is now reaction time plus braking at 4 m/s², using the speed when the light changed.
6. **Indicator timing** now follows RULES.md §4 (late only if under 3 s *and* under 30 m). It used to be under 1.6 s.
7. **Roundabout entry** no longer demands an indicator or shoulder check. Indicating left on entry is flagged.
8. **Rechts-vor-links deadlock:** after 5 s standing at the line with nobody moving, the player may go without a violation (RULES.md §3).
9. A priority vehicle that is braking only counts as "braking because of us" when it is within 6 s of the conflict.
10. **`detector.reset()` / `sim.reset()` kept old timestamps.** After a restart with the clock at 0, collisions, interventions
    and pull-away detection were suppressed for as long as the previous session had lasted.
11. **Emergency vehicle:** making way did not end the episode, so pulling back into the lane later was an instant SERIOUS.
12. **Pedestrian collisions** used a 1.5 m circle around the car centre, and the bumper is 2.2 m from it. A box test is now used.
13. **Junction blocked** checked the straight-on exit, including oncoming cars waiting at their own stop line. It now checks the actual exit lane, same direction only.
14. **Rechtsfahrgebot** was enforced innerorts. § 7 Abs. 3 allows free lane choice there, so it now only applies außerorts and on the Autobahn.
15. **Cyclist distance** counted oncoming cyclists. Only same-direction cyclists count now.
16. **Crossing lookup** preferred a crossing already behind the car, which hid the next one for 14 m.
17. **Exam:** the emergency stop could be commanded while waiting at a red light, which failed immediately, twice, and so failed the exam.
    It now waits for 20–50 km/h. Parallel parking waits until the bay is ahead. After 4 min without reaching it, the task is swapped.
    "Rechts ran" no longer ends the exam at a red light: the car has to be at the kerb and away from a junction.

### Free external assets and engine sound (2026-12-22)

All optional: `src/render/assets.ts` loads them in parallel before the app starts, and anything
that fails falls back to the procedural look. Rules, AI and grading never see them. Files and
licences are listed in `public/media/CREDITS.md` (about 4 MB in total).

* **Poly Haven (CC0)**: asphalt and pavement photo textures with normal maps, a plaster photo
  blended under the procedural facade windows, and grass. Asphalt is darkened slightly so road
  markings keep their contrast.
* **Quaternius (CC0)**: three car models for AI cars, the ego car (chase view) and parked cars
  (instanced per part), scaled to the simulation's 4.4 × 1.82 m footprint and repainted in the
  agent colour. Indicator and brake lamps are still our own meshes so they stay clearly visible.
  Three animated people for pedestrians (walk while crossing, idle while waiting; children are
  scaled down as before). Trucks, buses, trams, bikes and the ambulance stay procedural.
  The quaternius.com Google Drive links were over quota, so the GLBs come from the Quaternius
  uploads on Poly Pizza.
* **Wikimedia Commons (public domain)**: official StVO SVG drawings for 27 sign kinds. Signs with a
  number or place name (Zeichen 274, 278, 310, 311) and Zeichen 1002 / 448 / 1026-36 stay procedural.
* **engine-sound-generator (MIT)**: the AudioWorklet is vendored unchanged; `src/audio/engine-sound.ts`
  drives it. RPM comes from `src/vehicle/engine-rpm.ts` (pure, tested), which simulates the
  shift points of an automatic gearbox, since the car model has none. Audio starts on the first
  key press (browser autoplay rule). **K** toggles it; the choice is saved in the settings
  (`engineSound`). `M` was already the map key, so the mute key is K instead of M as planned.
  Indicator tick sound was not added (not confirmed).
* Assets live in `public/media/`, not `public/assets/`, because Vite's hashed bundles use
  `dist/assets/` and nginx caches that folder as immutable for 30 days. The Dockerfile now copies
  `public/`, and nginx serves `/media/` with `no-cache`.
* Tests: `tests/assets.test.ts` (14) covers the rpm model, the manifest (every listed file exists),
  loading with every file failing, loading with only some files, sign rasterising, and the real
  GLB models (size, orientation, paint, lamps, instanced parked cars, person height and
  idle/walk switching).
* Not verified in a browser here: the facing direction of the people models (assumed +Z like the
  cars, which is tested), engine sound loudness, and how the photo textures look at street level.

### Interior, softer keyboard input, two render bugs (2026-12-22)

* **Cockpit** rebuilt (`render/cockpit.ts`, `render/cockpit-gauges.ts`) at realistic distances from
  the eye (wheel ~0.45 m, instruments ~0.7 m, dash top ~10° below the horizon): sloped dash,
  instrument binnacle with a live speedometer, rev counter, gear, blinking indicator arrows and
  handbrake lamp, centre stack with radio screen and vents, console with gear lever, steering
  wheel on a tilted column (now turns about its own axis), stalks, door panels with armrests,
  light headliner, sun visors, mirror housings, bonnet in body colour. Checked with headless
  Chromium screenshots, day and night.
* **Keyboard gas** ramps up while W is held (25 % at once, full after about 2 s) instead of
  jumping to 100 %. **Keyboard steering** turns more slowly (1.8 instead of 4.5 lock per second)
  and uses less lock at speed (about 40 % at 50 km/h, 12 % at 110 km/h). Brake, handbrake and
  gamepad are unchanged; the menu's steering sensitivity still scales the steering rate.
* **Bug: grass drawn over the road** in chase view. The 9 km ground plane was two triangles, and
  depth interpolation across them lost precision; it is now subdivided 90 × 90.
* **Bug: roofs (and possibly turn-arrow heads) invisible from above.** `MeshBuilder.polygonFlat`
  wound faces downwards; it now always faces up. Regression test added.

### Open questions from the review (need your decision)

* `pathsConflict` (rules/priority.ts) treats a right-turner and a from-right left-turner as conflicting, and a left-turner and a
  from-right right-turner too. Geometrically these paths do not cross. At bent priority this tells a car following the priority road
  to yield to another car also following it. Should these be "no conflict"?
* Autobahn > 130 km/h: RULES.md says "not ideal driving style", the code only notes it above 170 km/h.
* `violations.ts`, `simulation.ts` and `exam.ts` are now longer than ~300 lines. Should they be split?

### Known gaps / bugs

* No police officer agent (§ 36 precedence exists in the engine, nothing issues hand signals).
* Rettungsgasse: rule and violation exist, but no jam + ambulance situation is choreographed.
* No indicator tick sound. The engine sound exists (see above).
* No manual gearbox / clutch / stalling, so `ENGINE_STALL` is never emitted.
* `Z274` posted limits only appear on the ramps; the city relies on zone defaults.
* Mirrors update at 30 Hz, which is visible when flicking the view quickly.
* Docker was not executed here (no container runtime on this machine); the Dockerfile's build
  steps were verified by reproducing them from a clean copy of exactly the files it copies with
  `npm ci && npm run build && npm test`.
* Two drills (`bus_hazard`, `obstacle`) cannot be passed by the scripted test driver because they
  require steering around a stopped vehicle; they are passable by a human and are therefore
  asserted only for the reckless case.
* The 3D view was verified headlessly (geometry, textures, props, vehicle visuals) but not
  visually in a browser in this environment — worth one look on first run.

### Deviations from CLAUDE.md worth your decision

* **File length.** The guideline is ~300 lines. `src/scenarios/` was split to comply, but five
  files are still longer because the content is one cohesive unit:
  `agents/traffic.ts` (556), `sim/simulation.ts` (517), `rules/violations.ts` (466),
  `world/berlin-def.ts` (428, mostly map data), `main.ts` (400), `ui/styles.css` (1116, CSS).
  Say the word and I will split them (traffic → spawning/queries, simulation → frame assembly,
  violations → junction rules).
* **Phases.** You asked for the whole simulator at once, so Phases 1–9 of `PROMPTS.md` were built
  in one delivery instead of one phase per session with a plan review in between.
* **Docker** was added (not in the original stack list) because you asked for it; it only packages
  the static build and the dev server, so the "no backend" rule still holds.

### Ideas (not requested, do not build without asking)

* Night/rain particle effects and wipers; indicator tick sound.
* Quaternius models for trucks, buses and bikes (not available as CC0 GLB without the Drive links).
* Strip the unused animations (death, punch, ...) from the people GLBs to save about 1 MB.
* Mouse look for free observation instead of fixed look keys.
* More of Berlin: Fahrradstraße, S-Bahn bridge, tram priority signals, Umweltzone sign.
* Exam route that deliberately covers every Fahraufgabe instead of a weighted random walk.
* Coaching screen that picks drills from the weakest exam categories.
