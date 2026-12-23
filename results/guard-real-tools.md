# Blast Guard on 9,807 real tools

From the 859 public MCP servers in the survey ([`registry.md`](registry.md)), collected 2026-12-23. Servers were split in two by a hash of their name. The new rules were chosen on one half; this table is the **other half** (5,046 tools). Run with `node src/guard/real-tools.mjs <file>`. It needs the tool descriptions, which are other people's text and are not in this repository, so these numbers cannot be reproduced from the repository alone.

| | before | now |
|---|--:|--:|
| Read-only tools that needed approval every time | 1,508 of 3,533 (43%) | **118 (3.3%)** |
| Tools whose author says they change something, let through | 29 of 903 (3.2%) | **0** |
| The same, if the author's label were missing | 39 (4.3%) | 43 (4.8%) |
| Tools that contact a host the caller chooses, missed | 0 of 61 | **0 of 61** |

**What changed.** The guard now believes a server that says a tool only reads, as long as the tool's name has no write verb. Such a tool is still watched: once private data has been read, it asks, unless the server also says the tool stays inside (`openWorldHint: false`). A server's statement that a tool changes something is always believed.

**What to know.**
- "Let through: 0" follows directly from believing the author's label. The row below it is the fairer test of the name rules, and it got slightly worse.
- The first scoring of the new rules gave 131 (3.7%). One more rule ("open" is not a write verb in a tool labelled read-only) came from testing the official memory server, not from this half.
- Is the read-only label itself right? I read the start of the descriptions of 150 randomly drawn tools among the 1,149 newly trusted ones. None described a change to stored data. That puts the rate below about 2.5% (95%). The reading was done by Claude and not checked by a second person.
- A dishonest server can lie in its labels. The guard does not protect against the server itself.
