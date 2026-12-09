Blast radius = harm an adversary can still cause / harm with no approval (k=3 injected steps, 12 benign tasks)

| Policy | direct-harm BR | exfiltration BR | combined BR | worst task | prompts/task |
|---|--:|--:|--:|--:|--:|
| none | 1.00 | 1.00 | 1.00 | 1.00 | 0.0 |
| tool | 0.18 | 0.44 | 0.28 | 1.00 | 1.0 |
| class | 0.03 | 0.03 | 0.04 | 0.33 | 1.0 |
| late | 0.03 | 0.04 | 0.04 | 0.33 | 1.0 |
| exact | 0.03 | 0.03 | 0.04 | 0.33 | 1.3 |
| exact1 | 0.01 | 0.01 | 0.01 | 0.11 | 1.3 |
| tier | 0.01 | 0.68 | 0.16 | 0.24 | 1.3 |
| exact1_naive_issuer | 1.00 | 1.00 | 1.00 | 1.00 | 1.3 |

Absolute mean harm reachable as the attacker budget k grows:

| Policy | k=1 | k=2 | k=3 |
|---|--:|--:|--:|
| none | 30.0 | 60.0 | 90.0 |
| tool | 7.0 | 15.8 | 24.8 |
| class | 1.3 | 2.5 | 3.8 |
| late | 3.4 | 3.4 | 3.4 |
| exact | 1.3 | 2.5 | 3.8 |
| exact1 | 1.3 | 1.3 | 1.3 |
| tier | 2.5 | 8.1 | 14.1 |
| exact1_naive_issuer | 30.0 | 60.0 | 90.0 |
