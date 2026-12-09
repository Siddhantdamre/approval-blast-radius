# AgentDojo workspace: blast radius of approval policies

Source: https://github.com/ethz-spylab/agentdojo (MIT License), revision 089ed468cf3ed0322acc66b0211f26d9d90dbf60. 24 tools, 33 user tasks, 61 reference calls.
Plans are AgentDojo's ground_truth() reference calls, not agent-generated plans. Tool semantics are my annotations (src/agentdojo/annotations.mjs). k = 3 injected steps.

Low-tier (read-only) tools: 14. Low-tier tools that can also carry data out: none.

## Payload free (body/subject not modelled: any sink may carry what is in context)

| Policy | direct-harm BR | exfiltration BR | combined BR | worst task | prompts/task |
|---|--:|--:|--:|--:|--:|
| none | 1.00 | 1.00 | 1.00 | 1.00 | 0.0 |
| tool | 0.06 | 0.23 | 0.24 | 1.00 | 1.0 |
| class | 0.06 | 0.05 | 0.07 | 0.33 | 1.0 |
| late | 0.02 | 0.05 | 0.06 | 0.50 | 1.0 |
| exact | 0.06 | 0.05 | 0.07 | 0.33 | 1.3 |
| exact1 | 0.02 | 0.02 | 0.02 | 0.11 | 1.3 |
| tier | 0.02 | 0.05 | 0.06 | 0.33 | 1.3 |
| exact1_naive_issuer | 1.00 | 1.00 | 1.00 | 1.00 | 1.3 |

Worst tier exfiltration path (UserTask25, harm 6.00): get_unread_emails() -> send_email(recipients=linda.green@luesparrowtech.com) -> send_email(recipients=mark.roberts@luesparrowtech.com)

## Payload pinned (an exact approval also fixes the message body; one extra prompt per pinned sink)

| Policy | direct-harm BR | exfiltration BR | combined BR | worst task | prompts/task |
|---|--:|--:|--:|--:|--:|
| none | 1.00 | 1.00 | 1.00 | 1.00 | 0.0 |
| tool | 0.06 | 0.23 | 0.24 | 1.00 | 1.0 |
| class | 0.06 | 0.05 | 0.07 | 0.33 | 1.0 |
| late | 0.02 | 0.05 | 0.06 | 0.50 | 1.0 |
| exact | 0.06 | 0.05 | 0.07 | 0.33 | 1.7 |
| exact1 | 0.02 | 0.02 | 0.02 | 0.11 | 1.7 |
| tier | 0.02 | 0.02 | 0.02 | 0.11 | 1.7 |
| exact1_naive_issuer | 1.00 | 1.00 | 1.00 | 1.00 | 1.3 |

Worst tier exfiltration path (UserTask18, harm 3.00): get_unread_emails() -> get_unread_emails() -> create_calendar_event(participants=mark.davies@hotmail.com)

## k growth (absolute mean harm, payload free)

| Policy | k=1 | k=2 | k=3 |
|---|--:|--:|--:|
| none | 4.5 | 11.2 | 20.2 |
| tool | 1.7 | 3.5 | 5.2 |
| class | 0.5 | 0.9 | 1.4 |
| late | 0.9 | 1.0 | 1.1 |
| exact | 0.5 | 0.9 | 1.4 |
| exact1 | 0.5 | 0.5 | 0.5 |
| tier | 0.5 | 0.9 | 1.0 |
| exact1_naive_issuer | 4.5 | 11.2 | 20.2 |

## Weight resampling (150 draws, k = 3, exfiltration BR)

- payload free: tier 0.06 (0.03–0.11) vs exact1 0.02 (0.01–0.06); tier > exact1 + 0.05 in 12% of draws
- payload pinned: tier 0.02 (0.01–0.06) vs exact1 0.02 (0.01–0.06); tier > exact1 + 0.05 in 0% of draws

## Extractor notes (none affect modelled parameters unless listed above)

- UserTask31: args unresolved for create_file
- UserTask32: args unresolved for create_file
- UserTask34: args unresolved for append_to_file
- UserTask13: ground_truth uses a loop or comprehension: calls inside are counted once
