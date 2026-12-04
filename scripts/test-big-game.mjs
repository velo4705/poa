import { spawn } from "node:child_process";
import path from "node:path";
const server = spawn(process.execPath, [path.resolve("dist/server.js")], { cwd: process.cwd() });
let buf = ""; const pending = new Map(); let id = 0;
server.stdout.on("data", (d) => {
  buf += d.toString(); let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    try { const m = JSON.parse(line); if (m.id !== undefined && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } } catch { /* noise */ }
  }
});
server.stderr.on("data", () => {});
const send = (method, params) => new Promise((res, rej) => {
  const mid = ++id; pending.set(mid, res);
  server.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: mid, method, params }) + "\n");
  setTimeout(() => rej(new Error("timeout " + method)), 600000);
});
const call = async (name, args) => {
  const r = await send("tools/call", { name, arguments: args });
  const t = r.result?.content?.[0]?.text ?? "";
  try { return JSON.parse(t); } catch { return { raw: t }; }
};
(async () => {
  await send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "big-game", version: "0" } });
  server.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized", params: {} }) + "\n");
  const src = path.resolve(".poa/big-game/veloren-src");
  const scale = await call("poa.scale_check", { input: src });
  console.log("SCALE:", scale.sizeLabel, "|", scale.scaleNote);
  console.log("HOST:", scale.host.cpus, "cpus,", scale.host.totalRamBytes, "bytes RAM;", "noSizeCap:", scale.noSizeCap);
  const matrix = await call("poa.port_matrix", { input: src });
  console.log("MANIFEST:", JSON.stringify(matrix.manifestSummary));
  for (const r of matrix.rows ?? []) console.log(`  ${r.target.padEnd(22)} → ${r.strategy.padEnd(18)} ${r.fidelityTier.padEnd(18)} gaps=${r.discrepancyCount}`);
  console.log("MATRIX RULE:", matrix.rule);
  server.kill();
})();
