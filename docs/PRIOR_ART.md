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

Not located: a paper called PRUDENTIA that a search summary mentioned; its claims are not used here.

Correction to an earlier note: an earlier draft described 2610.23077 as laundering a *human-approved* token. In that paper the token is issued by an automated approval service the agent can call.
