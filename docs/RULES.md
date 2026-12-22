# German traffic rules & exam spec (StVO / FeV, Klasse B)

This is the behaviour spec for `rules/`, `agents/` and `exam/`. Section numbers (§) refer to the StVO unless marked FeV. Where real law is more detailed than this, this simplified version is what the game implements. Items marked **[verify]** should be checked against the current StVO/FeV text before you rely on them.

---

## 1. Speed limits
| Context | Limit |
|---|---|
| Innerorts (after the town sign, Zeichen 310, until the end-of-town sign, Zeichen 311) | 50 km/h |
| Außerorts | 100 km/h |
| Autobahn / Kraftfahrstraße | no general limit; recommended speed 130 km/h. Treat >130 as "not ideal driving style", not a violation |
| Tempo-30-Zone (Zeichen 274.1 / 274.2) | 30 km/h; inside the zone usually rechts vor links |
| Verkehrsberuhigter Bereich (Spielstraße, Zeichen 325.1) | Schrittgeschwindigkeit (implement as ≤ 7 km/h) |
| Fahrradstraße (Zeichen 244.1) | 30 km/h; cars only if a supplementary sign allows it |
| Signed limit (Zeichen 274) | as signed, until cancelled or until the next junction |

Grading thresholds (game design, not law): up to +5 km/h → minor; +6 to +15 → error; more than +15 innerorts or inside a 30-zone → serious error (fail).

## 2. Junction control types (the `control` field on every junction)
Precedence, highest first: **police officer > traffic light > signs > rechts vor links**.

- `TRAFFIC_LIGHT`: signal phases per approach. Optional extras: `greenArrowSign` (Grünpfeil sign, Zeichen 720) on the red light for right turns; separate arrow signals per lane.
- `TRAFFIC_LIGHT_OFF`: the lights are off or flashing yellow, so the signs at that junction apply (always define fallback signs).
- `PRIORITY_SIGNED`: per approach, one of `PRIORITY` (Zeichen 306 priority road, or Zeichen 301 priority at this junction), `GIVE_WAY` (Zeichen 205), `STOP` (Zeichen 206). Optional `bentPriority` (abknickende Vorfahrt: Zusatzzeichen 1002-x describing the priority path).
- `RIGHT_BEFORE_LEFT`: no signs; vehicles coming from the right have priority, **even if they arrive later**. Optional warning sign Zeichen 102.
- `ROUNDABOUT`: Zeichen 215 (usually with Zeichen 205). Traffic in the roundabout has priority.
- `EXIT_FROM_PROPERTY`: leaving a driveway, car park, petrol station, dirt track, Spielstraße, or crossing a lowered kerb (abgesenkter Bordstein). The driver leaving must yield to **everyone** and must not endanger anyone (§10).

## 3. Right-of-way logic
- Rechts vor links: at a `RIGHT_BEFORE_LEFT` junction, yield to any vehicle approaching **from your right**. It doesn't matter who arrives first.
  - Tricky case: four vehicles arrive at once → deadlock. Resolve by communication: one driver waves the others through. The AI resolves it with a random tie-break; the player can proceed carefully after a timeout.
- Left turn (§9(3)): yield to **oncoming** traffic going straight or turning right, and to pedestrians and cyclists.
- Oncoming left-turners (§9(4)): by default turn **voreinander** (in front of each other, without going around each other), unless markings or the junction layout require **hintereinander** (tangential, going around each other). Each junction defines `oppositeLeftTurn: 'VOREINANDER' | 'HINTEREINANDER'`. **[verify the geometry against official diagrams before coding the paths.]**
- Right turn: yield to cyclists and pedestrians going straight on a parallel bike lane or path, and to pedestrians crossing the road you're turning into (§9(3)).
- Abknickende Vorfahrt: vehicles following the bent priority road must **indicate**. Between vehicles that are all on the priority road, normal turning rules apply. Between vehicles that are all on the minor roads, rechts vor links applies.
- Grünpfeil sign (Zeichen 720) on red: **full stop at the stop line is mandatory**. Then you may turn right if you don't hinder or endanger anyone, especially pedestrians and cyclists on the green crossing. Rolling through it = serious error. This is different from a green arrow **light**, which is a protected turn.
- Trams: follow priority by signs and lights as normal. Never block tram tracks at a junction. At a tram stop with no island, passengers cross the road: wait.
- Emergency vehicles with siren and blue light: make room, stop if needed (§38). On the Autobahn, form a **Rettungsgasse** when traffic is slow or stopped (between the leftmost lane and the others).

## 4. Turning procedure (what the examiner watches)
For every turn, in this order:
1. Interior mirror and side mirror check.
2. Indicate in good time (rule of thumb: at least 3 seconds or ~30–50 m before the turn innerorts).
3. Position: far right for a right turn; at the centre line (or in the left-turn lane) for a left turn (§9(1)).
4. **Second rear check right before turning** (doppelte Rückschaupflicht): shoulder check (Schulterblick) to the right for right turns (cyclists!), and to the left for left turns.
5. Reduce speed; yield as in §3.
6. Turn into the correct lane: the rightmost lane after a right turn, the matching lane after a left turn.
7. Turn the indicator off after the turn.

The `observation/` module records timestamps of mirror looks and shoulder checks so the exam can check steps 1 and 4.

## 5. Other situations
- **Roundabout:** no indicator when entering; indicate right before your exit; yield to traffic already in the roundabout; watch cyclists and pedestrians when leaving.
- **Zebra crossing (Zeichen 293):** let pedestrians cross who are on it or clearly about to step on; approach at moderate speed; no overtaking just before it.
- **Bus at a stop with hazard lights on:** pass only at Schrittgeschwindigkeit and stop if needed (applies in both directions, §20). A bus approaching a stop with hazard lights on must not be overtaken.
- **Overtaking and passing cyclists:** keep at least 1.5 m lateral distance innerorts and 2 m außerorts (§5(4)). No overtaking at unclear spots, solid lines, or at zebra crossings.
- **Obstacles on your side** (parked cars): oncoming traffic has priority (§6). Indicate when pulling out around the obstacle.
- **Level crossing:** Andreaskreuz (Zeichen 201) = trains always have priority; stop when the red light or barrier is active. Distance boards (Baken) before the crossing.
- **Autobahn:** accelerate on the slip road and merge (einfädeln) without making others brake; drive in the right lane (Rechtsfahrgebot); overtake only on the left; zipper merge (Reißverschluss) at a lane ending; when leaving, change into the exit lane early and indicate.
- **Lane change:** mirror check, indicator, shoulder check, change lanes smoothly, indicator off.
- **Pulling away from the kerb:** mirror check, indicator left, shoulder check left, then go.
- **Unexpected events (scenarios):** a child running out between parked cars, a car door opening, a car pulling out of a driveway, a cyclist without lights at dusk, a vehicle running a red light.

## 6. Exam model (OPFEP-inspired)
Since 2021 the practical test uses a catalogue of driving tasks (Fahraufgabenkatalog) and an electronic test protocol (e-Prüfprotokoll). The game copies that structure.

**Driving tasks (Fahraufgaben) the game detects automatically:**
- Junctions, T-junctions and roundabouts (going straight, turning right, turning left)
- Lane changes, passing obstacles, overtaking, merging and exiting (Autobahn)
- Bends (curves)
- Zebra crossings, bus and tram stops, level crossings
- Pulling away and stopping/parking at the roadside
- Grundfahraufgaben (manoeuvres): parallel parking backwards, perpendicular parking, turning around (Umkehren), emergency braking. In the real test two are chosen; **[verify the current list in Anlage 7 FeV]**. Each may be repeated once; failing the repeat = fail.

**Observation categories (Beobachtungskategorien)**, which are the columns of the grading grid:
1. Verkehrsbeobachtung (mirrors, shoulder checks, scanning junctions)
2. Fahrzeugpositionierung (lane, position before turns, distance to the kerb)
3. Geschwindigkeitsanpassung (limits, approach speed, adapting to the situation)
4. Kommunikation (indicators, eye contact/waiting, giving way clearly)
5. Fahrzeugbedienung / umweltbewusste Fahrweise (smooth control, no unnecessary braking or revving)

**Grading per event:** `{ task, category, severity: 'GOOD' | 'MINOR' | 'ERROR' | 'SERIOUS', timestamp, explanation_de, replayRange }`.
- **SERIOUS (fails immediately or at the end):** ignoring right of way, red light, rolling through a stop sign or a Grünpfeil, endangering a pedestrian or cyclist, a collision, a big speeding violation, the instructor having to intervene (simulated: a collision would otherwise happen), driving the wrong way into a one-way street.
- **ERROR:** missing shoulder check or mirror check (no conflict), indicating late or not at all, wrong position, moderate speeding. Several repeated ERRORs in the same category → fail (threshold set in config, default 3).
- **MINOR:** noted for feedback only.
- **GOOD:** above-average performance is also recorded, as in the real protocol.

**The report** after the exam: pass/fail; a grid of tasks × categories with counts; every SERIOUS and ERROR entry with a German explanation, the rule (§), and a "Wiederholung ansehen" (watch replay) button.

## 7. Examiner instructions (German)
Examples: „Fahren Sie bitte an der nächsten Kreuzung rechts.“, „Folgen Sie bitte dem Straßenverlauf.“, „An der übernächsten Möglichkeit links.“, „Fahren Sie bitte rechts ran und halten Sie an.“, „Folgen Sie der Beschilderung Richtung Autobahn.“ Show them as subtitles and speak them with the browser's speechSynthesis API using a German voice. Give each instruction early enough (~100–150 m innerorts).
