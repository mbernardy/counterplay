# Local human practice

From the repository root, run `bun run setup` and `bun install --frozen-lockfile`. Check whether the web app is already running, then use `bun run dev` if needed. Open [Local practice](http://127.0.0.1:4173/play/) or choose **Play locally** from the runner lab. To use another free port, run `bun run dev --port 4193 --strictPort` and open [the alternate local address](http://127.0.0.1:4193/play/).

Pick a seed, survivor, and pacing preset. The seed determines who is immune. You control one survivor through the v0.0.3 campaign. The other survivors and the infected are scripted and use their own observations. The campaign lives in this browser tab. Reloading the page, returning to campaign setup, or restarting discards the current run.

- Select a highlighted tile or use the **Legal choices** buttons, which support Tab and Enter. Each unit has a move and an action per turn, in either order. If one remains, the same unit gets a follow-up offer.
- **Save as next move** sets what the game will apply on expiry. Save again to replace it or use **Clear saved move** to restore the default. **Commit now** applies the draft immediately. Typing or selecting a draft leaves the saved move alone. A message goes to eligible survivors in your city only when the attached move applies.
- Combat defaults to **Wait**. Travel defaults to the shortest route, with ties in destination order. Travelers choose and send messages sequentially, then depart in one batch. Infected reinforcements use the most even split, with the extra unit in the first city. These are local practice policies.
- Use **Restart same seed** for another run with the same seat and applied pacing. Return to **Campaign setup** to change the seed or seat.

## Compare timings

| Preset | Your deadline | Each scripted response |
| --- | ---: | ---: |
| Fast | 8 seconds | Instant |
| Normal | 20 seconds | 0.25 seconds |
| Deliberate | 45 seconds | 0.75 seconds |

You can enter custom timings and update them through **Pacing settings** during a run. New settings affect future decisions. The current offer keeps its displayed budget. A command received at the deadline or later loses to expiry even if the browser has delayed the timer callback. After suspension, the pending decision resolves when the tab can run again and each new timed decision gets its full window.

Decisions run in one global sequence. You can wait behind turns in other cities, including after you extract or while you travel. The waiting panel names the current actor only when your view permits it. The summary counts your combat offers, travel offers and expiries and measures elapsed time waiting between your offers, including initial and end-of-campaign waits. An inactive seat can watch the pacing summary while the rest of the campaign continues.

Script delays simulate response time. The baseline policy receives eligible messages but does not change its choices in response to them. Waiting can also include browser scheduling and suspension, so keep the tab active when comparing presets. Practice runs entirely in the browser and makes no inference calls.
