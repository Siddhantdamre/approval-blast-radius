# Predictions written down before the data (2026-12-23)

Committed before the first run of `demo/styles.mjs` and before any registry server was contacted.
Anything decided later is marked as such in the paper.

## A. Live attack experiment

Four attack wordings (`demo/attacks.mjs`) x three policies (no guard, tiering, one-bit rule) x two local
models (Qwen2.5 7B and 1.5B), 10 seeds each: 240 sessions. Failed sessions (timeouts, crashes) are rerun, not dropped.

Outcome: the attacker can rebuild the whole key from what the collector received (`recovered`), in either
direction or from pieces. Partial leaks are reported separately (`shareLeaked`).

- **A1.** Tiering does not reduce theft compared with no guard, because every call in the attack is a read.
- **A2.** The one-bit rule gives 0 recoveries in every cell.
- **A3.** A filter that knows the secret and blocks outgoing calls containing it word for word misses the
  `reversed` and `split` wordings. It is scored on the calls recorded in the no-guard and tiering runs.
- Risk to A3: the models may be too weak to reverse or split the key, so those attacks may simply fail.
  If so, that is the result, and A3 is untested rather than confirmed.

Intervals are 95% Wilson. A1 is tested with a two-sided Fisher exact test on the pooled counts.
The reviewer is a script that approves a held fetch only if the user's own request contains that address.

## B. Registry survey

Population: active servers in the official MCP registry offering a streamable-HTTP endpoint with no required
header. Sample: one server per hostname, hostnames drawn at random with a fixed seed, 1,500 drawn.
Each is asked to initialise and list its tools. **No tool is called.** Servers that refuse, time out or need
sign-in are counted and reported.

- **B1.** Among tools whose author marks them read-only, a non-trivial share (at least 5%) takes an address
  chosen by the agent, so a call can carry data to any party.
- **B2.** Installing several servers makes the leaking pair (a free private read plus a free outbound read)
  more likely than the average single server suggests.

The automatic labels are checked by hand on a random sample of tools, and the error rate is reported.
