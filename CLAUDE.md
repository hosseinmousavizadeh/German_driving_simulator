# FahrSim DE — German practical driving test trainer

## What this is
A browser-based 3D driving simulator that prepares a learner for the **German practical driving test (praktische Fahrerlaubnisprüfung, Klasse B)**. The point is **German traffic rules, observation habits and exam-style grading**, not realistic car feel or pretty graphics. A rule bug is worse than an ugly building.

The complete rules spec is in `docs/RULES.md`. Read the relevant section before working on any rule, AI or grading code. If the spec is unclear or seems wrong, ask me. Don't guess.

## Tech stack (do not change without asking)
- TypeScript (strict), Vite, three.js
- Vehicle model: a custom kinematic bicycle model with simple longitudinal dynamics (engine force, braking, rolling resistance). No physics engine unless I approve one.
- Vitest for unit tests
- No backend. Everything runs locally in the browser. Progress is saved in localStorage, wrapped in try/catch.
- Input: keyboard first; Gamepad API for controllers and steering wheels later.

## Architecture: keep these layers separate
```
src/
  core/        game loop, time, events bus, settings
  vehicle/     ego car model, controls, indicators, gears (automatic first)
  world/       road graph, junctions, lanes, signs, markings, town generator
  render/      three.js scene, cockpit camera, mirrors, HUD (render only, no rules)
  rules/       pure TS rules engine: right-of-way, speed limits, violations (NO three.js imports)
  agents/      AI cars, cyclists, pedestrians, trams, buses (use rules/ to decide)
  observation/ head/mirror look tracking (what the driver has looked at, and when)
  exam/        examiner instructions, route, Fahraufgaben detection, grading, report
  scenarios/   scripted drill situations
  ui/          menus, report screen, replay viewer
```
- **The road graph is the single source of truth.** Every junction has an explicit `control` type (see RULES.md §2). The renderer draws from the graph. Rules and AI read from the graph. Nothing infers right-of-way from geometry or visuals.
- `rules/` and `exam/` must be pure and deterministic: given a world snapshot plus an event log, they produce the same verdicts every time. That's what makes them testable and replayable.
- Record every frame's state into a ring buffer so any violation can be replayed.

## Working rules for Claude
- Work on **one phase at a time** (see PROMPTS.md). Don't start the next phase on your own.
- Before writing code for a phase: post a short plan (files, data types, test cases) and wait for my OK.
- Every rule in `rules/` gets unit tests, including the tricky cases listed in RULES.md. Run `npm test` and `npm run build` before saying a step is done.
- Keep files under ~300 lines. Prefer small pure functions.
- After each phase: update `PROGRESS.md` (what works, what's missing, known bugs) and commit with a clear message.
- In-game text and examiner voice lines are in **German**; code, comments and docs are in English.
- I test in the browser myself. When you finish a step, tell me exactly what to try (keys, what should happen).
- Don't add features I didn't ask for. Write ideas in `PROGRESS.md` under "Ideas" instead.
