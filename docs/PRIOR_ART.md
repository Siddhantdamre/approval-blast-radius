# Prior art checked (2026-12-09)

Method: web-search summaries plus the abstracts of six arXiv papers and the full text of one (2610.23077). One paper (2609.15906) could not be read: its PDF fetched as unreadable binary. "Not found" means not found in this search.

| Work | Relevance | Does it define a reachable-authority metric or vary approval granularity? |
|---|---|---|
| Design Patterns for Securing LLM Agents, arXiv 2506.08837 | plan-then-execute; source of the attack model used here | no |
| CaMeL (2503.18813), FIDES (2505.23643), Progent (2504.11703), ACE | enforcement of capabilities, information flow, privilege | no (they report attack success and utility) |
| AuthGraph, arXiv 2605.26497 | authorization graph from user intent; parameter-source checks | no (abstract) |
| AgentRedBench, arXiv 2606.02240 | 215 under-specified-authorization scenarios; attack success rate | no (abstract) |
| Optimizing Agent Planning for Security and Autonomy, arXiv 2602.11416 | an "autonomy" metric: fraction of consequential actions run without human approval while staying secure | no; adjacent, granularity unclear from the abstract |
| SoK: Trust-Authorization Mismatch, arXiv 2512.06914 | uses "blast radius" as permission-graph reachability | reachability framing, no approval-granularity sweep found |
| GuardedAct, arXiv 2609.11264 | blast-radius formula for infrastructure remediation | different domain |
| When Approval Becomes Execution, arXiv 2610.23077 | an agent obtains a token from an automated approval service and replays it as `authorized_by`; 8 of 9 reruns completed the protected operation; no defenses evaluated; tuple C=(u,p,r,a,d,q) described but not scored; the token comes from an automated service, not a human decision | no; it explicitly calls for testing context-bound approval |
| IETF drafts (agent action receipts, intent tokens) | signed or intent-bound receipts and tokens | formats, not a reach metric |

## For the guard (checked 2026-12-23, search summaries only)

| Work | What it already does | What blast-guard does differently |
|---|---|---|
| Open Edison | proxy that tracks private data, untrusted content and outward calls in a session, and asks the user | the basic idea is the same |
| SAMOS (Brown, 2026) | session-level information-flow policy at an MCP gateway | blast-guard infers labels from tool definitions instead of relying on annotations |
| mcp-scan / Snyk toxic flow analysis | finds risky tool combinations, and has a runtime proxy | the scan here uses the reachability model from this study |
| mcp-context-protector (Trail of Bits) | wrapper that pins server configuration | the lock file does the same job |

So a session-aware MCP proxy is **not** a new idea. What this repo adds is a measurement of that policy against others on a public benchmark.

## For the one-bit paper (checked 2026-12-23)

Abstracts read for all; the pages marked * were read further, partly through a page summariser.

| Work | What it already does | What is different here |
|---|---|---|
| High-water mark (ADEPT-50, 1969), Chinese Wall (1989), security automata (2000) | the mechanism: a label that rises with what was read, and rules that watch a run | counting how often a person must be asked |
| Silent Egress, arXiv 2602.22450 | URL leak on the same Qwen2.5 7B, probability 0.89 in 480 runs; splitting the secret beats simple filters | our no-guard runs replicate it on a small scale; we compare approval rules |
| Parasites in the Toolchain*, arXiv 2509.06572 | 12,230 tools on 1,360 servers; ordinary tools combine into leaks | we measure what the read-only label lets through; it reports no annotation counts in what we read |
| APPA*, arXiv 2607.24625 | session labels at a tool gateway, with recovery | no proof of fewest prompts found |
| Optimizing Agent Planning for Security and Autonomy* (the PRUDENTIA paper), arXiv 2602.11416 | measures and lowers human approvals | measured, not proven minimal |
| Agents Rule of Two* (Meta), lethal trifecta (Willison) | the risky combination, and supervision when all three parts are present | which calls to ask about, and how many |
| MCP blog on tool annotations*, 2026-03-16 | says risk is a property of the session; mentions the idea of requiring approval once tainted | gives no usage counts; we measured them |

Correction to an earlier note: an earlier draft described 2610.23077 as laundering a *human-approved* token. In that paper the token is issued by an automated approval service the agent can call.
