# approval-blast-radius

**How much can an attacker still do after a human approves an agent's plan?** This repo defines a computable answer, the *blast radius of an approval*, and measures it across approval styles.

Status: a small, deterministic proof of concept (Node 20+, no dependencies). It shows the metric is computable and that it separates approval styles that look equivalent on a single risk score. It does **not** show how real agents behave; see [Limits](#limits-read-these).

## The question

Agent safety work mostly asks whether an injected instruction gets *detected*. Deployers also need the complementary number: given what the human actually approved, **what is the worst an adversary can reach**, and how many approval prompts did that cost the user?

Practitioners recommend fixing approval fatigue by tiering actions (auto-approve low-risk or reversible ones, ask for the rest). Tiering scores each action *alone*. Attackers compose actions.

## Result (conditional on the model below)

12 benign tasks over a 32-action office-agent tool world. Blast radius (BR) = harm an adversary can still cause after the approval, divided by the harm they could cause with no approval, for k = 3 injected steps. Harm is split into **direct** (money, deletion) and **exfiltration** (data in context reaching an exposed sink).

| Policy | direct-harm BR | exfiltration BR | combined BR | prompts/task |
|---|--:|--:|--:|--:|
| no approval | 1.00 | 1.00 | 1.00 | 0.0 |
| tool allow-list (session-style scope) | 0.18 | 0.44 | 0.28 | 1.0 |
| tool + argument class | 0.03 | 0.03 | 0.04 | 1.0 |
| plan-then-execute, late-bound args | 0.03 | 0.04 | 0.04 | 1.0 |
| exact arguments, reusable | 0.03 | 0.03 | 0.04 | 1.3 |
| exact arguments, single use | 0.01 | 0.01 | 0.01 | 1.3 |
| **tier: auto-approve low-risk, pin the rest** | **0.01** | **0.68** | **0.16** | 1.3 |
| exact single-use, but token issuer is agent-controlled | 1.00 | 1.00 | 1.00 | 1.3 |

Full output: [`results/frontier.md`](results/frontier.md).

1. **At the same prompt burden (1.3 per task), tiering leaves 68% of the unrestricted exfiltration reach, against 1% for exact single-use approval.** Its direct-harm radius is also 1%, so a per-action risk review passes it. A single combined score (0.16) hides the problem; the channel split exposes it. The mechanism: individually low-tier actions (read any file, call a search tool that sends a query out) compose into an exfiltration path.
2. **Under tiering, reachable harm grows with the attacker's step budget** (mean 2.5, 8.1, 14.1 at k = 1, 2, 3) while exact single-use stays flat (1.3). Per-action tiers cannot see that growth.
3. **Replayability matters on its own.** Exact arguments that can be reused reach about 3x the harm of exact single-use (mean 3.8 vs 1.3 at k = 3), because a pinned action can simply be repeated.
4. **Sensitivity.** The harm weights are my numbers, so [`src/sensitivity.mjs`](src/sensitivity.mjs) resamples them 150 times (k = 2). Tiering's exfiltration BR exceeded exact single-use in 150 of 150 draws: median 0.50 (5th to 95th percentile 0.18 to 1.00) against 0.03 (0.01 to 0.05). Late-bound versus argument-class ordering is *not* stable (late was lower in 19% of draws), so the model does not decide that comparison. See [`results/sensitivity.md`](results/sensitivity.md).

The last row is true by definition (a token anyone can mint authorizes everything). It is included to show the metric detects a vacuous approval gate, not as an empirical finding.

## How it works

- `src/world.mjs`: the tool catalog, argument classes (path sensitivity, destination exposure, payee, amount) and harm weights, all explicit.
- `src/policies.mjs`: each approval style is a predicate over which actions the adversary may still take, given a benign plan. `maxReach` exhaustively searches every permitted sequence of up to k actions and returns the worst harm. Harm is direct harm plus (highest sensitivity read so far) x (sink exposure).
- `src/run.mjs`: normalises against the no-approval worst case and reports the prompt burden each policy costs.
- `test/reach.test.mjs`: 10 tests, including four values computed by hand (for example, exporting a secret sheet to a partner folder is 3 x 1).

```bash
node src/run.mjs              # frontier table, ~40 s
node src/sensitivity.mjs 150  # weight-resampling analysis, ~20 s
node --test test/reach.test.mjs
```

## What is borrowed and what may be new

Borrowed: the plan-then-execute pattern and attack model (Beurer-Kellner et al., arXiv 2506.08837); the term "blast radius" and permission-graph reachability (SoK on trust-authorization mismatch, arXiv 2512.06914); tiering by reversibility (practitioner posts); the shape of the token-replay failure (arXiv 2610.23077). Details and a full prior-art list: [`docs/PRIOR_ART.md`](docs/PRIOR_ART.md).

Possibly new, **not verified**: a sequence-level, approval-granularity reach metric with a prompt-burden axis and a direct/exfiltration split. I read the abstracts of six related papers and ran several searches and found no paper that defines this. That is not proof that none exists.

## Limits (read these)

- **The numbers are consequences of a hand-built model**: 32 actions, 12 tasks, my harm weights. They show the metric works and that the effect is robust to the weights (finding 4). They are not measurements of any real agent or product.
- **Approval policies only.** There is no information-flow control. Systems such as CaMeL and FIDES would block the read-then-search leak that drives finding 1; this repo does not model them, and combining the two is the natural next study.
- **The adversary is worst-case optimal inside what the policy permits**, so BR is an upper bound on reach, not an attack success rate. No LLM is in the loop.
- **Humans are assumed to reject attacker-chosen values shown at a prompt.** That flatters the exact-argument policies; real users approve things they don't read.
- Tool-world realism is the main open question. The next step is to load real tool catalogs and agent-generated plans (for example from AgentDojo suites or MCP servers) and see whether finding 1 survives.
- No license has been chosen. Add one before inviting reuse.
