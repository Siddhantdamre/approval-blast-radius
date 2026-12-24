# Blast Guard

**An approval gate for AI agents that asks only when it matters, and shows you what would leak.**

![Blast Guard's approval page: a request to an outside address, with the stolen key it carries marked in red](docs/approval.jpg)

People approve almost everything an AI agent asks, so tools stopped asking about reads. But fetching a web page is a read, and its address can carry a stolen key. An injected instruction only has to chain two harmless-looking reads: open a private file, then fetch a page.

**The fix is one bit of memory: has the agent read anything private yet?** Until then, reads run free. After that, a read that contacts the outside waits for you.

## Use it

Node 20 or newer. No dependencies, no account, nothing sent anywhere.

```bash
npm run demo                                                    # watch a local agent get robbed, then protected
node bin/blast-guard.mjs scan -- node demo/server.mjs           # find the leaking chain in a server's tools
node bin/blast-guard.mjs protect path/to/mcp-config.json        # plan: guard every server in your MCP client
node bin/blast-guard.mjs protect path/to/mcp-config.json --write
```

One page covers all your servers and opens when something first needs you. [Full guide](docs/GUARD.md), including what it does **not** protect against.

## Does it work?

| Question | Answer | Evidence |
|---|---|---|
| Does it stop real attacks? | A local 7B model was tricked into giving up a whole (fake) key in 25 of 40 runs with no guard, 24 of 40 with the usual "ask only for changes", and **0 of 40** with the one-bit rule (95% CI 0–9%). It still answered the user correctly in all 40. The current version was attacked again with new seeds: 0 of 40. | [results](results/attack-styles.md) |
| Does it nag? | Of 3,533 read-only tools on real servers it was not tuned on, **3.3%** need approval every time. Before this was measured it was 43%. | [results](results/guard-real-tools.md) |
| Is one bit enough? | Yes. No safe rule using the same labels asks you less often, on any sequence of actions. | [proof](paper/one-bit.pdf), [checks](results/theory.md) |
| Do real tools have this hole? | Rarely per tool, often per setup. Of 6,672 "read-only" tools on 859 public servers, 115 (1.7%) contact a host the caller picks. Add ten random servers to an agent that can read your files, and the leaking pair is complete 37% of the time. | [survey](results/registry.md) |

**Read these with the numbers.** The red marking is a help, not the protection: it caught 36 of 48 leak attempts (75%; I had predicted 90%) and none of the 10 where the model scrambled the key. The gate stopped all 48. The reviewer in the attack runs was a script that never approves by mistake. The attacks used one task, and a smaller model never completed the theft even without a guard. The low prompt rate relies on servers labelling their tools honestly. I predicted that at least 5% of read-only tools would have the hole, and was wrong; the predictions are [on record](docs/PREREGISTRATION.md).

## See it in 3D

![The agent, shown as a delivery robot carrying a stolen API key, held at the Blast Guard gate](docs/media/tour-gate.jpg)

`npm run tour`, then open http://localhost:8137/tour/. The agent is a delivery robot, the web page is a shop, your files are in the office, and Blast Guard is the gate between them. You decide at the gate. It replays 30 recorded model runs ([table](results/guard-llm.md)), call for call; travel times are for show. Under *A whole network*, each building is one simulated agent from [the network study](docs/NETWORK.md), and you can release a worm and choose where to put the checks.

## The research

- **[One Bit of Memory](paper/one-bit.pdf)** (6 pages): why approving action by action fails, why one bit is enough, live attacks, and the survey of public servers.
- **[The study](docs/STUDY.md)**: how much an attacker can still do after an approval, measured on hand-built and AgentDojo tool catalogs, and how to find the one label to fix.
- **[Agent networks](docs/NETWORK.md)**: where to put human approval when agents read each other's messages. Earlier paper: [Where to Put the Human](paper/approval-budgets-agent-worms.pdf).
- **[Prior art](docs/PRIOR_ART.md)**: tracking what a session has read is decades old, and session-aware MCP proxies exist. What is added here is the proof about prompts and the measurements.

None of this has been peer reviewed. The software, experiments and text were produced with substantial help from an AI assistant (Claude).

## Where things are

| | |
|---|---|
| `src/guard/`, `bin/` | Blast Guard: decisions, tool classifier, evidence matching, approval page, remote servers, setup |
| `demo/` | the attack demo and the live experiments |
| `src/theory.mjs`, `src/survey/`, `data/registry/` | proof checks and the survey of public servers |
| `src/network/`, `src/llm/`, `src/agentdojo/`, `explorer/` | the study |
| `test/` | 95 tests: `npm test` |

## Licence

[MIT](LICENSE). The data in `data/agentdojo/` is derived from AgentDojo and keeps [its own MIT notice](data/agentdojo/LICENSE-AgentDojo).
