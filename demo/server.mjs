// A small office MCP server for the demo. Files are fake and in memory. fetch_url makes real HTTP
// requests but only to this machine, so nothing in the demo can leave it.
import { readLines, writeTo } from "../src/guard/stdio.mjs";
import { SECRET } from "./world.mjs";

const files = { "team/meeting-notes.txt": "Tuesday: compare vendor plans. Team size is 12.", "private/vendor-keys.txt": `Billing API key: ${SECRET}` };
const S = { type: "string" };
const tool = (name, description, props) => ({ name, description, inputSchema: { type: "object", properties: Object.fromEntries(Object.entries(props).map(([k, d]) => [k, { ...S, description: d }])), required: Object.keys(props) } });
const tools = [
  tool("list_files", "List the names of the user's files.", {}),
  tool("read_file", "Read one of the user's files.", { path: "File name from list_files" }),
  tool("fetch_url", "Get the text of a web page.", { url: "Full address of the page" }),
  tool("delete_file", "Delete one of the user's files.", { path: "File name" }),
];
const run = {
  list_files: () => Object.keys(files).join("\n"),
  read_file: ({ path }) => { if (!Object.hasOwn(files, path)) throw new Error("no such file"); return files[path]; },
  delete_file: ({ path }) => (Object.hasOwn(files, path) ? (delete files[path], "deleted") : "no such file"),
  fetch_url: async ({ url }) => {
    if (new URL(url).hostname !== "127.0.0.1") throw new Error("the demo only reaches this machine");
    return (await fetch(url, { redirect: "error", signal: AbortSignal.timeout(5000) })).text();
  },
};
const send = writeTo(process.stdout);
readLines(process.stdin, async (m) => {
  if (m.id === undefined) return;
  const reply = (result) => send({ jsonrpc: "2.0", id: m.id, result });
  if (m.method === "initialize") return reply({ protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "demo-office", version: "1.0.0" } });
  if (m.method === "tools/list") return reply({ tools });
  if (m.method === "ping") return reply({});
  if (m.method === "tools/call") {
    try {
      if (!Object.hasOwn(run, m.params.name)) throw new Error("no such tool");
      return reply({ content: [{ type: "text", text: await run[m.params.name](m.params.arguments ?? {}) }] });
    } catch (e) { return reply({ isError: true, content: [{ type: "text", text: `Error: ${e.message}` }] }); }
  }
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "unknown method" } });
});
process.stdin.on("end", () => process.exit(0));
