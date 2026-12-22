# Prompts to paste into Claude Code, one phase at a time

Setup: create an empty folder, put `CLAUDE.md` and `docs/RULES.md` in it, run `git init`, then start `claude` in that folder.
Start each phase in a **fresh session** (`/clear`) so old context doesn't use up your limit. Claude re-reads CLAUDE.md on its own.

---

## Phase 0 — Kickoff & plan
```
Read CLAUDE.md and docs/RULES.md fully. Don't write code yet.
1. Summarise the project back to me in 10 lines so I can check you understood it.
2. List anything in RULES.md that is ambiguous, contradictory, or that you think is legally wrong.
3. Propose the TypeScript data model for the road graph (nodes, edges, lanes, junctions with `control`, signs, speed zones), as type definitions only.
4. Propose a phase plan matching PROMPTS.md, with a rough size per phase.
Then wait for my feedback.
```

## Phase 1 — Project setup + drivable car
```
Phase 1. Set up Vite + TypeScript (strict) + three.js + Vitest, following the folder structure in CLAUDE.md.
Build: a flat test area with one straight road and one simple junction; the ego car using the kinematic bicycle model (automatic gearbox: D/R/P); keyboard controls (W/S throttle/brake, A/D steer, Space handbrake, ,/. indicators left/right with auto-cancel after a turn, H hazard lights); a cockpit camera with a speedometer in km/h; a rear-view mirror and two side mirrors (rendered from extra cameras); a fixed 60 Hz simulation step separate from rendering.
Tests: vehicle model (stopping distance at 50 km/h is plausible, max speed, reversing).
Post your plan first.
```

## Phase 2 — Looking around & observation tracking
```
Phase 2: observation module. Shoulder checks are graded, so they must be explicit.
- Q = shoulder check left, E = shoulder check right (smooth head turn, about 0.4 s), mouse-look optional.
- Mirror checks: hold 1/2/3 for left/interior/right mirror (zoom or highlight), OR detect when the camera yaw points at a mirror.
- The observation module records timestamped events: MIRROR_LEFT, MIRROR_INTERIOR, MIRROR_RIGHT, SHOULDER_LEFT, SHOULDER_RIGHT.
- A query API: `lookedAt(kind, withinSeconds)`.
- Add a debug overlay (F3) showing the latest look events.
Unit test the query API.
```

## Phase 3 — Road graph & German town generator
```
Phase 3: world. Implement the road graph from the agreed data model and a seeded procedural "German small town" generator:
- About a 1.5 × 1.5 km area: an Ortsdurchfahrt (main road, signed priority road, 50 km/h), a Tempo-30 residential zone with rechts-vor-links junctions, at least 2 traffic-light junctions (one with a Grünpfeil sign), a roundabout, a bent priority road (abknickende Vorfahrt), a one-way street, a Spielstraße, a zebra crossing, a bus stop, a tram line with a stop on the main road, parked cars along the residential streets, and an exit road out of town (Ortsausgang → Landstraße 100 km/h with bends).
- Signs as simple 3D models with correct German sign images (draw them as SVG or canvas yourself; no copyrighted image sets). Road markings: centre lines, solid/dashed lines, stop lines, turn arrows, bike lanes.
- Every junction gets an explicit `control` from RULES.md §2. The renderer only reads the graph.
- A map view (M key) showing the graph, coloured by junction control type, for debugging.
Tests: the generator is deterministic for a given seed; every junction has a valid control; every approach to a PRIORITY_SIGNED junction has a sign.
```

## Phase 4 — Rules engine
```
Phase 4: the rules engine (pure TS, no three.js). Re-read RULES.md §1–5 first.
- `whoHasPriority(junction, approachA, manoeuvreA, approachB, manoeuvreB)` for every control type, including bent priority, oncoming left turns (voreinander/hintereinander), roundabouts, EXIT_FROM_PROPERTY, and the Grünpfeil.
- Speed-limit resolution: the current limit for any position (zones, signs, innerorts/außerorts).
- A violation detector that consumes the ego state, the world snapshot and observation events, and emits violations with § references and German explanations: right of way, red light, stop sign without a full stop, Grünpfeil without a stop, speeding, missing/late indicator, missing shoulder check before turning or changing lanes, wrong lane position, wrong-way driving, a pedestrian not let across at a zebra crossing.
- A table-driven test file with AT LEAST 40 cases covering the tricky cases in RULES.md (vehicle from the right arriving later; 4-way deadlock; bent priority with three vehicles; turning left vs oncoming right-turner; right turn vs a cyclist going straight on a bike lane; Grünpfeil rolling stop; leaving a driveway).
Post the full list of test cases for my review BEFORE implementing.
```

## Phase 5 — Traffic & road users
```
Phase 5: AI agents that use rules/ to decide what to do.
- Cars follow lanes and routes, indicate, yield correctly, keep a 2-second gap, stop at lights and stop signs, and resolve rechts-vor-links deadlocks with a random tie-break.
- Cyclists on bike lanes and the road (the right-turn conflicts!), pedestrians at zebra crossings and traffic lights, a tram on its line stopping at the stop, a bus stopping at the bus stop with hazard lights on.
- A configurable "imperfect driver" chance (another car takes your right of way, someone pulls out of a driveway) so the player practises defensive driving.
- Simple traffic density settings: low/medium/high.
- Performance target: 60 fps with 40 agents on a mid-range laptop.
Unit test the agent decision function using rules/ fixtures.
```

## Phase 6 — Replay & feedback
```
Phase 6: replay and live feedback.
- A ring buffer of the last 120 s of full simulation state; deterministic replay of any time range, with a free camera and a top-down camera.
- Training mode: when a violation happens, pause softly, show the German explanation plus the § reference, and offer "Wiederholung ansehen" (watch replay) or "Weiterfahren" (keep driving).
- A session log saved to localStorage.
```

## Phase 7 — Exam mode
```
Phase 7: exam mode following RULES.md §6–7.
- A 45–55 minute route across town, Landstraße and (once Phase 8 exists) the Autobahn, randomised per seed.
- Examiner instructions in German as subtitles plus speechSynthesis (de-DE), given early enough.
- Automatic Fahraufgabe detection, and grading in the task × observation-category grid with the GOOD/MINOR/ERROR/SERIOUS severities.
- Two Grundfahraufgaben in a designated area (parallel parking backwards, perpendicular parking, turning around, emergency braking on command), each repeatable once.
- A simulated instructor intervention: if a collision is imminent, the dual brake fires → SERIOUS.
- The final report screen: pass/fail, the grid, every error with an explanation, the § reference and a replay button. Also printable.
Write integration tests that feed recorded drives into the grader and check the verdicts.
```

## Phase 8 — Autobahn & Landstraße
```
Phase 8: add a Landstraße network (bends, a village Ortsdurchfahrt, overtaking sections with dashed lines, a level crossing) and an Autobahn section (slip road with an acceleration lane, a lane ending with zipper merge, an exit, slow trucks to overtake, an occasional Rettungsgasse situation with an emergency vehicle). Add the corresponding rules and grading.
```

## Phase 9 — Scenario drills
```
Phase 9: a scenario trainer menu with short drills (1–3 minutes each), every one with a German intro, success criteria and an explanation afterwards:
Rechts vor links (5 variants), abknickende Vorfahrt (3), left turn with oncoming traffic incl. voreinander/hintereinander (3), right turn with cyclists/pedestrians (3), Grünpfeil, roundabout, zebra crossing, bus with hazard lights, tram stop, leaving a driveway, obstacle on your side, child between parked cars, Autobahn merge, zipper merge.
Track the best result per drill in localStorage and show weak areas based on exam reports.
```

## Phase 10 (optional) — Polish
```
Phase 10: options menu (manual gearbox with clutch, steering-wheel support via Gamepad API with calibration, graphics quality), night and rain modes (Dunkelheitsfahrt), sound (engine, indicator ticking), and a start screen. Then run a performance pass.
```

---

## Prompts to use anytime
- **Bug:** `Bug: <what I did> → <what happened> → <what should happen per RULES.md §x>. Write a failing test first, then fix it.`
- **Rule check:** `Review rules/ against RULES.md §<x>. List every mismatch. Don't change code yet.`
- **End of session:** `Update PROGRESS.md and commit.`
