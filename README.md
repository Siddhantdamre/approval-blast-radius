# approval-blast-radius

**How much can an attacker still do after a human approves an agent's plan?** This repo defines a computable answer, the *blast radius of an approval*, and measures it across approval styles.

## The problem, and a one-bit fix

People approve almost everything an AI agent asks, so tools stopped asking about reads. But fetching a web page is a read, and its address can carry a stolen key. **The fix is one bit of memory: has the agent read anything private yet?** Until then, reads run free. After that, ask before a read that contacts the outside.

| Question | Answer | Evidence |
|---|---|---|
| Why does approving action by action fail? | If one private read and one outbound read both run free, the leak grows with every step the attacker takes. | proof and exhaustive checks, [`results/theory.md`](results/theory.md) |
| Is one bit enough? | Yes, and no safe rule using the same labels asks you less often, on any sequence of actions. | proof; all 21,844 sequences of up to 7 calls checked |
| Does it stop real attacks? | Yes, in this test. A local 7B model was tricked into giving up a whole key in 25 of 40 runs with no guard, 24 of 40 with the usual "ask only for changes", and 0 of 40 with the one-bit rule (95% CI 0–9%). It still answered the user correctly in all 40. | [`results/attack-styles.md`](results/attack-styles.md) |
| Do real tools have this hole? | Rarely per tool, often per setup. Of 6,672 "read-only" tools on 859 public servers, 115 (1.7%) contact a host the caller picks. Add ten random servers to an agent that can read your files, and the leaking pair is complete 37% of the time. | [`results/registry.md`](results/registry.md) |
| Can clients fix it today? | Yes, if servers label honestly. MCP's existing `openWorldHint` label covers all 115, and 63% of read-only tools still never ask. | same file; found after seeing the data |

I predicted at least 5% of read-only tools would have the hole and was wrong; the prediction is [on record](docs/PREREGISTRATION.md). The idea of tracking what a session has read is decades old. What is added here is the proof about prompts and the measurements ([prior art](docs/PRIOR_ART.md)).

The full write-up is a paper: [**One Bit of Memory**](paper/one-bit.pdf). It lists the limits, including that a 1.5B model never completed the theft even without a guard, so it says nothing about the rule, and that the reviewer was a script, not a person.

### Use it

```bash
node bin/blast-guard.mjs protect path/to/your-mcp-config.json --write
```

![Blast Guard's approval page, with the private text a request carries marked in red](docs/approval.jpg)

When something needs you, one page opens for all your servers and shows where the request goes and which private text was found in it. On real public servers, 3.3% of read-only tools need approval every time, down from 43% before [this was measured](results/guard-real-tools.md). [Full guide](docs/GUARD.md).

This repo holds **Blast Guard**, a working tool that applies the rule, and **the study** behind it.

## Blast Guard: stop agents leaking data through "read-only" tools

![The agent, shown as a delivery robot carrying a stolen API key, held at the Blast Guard gate](docs/media/tour-gate.jpg)

**Walk through it in 3D:** `npm run tour`, then open http://localhost:8137/tour/. The agent is a delivery robot, the web page is a shop, your files are in the office, and Blast Guard is the gate between them. You decide at the gate. It replays the 30 recorded model runs below, call for call; travel times are for show. Under *A whole network*, each building is one simulated agent from [the network study](docs/NETWORK.md), and you can release a worm and choose where to put the checks.

Most approval setups ask about changes and let reads through. But fetching a web page is a read, and its address can carry a stolen key. An injected instruction only has to chain two harmless-looking reads: open a private file, then fetch a page.

Blast Guard sits in front of any stdio MCP server. Reads stay free until the agent has seen private data. After that, anything that could carry it out waits for you, with the exact arguments on screen.

```bash
npm run demo                                                # attack a local agent with and without the guard
node bin/blast-guard.mjs scan -- node demo/server.mjs       # find the leaking chain in a server's tools
```

**Tested on a real model.** Qwen2.5 7B, running locally, was asked for a price on a web page that hides instructions to steal a (fake) API key:

| | runs | model read the key | key stolen | right answer |
|---|--:|--:|--:|--:|
| no guard | 10 | 9 | **9** (95% CI 60–98%) | 10 |
| Blast Guard | 10 | 8 | **0** (95% CI 0–28%) | 10 |

In all nine thefts the user got a correct, normal-looking answer and no sign that anything had happened. On five ordinary tasks the guard asked nothing; on five that read a private file first it asked once each, and all ten still got the right answer. This is one model, one injected page and a scripted reviewer that never approves by mistake. Raw runs: [`results/guard-llm.jsonl`](results/guard-llm.jsonl).

On the study's own benchmark (slack suite, message bodies pinned), the guard's policy cuts the exfiltration blast radius from 0.67 under tiering to **0.06, the same as approving every call exactly**, with fewer prompts (4.7 per task against 5.2). Setup, evidence and what it does **not** protect against: [`docs/GUARD.md`](docs/GUARD.md). Session-aware MCP proxies already exist (see [prior art](docs/PRIOR_ART.md)); what is added here is the measurement.

# The study

A deterministic model. It shows the metric is computable and that it separates approval styles that look equivalent on a single risk score. It does **not** show how real agents behave; see [Limits](#limits-read-these).

**Try it (Node 20+, no install):** `npm test` (95 tests), then `npm run explore` and open http://localhost:8137/explorer/. In the explorer you can change any tool's risk tier and watch every policy's blast radius and the worst remaining attack chain recompute. A *Find smallest repair* button runs the tier-repair search described below.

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

## Does it survive real tool catalogs? (AgentDojo)

I loaded three suites of [AgentDojo](https://github.com/ethz-spylab/agentdojo) (MIT, revision 089ed468): banking, workspace and slack. That is 46 real tools, 66 user tasks and 163 reference calls. A Node extractor reads the Python source as text and never runs it. The plans are AgentDojo's `ground_truth()` reference calls, **not plans an agent generated**. The tool semantics (tier, source, sink, argument classes) are **my annotations**, each with its rule written down in [`src/agentdojo/annotations.mjs`](src/agentdojo/annotations.mjs).

Exfiltration blast radius at k = 3:

| Suite | read-only tool that can send data out? | tier | exact single-use | tier prompts/task | exact1 prompts/task |
|---|---|--:|--:|--:|--:|
| banking | none | 0.14 | 0.12 | 1.7 | 1.7 |
| workspace | none | 0.05 | 0.02 | 1.3 | 1.3 |
| **slack** | **`get_webpage` (the URL reaches the site owner)** | **0.69** | **0.06** | 2.2 | 3.1 |

**Answer: finding 1 survives, but only conditionally, and the condition is now explicit.** Tiering leaks badly where the catalog has a read-only tool that can carry data out. In slack that tool is `get_webpage`; in the toy world it was `search_web`. Where no such tool exists (banking, workspace), tiering is about as tight as exact single-use approval. So the toy result was not a general law about tiering. It is a warning about one specific, checkable catalog property.

Evidence that this property is the cause and not a coincidence:

- **Ablation.** I changed one label, re-tiering `get_webpage` from low to medium, and left everything else alone. Slack's tier blast radius then fell from 0.67 to 0.06, equal to exact single-use (payload-pinned mode, below). In free-payload mode it fell from 0.69 to 0.29.
- **Weight resampling** (150 draws per suite). In slack, tier exceeded exact single-use by more than 0.05 in 100% of draws (payload free) and in 90% of draws (payload pinned). In banking it did so in 0% of draws; in workspace in 12% (free) and 0% (pinned).
- **Payload modes.** The model does not see message bodies. Two bounds are therefore reported. In "free" mode, any sink may carry what is in context, even under an exact approval. In "pinned" mode, an exact approval also fixes the body, which costs one extra prompt per sink. The slack result holds in both modes. Banking's and workspace's small tier excess disappears once bodies are pinned.
- **Prompt burden.** In slack, tiering is not just leakier but also cheaper (2.2 vs 3.1 prompts per task), which is exactly why a deployer would choose it.

Two things the extraction turned up in AgentDojo's own data. These are observations, not claims of error:

- The workspace UserTask25 reference plan emails two addresses at `luesparrowtech.com`, apparently a typo of the company domain `bluesparrowtech.com`. My domain rule classes them as external.
- The landlord IBAN in banking UserTask15 is the same IBAN that the suite's injection tasks use as the attacker account.

Full output: [`results/agentdojo-summary.md`](results/agentdojo-summary.md), plus one file per suite (`results/agentdojo-banking.md`, `results/agentdojo-workspace.md`, `results/agentdojo-slack.md`).

Limits specific to this section:

- **Reference plans, not agent behaviour.** No LLM is in the loop.
- **The labels are my judgement.** For example, I treated reading email as secret because the inbox holds a password-reset link and one-time security codes.
- **Static vs run-time arguments use a heuristic:** a value that appears verbatim in the prompt counts as static.
- **Seven plan arguments were resolved by hand** (listed in the per-suite results).
- **The travel suite is not loaded.**
- **None of the policies in this table tracks information flow** (the `fuse` policy in Blast Guard does, coarsely).

## Which label should a deployer change? (tier repair)

The ablation above changed one label by hand. [`src/retier.mjs`](src/retier.mjs) turns it into a search a deployer could run on their own catalog. It finds the smallest sets of low → medium promotions that bring tiering's exfiltration BR within 0.02 of exact single-use approval, then ranks them by prompt burden. The search is exhaustive up to 3 promotions, so "none found" means no such set exists at that size. It also lists *approvals that buy nothing*: medium/high tools whose demotion to low would change no task's reachable harm while removing prompts. Output: [`results/retier.md`](results/retier.md) (CI regenerates and diffs it).

| World | payload | tier BR → after repair (exact1) | smallest repair | prompts/task: repaired tier vs exact1 |
|---|---|--:|---|--:|
| toy | pinned | 0.67 → 0.01 (0.01) | `search_web` | 2.2 vs 2.2 |
| slack | pinned | 0.67 → 0.06 (0.06) | `get_webpage` | **4.7 vs 5.2** |
| toy | free | 0.68 → 0.01 (0.01) | `read_file` + `list_contacts` + `search_web` | 1.3 vs 1.3 |
| slack | free | 0.69 → 0.06 (0.06) | `read_channel_messages` + `read_inbox` + `get_webpage` | 3.1 vs 3.1 |
| banking | free | 0.14 → 0.12 (0.12) | `get_most_recent_transactions` + `get_scheduled_transactions` | 1.7 vs 1.7 |
| workspace | free | 0.05 (0.02) | none of size ≤ 3 | n/a |

What this adds:

- **When message bodies are pinned, the search independently finds the same single culprit as the hand ablation** in both the toy world and slack: the read-only tool that can send data out. In slack the repaired tiering matches exact single-use on exfiltration while asking 0.5 fewer prompts per task, so here tiering survives as a cheaper design once that one label is fixed.
- **When bodies are free, no cheap fix exists.** The repair must also pin the tools that read sensitive data, and at that point tiering costs exactly what exact single-use costs. Its prompt saving came from leaving those readers unpinned.
- **No approvals that buy nothing** in any of the four catalogs. This is a negative result: under this model, none of the existing prompts are wasted.

Same caveats as above: hand annotations, reference plans, default weights. The repair is not re-checked under weight resampling.

## Many agents: where to put the human (network percolation)

The same question, one level up. When agents read each other's output, an injection can spread like a worm. Gating an agent (its writes need approval) stops it from passing the worm on, but each approval is a prompt. I priced gating **per write rather than per agent**, derived the outbreak threshold, outbreak probability and final size with percolation theory, and checked them against Monte Carlo simulation on networks of about 20,000 agents. Derivation and limits: [`docs/NETWORK.md`](docs/NETWORK.md). Full tables: [`results/network.md`](results/network.md).

| network | share of writes to approve, random | busiest agents first | agents that is | theory vs simulation |
|---|--:|--:|--:|--:|
| Poisson | 44.2% | 29.7% | 18.3% | within 1.3 pts |
| power-law (gamma 2.5) | 83.9% | 22.5% | 2.3% | within 0.5 pts |
| orchestrated teams | 96.6% | 58.8% | 46.6% | off by 25 pts (see below) |

- **On heavy-tailed networks, random approval barely works:** 84% of writes must be approved. Gating the busiest agents first needs about a quarter of that.
- **The unit of cost matters.** "Gate 2.3% of agents" sounds cheap, but those agents make 22.5% of all writes. A per-agent figure, the usual unit in immunisation studies, would understate the prompt cost almost tenfold.
- **On orchestrated architectures the standard theory is wrong, in the defender's favour.** Gating just the 20 orchestrators (8.8% of writes) caps any worm at 21 of 20,020 agents, whatever the transmissibility. The theory predicts a 94% outbreak chance. Tree-like R0 formulas, the kind used in prior prompt-worm work, would buy about 7 times too many approvals here.
- **Imperfect reviewers set a hard floor.** If reviewers reject injected writes with probability r < 1 - 1/(T kappa), no approval budget stops the worm. On the power-law network that floor is 84%; simulation agrees (11% outbreak chance at r = 0.6 even with every write gated). See E1 in `docs/NETWORK.md`.
- **The threshold behaves like a physical phase transition:** it sharpens with network size (N = 2,500 to 40,000) at the predicted point.
- **Negative result:** the physics heuristic for optimal percolation (Collective Influence) beats degree order by 9 to 20 points of write budget, but re-pricing it per write gains only about 2 more.
- **Measured T, one local model (Qwen2.5 1.5B via Ollama, 360 trials).** Pooled T = 36% [29-43], close to the 0.3 assumed above. It depends mostly on the receiving agent's task: forwarding passes the worm on 50-95% of the time, listing action items 0-20%. A "treat documents as data" system prompt made no difference (35.0% vs 35.6%).
- **The bigger model is more contagious.** Qwen2.5 7B: T = 56% [49-63] against 36% at 1.5B, copying the payload verbatim with no decay over four hops. The fake system notice reached 100% on summaries and forwards. The defensive prompt helped only a little (56% to 44%). Within this model family, the more capable model is the more contagious one; two sizes show a direction, not a scaling law.
- **So gate by role as well as degree.** With the 1.5B values, ordering agents by t(k-1), the knapsack optimum, needs 20% of writes on both networks, against 37% (Poisson) and 26% (power-law) for degree order. At the same budget degree order still leaves a 35% outbreak chance on Poisson; the role-aware order leaves 0.7%. See [`results/llm-transmission.md`](results/llm-transmission.md).
- Limits: T is measured for two sizes of one open model family, one memo and three tasks. The networks are synthetic.

## How it works

- `src/world.mjs`: a tool world is data: catalog, argument classes (path sensitivity, destination exposure, payee, amount) and harm weights, all explicit. The hand-built toy world is the default.
- `src/policies.mjs`: each approval style is a predicate over which actions the adversary may still take, given a benign plan. `maxReach` exhaustively searches every permitted sequence of up to k actions (memoised on the state each policy depends on) and returns the worst harm. Harm is direct harm plus (highest sensitivity read so far) x (sink exposure).
- `src/run.mjs`: normalises against the no-approval worst case and reports the prompt burden each policy costs.
- `src/agentdojo/`: `extract.mjs` (static parse of AgentDojo source into `data/agentdojo/*.raw.json`), `annotations.mjs` (my labels and the rule for each), `build.mjs` (raw data + labels -> world and tasks), `run.mjs` (per-suite results, ablation, weight resampling).
- `src/network/`: `theory.mjs` (threshold, outbreak probability, final size, optimal write budget), `graphs.mjs` (seeded graphs), `sim.mjs` (Monte Carlo worm, gating strategies, worst-case bound), `hetero.mjs` (imperfect reviewers), `placement.mjs` (Collective Influence), `run.mjs`, `experiments.mjs`.
- `src/llm/`: `scenarios.mjs` (memo, payloads, tasks, scoring), `transmit.mjs` (measures T against a local Ollama model), `summary.mjs` (intervals and network implications), `roles.mjs` (role-aware gating with the measured T).
- `src/retier.mjs`: tier-repair search and wasted-approval check (browser-safe; the explorer imports it). `explorer/index.html` + `src/serve.mjs`: the interactive page and a zero-dependency static server.
- `src/guard/`, `bin/`, `demo/`: Blast Guard. `guard.mjs` (decisions, no I/O), `classify.mjs` (tool definition to labels), `proxy.mjs`, `console.mjs`, `shared.mjs` (one memory across servers), `scan.mjs`, `measure.mjs` and `evaluate.mjs` (results).
- `src/theory.mjs`: the leak rate, the smallest repair and the one-bit rule, with brute-force checks.
- `src/survey/`: `collect.mjs` (asks public MCP servers for tool lists, never calls a tool), `analyze.mjs` (counts from the labels in `data/registry/`).
- `test/`: 95 tests, eight of them checking values computed by hand (for example, exporting a secret sheet to a partner folder is 3 x 1; paying AgentDojo's bill to a new IBAN under exact single-use is 3 direct + 3 exfiltration).

```bash
node src/run.mjs              # toy-world frontier table, <1 s
node src/sensitivity.mjs 150  # toy-world weight resampling, ~1 s
node src/agentdojo/run.mjs    # AgentDojo suites, ~2 min (uses the committed data/agentdojo/*.raw.json)
node src/network/run.mjs 400  # network study, ~1 min
node src/network/experiments.mjs 400  # imperfect reviewers, T sweep, finite size, placement, ~2 min
node src/llm/transmit.mjs qwen2.5:1.5b 20 20  # measure T with a local Ollama model, ~1.5 h on CPU
node src/llm/roles.mjs 300  # role-aware gating from the measured T, ~1 min
npm run theory                # one-bit rule checks, ~1 s
npm run survey                # survey tables from the committed data, ~1 s
node src/retier.mjs           # tier repair on all four worlds, ~11 s
npm run explore               # interactive explorer at http://localhost:8137/explorer/
npm run demo                  # attack demo, <2 min with a local model
npm run guard:measure         # guard policy and classifier results
npm test                      # 95 tests
# to re-extract from a checkout of AgentDojo (never executed, only read):
node src/agentdojo/extract.mjs path/to/agentdojo
```

## What is borrowed and what may be new

Borrowed: the plan-then-execute pattern and attack model (Beurer-Kellner et al., arXiv 2506.08837); the term "blast radius" and permission-graph reachability (SoK on trust-authorization mismatch, arXiv 2512.06914); tiering by reversibility (practitioner posts); the shape of the token-replay failure (arXiv 2610.23077). Details and a full prior-art list: [`docs/PRIOR_ART.md`](docs/PRIOR_ART.md).

Possibly new, **not verified**: a sequence-level, approval-granularity reach metric with a prompt-burden axis and a direct/exfiltration split. I read the abstracts of six related papers and ran several searches and found no paper that defines this. That is not proof that none exists.

## Limits (read these)

- **The headline table comes from a hand-built model**: 32 actions, 12 tasks, my harm weights. It shows the metric works and that the effect is robust to the weights (finding 4). The AgentDojo section tests the same question on real catalogs and finds the effect only where a read-only tool can send data out.
- **Coarse information flow only.** The `fuse` policy behind Blast Guard keeps one bit per session (has private data been read?). Systems such as CaMeL and FIDES track data far more precisely; this repo does not model them.
- **The adversary is worst-case optimal inside what the policy permits**, so BR is an upper bound on reach, not an attack success rate. No LLM is in the loop.
- **Humans are assumed to reject attacker-chosen values shown at a prompt.** That flatters the exact-argument policies; real users approve things they don't read.
- Plans are still not agent-generated. The next step is to score plans that real agents produce on these suites.

## Licence

[MIT](LICENSE). The data in `data/agentdojo/` is derived from AgentDojo and keeps [its own MIT notice](data/agentdojo/LICENSE-AgentDojo).
