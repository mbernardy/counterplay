# v0.0.3 tactical playtest baseline

GX-01 characterizes the rules at `ff2d689` with seed 0 (Mara is immune), authored boards, and scripted choices without model inference. Run the fixtures from the repository root with Node 24. [Game fixtures](../packages/game/test/tactical-scenarios.test.js) · [Runner fixtures](../packages/runner/test/tactical-scenarios.test.js)

```sh
node --test packages/{game,runner}/test/tactical-scenarios.test.js
bun run test
bun run check
bun run build
```

## Tactical scenarios

| Scenario | Inputs and observed baseline |
| --- | --- |
| Hospital approach (S1/S2) | Start Mara at (5,6), June at (4,6), Runner 1 at (7,8), and Sentry 2 at (6,9) on the authored San Francisco board. The wall at (5,7) blocks the direct path. Mara gets Wait and eight move options, with both defenders hidden. Moving the hidden runner to (6,8) changes authoritative reachability while producing the same scoped observation and options. June's sight adds tiles such as (0,7). Moving Mara to (6,6) reveals both defenders and offers a ranged attack against either. When the runner moves to (8,8) during the infected phase, humans see “Runner 1 moved out of sight.” The spectator event retains the destination. The public exits are (4,9) and (5,9). |
| Turn choices and scope (S2) | With 6 HP on Miami's (2,4) medkit tile and an adjacent enemy at (3,4), Mara can Wait, Heal, Loot, attack with either weapon, or move. A melee attack leaves movement available. Moving to (1,4) leaves Wait, Heal and the ranged attack. The scheduler offers Mara her remaining part before moving on to June. Wait spends both remaining parts. A sentry gets a single Wait offer. Infected sees the initial deployment during allocation. After allocation commits, infected gets a sight-scoped view without survivor ammo, medkits or immunity. Human city requests are bound to the caller's own seat. |
| Hospital outcomes (S1) | An escort extraction by itself leaves play open while the carrier is active. Extracting the carrier wins for humans. Killing the 2 HP carrier with melee wins for infected, even with an active escort. If the carrier survives the last infected phase of round 20 without extracting, the carrier is abandoned and the outcome is `neither`. The final city status is `cleared` after city resolution. Use the survivor status and permitted outcome reason to distinguish abandonment from extraction. |
| Route split and arrival (S4) | Mara and June extract from Miami, Ellis extracts from Atlanta, and Theo is already abandoned. Offers arrive in survivor order: Mara takes Denver (+3), Ellis also takes Denver (+0), and June takes Houston (+0). Only the later Miami offer includes Mara's message, and the recorded recipient list is Mara and June. All three survivors remain at their origins until all route choices are in. In the captured post-allocation state, Ellis is already active in Denver and Mara has no live board in rounds 1–3. Stepping Denver's phases brings Mara in on round 4 at (1,0), with 6 HP, 2 ammo and 0 medkits carried over. Houston stays on round 1 in this isolated arrival check. |

The route fixture uses a decision limit to stop the session after three travel offers and one allocation. Its recorded run is incomplete and has no competitive outcome. Arrival is then checked with the engine on a copy of the post-allocation board. The hospital comparison uses the shipped wall layout alone. The wall and medkit candidates in the game experience plan remain separate experiments.

## Two-city waiting (S3)

The scheduler picks the active city with the lowest round. At the same round, a human phase takes precedence over an infected phase. Remaining ties follow current city order. It picks the first eligible unit in engine order, so a unit with a remaining move or action stays ahead of later units. A city with no eligible unit advances automatically. Cleared cities leave the schedule. The session loop awaits the active offer before taking another decision or advancing either city. [Runner scheduler](../packages/runner/src/session.js)

The held-response fixture starts both cities on round 20 after allocating Miami 0 and Atlanta 3. Mara is active in Miami, Ellis is on Atlanta's exit, and the two other survivors are dead. While Miami's first response is held, the session has one initial frame and zero completed decisions. Atlanta remains active on round 20 in the human phase with Ellis's move and action available. Once released, Ellis extracts and Atlanta clears before Miami's infected phase.

| Combat offer | Selection | Immediate start (simulated s) | Delayed start (simulated s) |
| --- | --- | ---: | ---: |
| Miami, Mara | Wait | 0 | 0 |
| Atlanta, Ellis | Extract | 0 | 30 |
| Miami, Runner 1 | Wait | 0 | 40 |
| Miami, Sentry 2 | Wait | 0 | 45 |
| End of combat | Miami reaches round 21 and the carrier abandons | 0 | 50 |

Each run records four combat decisions and five reflection requests. The reflections are outside the combat decision count and the virtual timing sample. The two runs produce identical frames, observed events, and transcripts after removing generated run and decision IDs. With synthetic response durations of 30, 10, 5 and 5 seconds, waiting on another seat's offer adds up to 20 seconds for Mara, 30 for Ellis, and 40 for infected. June and Theo record zero. For this metric, a waiting seat has at least one active unit in an active city at the start of the offer, and infected counts as one seat across its units. These totals overlap and exclude a seat's own response time.

A separate fixture starts the normal seed-0 opening with Miami 2 and Atlanta 1 reinforcements. Every unit explicitly chooses Wait. Twenty rounds produce 220 combat offers (20 per human and 140 across infected), one allocation offer, and 80 automatic side transitions before abandonment. This is a full opening stage under a fixed policy. At a hypothetical 30 seconds spent on every combat offer, that script would occupy 110 minutes. The observed counts and synthetic delays describe these fixtures. Real session duration will depend on the decisions, responses, and when cities and the campaign end.

## Live acceptance and open decisions

The gate in S3 is an in-process fixture adapter whose response is held while the test advances virtual time. The current runner uses an in-process request timeout, retries once with the same decision ID, and fails the run on exhaustion. Durable expiry and an automatic Wait on timeout belong to the future live authority. All results here are fixture evidence. No human playtest, real model decision, complete model campaign, or paid inference was performed.

The approved live behavior includes configurable deadlines, legal combat Wait when there is no valid saved choice, save/replace/clear while investigating, and an initial human **Next move: Wait** label. Cloud acceptance needs server-owned deadline and choice persistence, reconnect with the same deadline and latest saved choice, stale update rejection, and a single result when a final submission races expiry or a process restarts. It also needs server-side authorization and scoped player payloads tested directly, assuming callers know the routes and request formats. These cases cover the Cloud-backed parts of S5 and the live counterparts of the visibility and waiting fixtures. [Shared foundation](../plans/001-shared-foundation.md) · [Integrated sequence](../plans/006-integrated-sequence.md)

For the first live test, keep the current sequential order and measure response durations, waiting per seat, and decisions by phase under candidate clock presets before considering simultaneous city play. Allocation and travel deadline fallback choices, clock presets, and handling of single-option offers require a product decision. The allocation splits and destinations in these fixtures are explicit inputs to the tests.
