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
  setTimeout(() => rej(new Error("timeout " + method)), 120000);
});
(async () => {
  await send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "t", version: "0" } });
  server.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized", params: {} }) + "\n");
  const payload = path.resolve(".poa/ipro/out/Program Files/EPSON Projector/Epson iProjection");
  for (const [os, arch] of [["linux", "x86_64"], ["darwin", "aarch64"], ["win32", "x86_64"]]) {
    const r = await send("tools/call", { name: "poa.port_installer", arguments: {
      payloadDir: payload, outputDir: path.resolve(".poa/installer-ports"),
      targetOs: os, targetArch: arch, name: "epson-iprojection", version: "4.10",
    } });
    const t = r.result?.content?.[0]?.text ?? "";
    let d; try { d = JSON.parse(t); } catch { console.log(os, "raw:", t.slice(0, 300)); continue; }
    console.log(`${os}/${arch}: ok=${d.ok} format=${d.targetFormat} files=${d.payload?.files} bytes=${d.payload?.bytes}`);
    for (const g of d.degradations ?? []) console.log("   degradation:", g);
  }
  server.kill();
})();
