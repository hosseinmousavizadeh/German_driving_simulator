# FahrSim DE — Fahrsimulator für die praktische Prüfung (Klasse B)

A browser-based 3D driving simulator that trains the **German practical driving test**
(*praktische Fahrerlaubnisprüfung, Klasse B*) in a Berlin district. The point is German
traffic rules, observation habits and exam-style grading — not pretty graphics.

Everything in-game is **German** (signs, examiner instructions, error messages, protocol);
the code and docs are English. The complete rule specification lives in [`docs/RULES.md`](docs/RULES.md).

---

## Quick start

### Docker (Linux and macOS, Intel and Apple Silicon)

```bash
docker compose up --build        # → http://localhost:8080
```

Or without compose:

```bash
docker build -t fahrsim-de .
docker run --rm -p 8080:8080 fahrsim-de
```

Development with hot reload inside Docker:

```bash
docker compose --profile dev up dev    # → http://localhost:5173
```

Run the unit tests inside the image:

```bash
docker build --target test -t fahrsim-de-test .
```

### Without Docker

```bash
npm install
npm run dev        # → http://localhost:5173
npm test           # 160 unit, integration and drive-through tests
npm run build      # type check + production bundle in dist/
```

Requirements: a WebGL2 browser (Chrome, Edge, Firefox, Safari 16+) and Node 20+ for building.
There is no backend — progress is stored in `localStorage`.

---

## Controls

| Keys | Action |
|---|---|
| `W` / `↑` | Gas (baut sich beim Halten langsam auf) |
| `S` / `↓` | Bremse |
| `A` `D` / `←` `→` | Lenken |
| `Leertaste` | Handbremse |
| `,` / `.` | Blinker links / rechts (mit Auto-Rückstellung) |
| `H` | Warnblinker |
| `G` | Fahrstufe D wählen, aus D heraus `G` = Rückwärtsgang (nur im Stand), `N` Neutral, `X` Parken |
| `Q` / `E` | **Schulterblick** links / rechts (wird bewertet!) |
| `1` / `2` / `3` | Blick in den linken / Innen- / rechten Spiegel |
| `C` | Kamera: Cockpit → Verfolger → Vogelperspektive |
| `M` | Karte (Kreuzungen nach Vorfahrtart gefärbt) |
| `K` | Motorgeräusch an / aus (startet nach dem ersten Tastendruck) |
| `T` | Wiederholung der letzten Situation |
| `P` | Pause · `F1` Hilfe · `F3` Debug · `Rücktaste` Neustart · `Esc` Menü |

The car starts **parked at the kerb**, like at the beginning of a real test: mirror check,
indicate left, shoulder check, select `D` with `G`, then pull away. Gamepads and steering wheels
are picked up automatically (axis 0 = steering, triggers = throttle/brake).

The three mirrors are real render passes, so a shoulder check (`Q`/`E`) genuinely shows you
what the mirrors cannot. The exam only accepts a shoulder check if it happened **shortly before**
the manoeuvre (doppelte Rückschaupflicht).

---

## Modes

### Freies Fahren
Explore the district without pressure. In training mode every mistake pauses the drive and
explains the rule with its StVO reference, with a replay of the situation.

### Prüfungsfahrt
A guided test drive: the examiner gives German instructions by subtitle and voice
(`speechSynthesis`, de-DE) early enough (~130 m), detects the *Fahraufgaben* automatically,
draws two *Grundfahraufgaben* (rückwärts einparken, Gefahrenbremsung, Umkehren — each may be
repeated once) and ends with „Fahren Sie bitte rechts ran und halten Sie an.“

The report is modelled on the electronic test protocol (e-Prüfprotokoll): a
**Fahraufgaben × Beobachtungskategorien** grid, every error with its German explanation and
`§` reference, a replay button per error, and a printable layout.

Verdict rules (configurable): any **schwerer Fehler** fails immediately, as does a third
**Fehler** in the same observation category, as does a failed Grundfahraufgabe.

### Übungen (24 drills)
Short situations with briefing, live hint and verdict: rechts vor links (incl. the four-way
deadlock), abknickende Vorfahrt, Linksabbiegen mit Gegenverkehr, voreinander abbiegen,
Rechtsabbiegen mit Radfahrer/Fußgängern, Grünpfeil, Kreisverkehr, Zebrastreifen, Bus mit
Warnblinklicht, Straßenbahnhaltestelle ohne Insel, Parkplatzausfahrt (§ 10), Hindernis auf
der eigenen Spur (§ 6), Kind zwischen parkenden Autos, Bahnübergang, Autobahnauffahrt.
Results are kept per drill in `localStorage`.

---

## The world: Berlin-Neukölln (deterministic, seeded)

* **Karl-Marx-Straße** — Hauptstraße, Vorfahrtstraße (Z 306), tram in the middle, Radwege,
  tram stop without island (passengers cross the road)
* **Tempo-30-Kiez** — rechts vor links, parked cars with gaps, zebra crossing, Baustelle
* **Hermannplatz** — Lichtzeichenanlage with Rot-Gelb-Grün and a **Grünpfeil** (Z 720)
* **Elsenplatz** — Kreisverkehr (Z 215 + Z 205)
* **Sonnenallee** — abknickende Vorfahrt (Z 306 + Z 1002), bus stop, and a junction whose
  lights are switched off, so the signs apply
* **Mainzer Weg** — verkehrsberuhigter Bereich (Z 325.1, Schrittgeschwindigkeit)
* **Pflügerstraße** — Einbahnstraße (Z 220 / Z 267)
* **Parkplatz Hertzbergstraße** — lowered-kerb exit, § 10
* **B 96a** — Ortsausgang (Z 311) → Landstraße 100 km/h with bends and a **Bahnübergang**
  (Andreaskreuz, barriers, red flashing lights)
* **A 100** — Auffahrt with an acceleration lane that ends (Reißverschluss), trucks, Abfahrt
  back into town

All signs are drawn programmatically on canvas (no copyrighted sign sets), and every junction
carries an explicit `control` type in the road graph — nothing is inferred from the geometry.

---

## Architecture

```
src/
  core/         fixed-step loop, event bus, ring buffer, settings, maths
  vehicle/      kinematic bicycle model, automatic gearbox, input (keyboard + gamepad)
  world/        road graph, lanes/links, Berlin map, cross-sections, signs, signals
  rules/        PURE rules engine: right of way, speed limits, violation detector
  agents/       AI cars, cyclists, trams, buses, pedestrians (they use rules/ to decide)
  observation/  mirror and shoulder-check tracking with timestamps
  sim/          simulation: ego frame assembly, collisions, instructor intervention
  render/       three.js scene, cockpit, mirrors, procedural textures and signs, optional
                external assets (photo textures, models, sign SVGs) with procedural fallback
  audio/        engine sound (Web Audio worklet), driven by vehicle/engine-rpm.ts
  exam/         route guidance, examiner phrases, Fahraufgaben, grading grid
  scenarios/    the drills
  ui/           HUD, menu, report, replay, map
```

Key invariants:

* **The road graph is the single source of truth.** Junctions carry `control`
  (`TRAFFIC_LIGHT`, `TRAFFIC_LIGHT_OFF`, `PRIORITY_SIGNED`, `RIGHT_BEFORE_LEFT`,
  `ROUNDABOUT`, `EXIT_FROM_PROPERTY`), signs are generated from it, and both the AI and the
  grading read the same data.
* `rules/` and `exam/` are pure and deterministic — same frames in, same verdicts out.
* The last 120 s of simulation state are recorded at 20 Hz, so any violation can be replayed.
* The simulation runs at a fixed 60 Hz; rendering is decoupled.

## Tests

```
npm test
```

* 55 table-driven right-of-way cases (rechts vor links incl. late arrivals and the four-way
  deadlock, Vorfahrtstraße, Stop, abknickende Vorfahrt, Ampel, Grünpfeil sign vs. green-arrow
  signal, Kreisverkehr, § 10, Einsatzfahrzeug, voreinander/hintereinander) plus a symmetry check
* 29 violation-detector and speed-grading cases
* vehicle model (acceleration, 50 km/h braking distance, reverse, indicator auto-cancel)
* world generation (determinism, every junction has a valid control, every signed approach has a sign)
* simulation integration (60 s of dense traffic, no NaN, AI moves and yields)
* DOM tests for HUD, menu, report, drills and the exam session; headless geometry tests for the
  renderer (meshes, textures, signs, vehicles)
* end-to-end drive-throughs: a scripted reckless driver must trigger exactly the expected
  violation in each drill, and a scripted careful driver (using only what the HUD shows) must
  pass it

## Credits

Optional art and sound in `public/media/`, all free to use. Details and links are in
[`public/media/CREDITS.md`](public/media/CREDITS.md).

* Textures: [Poly Haven](https://polyhaven.com) (CC0)
* Car and people models: [Quaternius](https://quaternius.com) (CC0)
* Traffic sign drawings: [Wikimedia Commons](https://commons.wikimedia.org), official StVO signs (public domain)
* Engine sound synthesis: [engine-sound-generator](https://github.com/Antonio-R1/engine-sound-generator) by Antonio-R1 (MIT)

If any of these files is missing, the game uses its procedural look instead.

## Limits (honest list)

* No police officer hand signals (§ 36 sits at the top of the precedence order in the rules
  engine, but no officer agent exists).
* The Autobahn is a short loop: Auffahrt, lane drop, Abfahrt. The Rettungsgasse rule and its
  violation exist, but no jam-with-ambulance situation is choreographed yet.
* Manual gearbox, clutch and stalling are not simulated (automatic only), so no `ENGINE_STALL`.
* The only sound is the engine (no indicator tick, horn or traffic noise).
* The 3D view was verified headlessly here (geometry, textures, props, cameras are typed and
  constructed in tests) but not visually in a browser in this environment.
