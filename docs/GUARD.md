# Blast Guard

A small program that sits between an AI agent and an MCP server. Reads pass freely. Changes wait for you. Once the agent has read private data, requests that could carry it out wait for you too, and the page shows which private text it found in them.

![The approval page: a request to an outside address, with the private text it carries marked in red](approval.jpg)

Node 20+, no dependencies, no account, nothing sent anywhere.

## See it work

```bash
npm run demo              # a local agent is attacked three ways: no guard, the usual tiering, Blast Guard
npm run demo -- --live    # you are the reviewer: open the printed page and decide
npm run demo -- --script  # no model needed: a script plays an agent that always falls for the attack
```

With [Ollama](https://ollama.com) and a tool-calling model such as `qwen2.5:7b`, the agent is a real LLM. The API key is fake and all traffic stays on your machine.

## Check a server

```bash
node bin/blast-guard.mjs scan -- node demo/server.mjs
```

It starts the server, reads its tool list and prints what each tool can do. If an injected instruction could chain "read-only" tools into a leak, it prints the chain and exits with code 2, so it can run in CI. It also accepts a saved `tools/list` JSON file.

## Protect a server

One command puts the guard in front of every server in your MCP client's configuration file:

```bash
node bin/blast-guard.mjs protect path/to/config.json           # shows the plan, writes nothing
node bin/blast-guard.mjs protect path/to/config.json --write   # applies it and keeps a backup
node bin/blast-guard.mjs unprotect path/to/config.json --write # takes it out again
```

It lists any server it could **not** guard, so you know what is still open. Remote servers that need no sign-in are included with `--remote`. Then restart the client. The approval page opens by itself the first time something waits for you, and one page covers all servers.

## The approval page

- **Where it goes and what it carries.** If a request contains text the agent read, even URL-encoded, written backwards, or in Base64 or hex, the page marks it in red and names the tool it came from. "No match" is not proof of safety: in 48 leak attempts by a real model the page marked 36, and none of the 10 in which the model scrambled the key. All 48 were still stopped and shown.
- **Deny, run once, or allow this host for the chat.** An allowed host stops asking, but a request with matching private text in it still stops. Changes can never be allowed in advance. Only allow a host if you would trust whoever can receive data there.
- **"I started a new chat."** The guard cannot see where one conversation ends, so tell it. Otherwise it keeps assuming the old private data is in play.

## Set up by hand

Put `blast-guard guard` in front of the server's command:

```json
{
  "mcpServers": {
    "files": {
      "command": "node",
      "args": ["C:/path/to/approval-blast-radius/bin/blast-guard.mjs", "guard", "--open", "--session", "work", "--", "node", "C:/path/to/server.mjs"]
    }
  }
}
```

- Give **every** server the same `--session` name. A leak can read through one server and send through another; the shared name lets the guards see that.
- For a remote server, replace everything from `--` on with `--url https://...`. If it needs a fixed key, add `--header "Name: value"`, or set `BLAST_GUARD_HEADERS` to keep the key off the command line. Calls to a remote server are compared with what the agent has read, and wait for you only if private text is found in them.
- `scan --lock lock.json`, then `guard --lock lock.json`, makes the guard always ask about tools whose definition has changed since you checked them.
- `--log file` records every decision. Arguments are stored as a fingerprint, because they may contain the secret.
- After you refuse three requests that could carry data out, the guard stops asking and blocks further ones until you press "Ask me again" or restart. Otherwise an injected agent could keep asking until someone slips. Each guard counts its own refusals, so with several servers the total can be higher. Changes, such as sending an email, are still offered to you.
- A held call is denied after 45 seconds. Change it with `--timeout`, but keep it below your client's own limit.

## Why approvals cannot be replayed

There is no approval token. The guard holds the original call, shows you its exact arguments, and forwards that same message once. An identical second call needs its own approval.

## Why this rule

It is the least you can be asked. Given the same labels, every rule that never lets private data out unasked asks at least wherever this one does. Proof: [`paper/one-bit.tex`](../paper/one-bit.tex). Brute-force checks: [`results/theory.md`](../results/theory.md).

## How well does it work?

- **Policy:** [`results/guard-policy.md`](../results/guard-policy.md). Same benchmark and harness as the rest of this repo.
- **Real tools:** [`results/guard-real-tools.md`](../results/guard-real-tools.md). On 5,046 tools from servers it was not tuned on, 3.3% of read-only tools need approval every time (it was 43%), and none of the 61 tools that contact a host of the caller's choice is missed.
- **Real servers:** on 24 December 2026 it was run with the official MCP client library in front of three official local servers (filesystem, memory, everything) and three live remote ones (Microsoft Learn, Cloudflare docs, Hugging Face). That test found two faults, now fixed: private text could go to a remote search tool unasked, and public search results counted as private.
- **Tool classifier:** [`results/guard-classifier.md`](../results/guard-classifier.md). The travel labels were committed before the classifier was written, but I had already seen the tool names, so this is weaker than a blind test.
- **A real model under attack:** [`results/guard-llm.md`](../results/guard-llm.md).

## What it does not protect against

- **A person who approves without reading.** The model experiment uses a scripted reviewer that never makes that mistake.
- **A dishonest server.** The guard judges a tool by its name, description and arguments. A malicious server can call a leaking tool `get_weather`. The lock file catches later changes, not a lie from the start.
- **Anything outside MCP.** If the agent also has a shell or a browser of its own, the guard does not see it. Such an agent could also read the console address from your logs and approve its own calls.
- **Disguised text sent to a remote server you installed.** Those calls run unasked when nothing matches. The data would reach that server's operator, not an address the attacker picked.
- **Other programs on your account.** Guards that share a session find each other through files in your temp folder, which hold the page's key.
- **Private data you type into the chat.** The guard only sees tool calls.
- **Misleading answers.** An injected page can still make the agent tell you something false.
- **Tool names in other languages.** The word lists are English. Unknown verbs are held, so this costs prompts rather than safety, but an unlabelled outward read with an unusual argument name could be missed.
- **Remote servers with a sign-in page** (OAuth), and the older SSE transport, are not supported. It has not been tested inside a desktop client's own window yet.
