// Networkless sidecar. No environment credentials or host configuration mounts.
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
const execute = promisify(execFile);
const socketPath = "/ipc/check.sock";
await rm(socketPath, { force: true });
let running = false;
createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/check" || running) {
    res.writeHead(503);
    return res.end("校验器忙，请稍后重试");
  }
  running = true;
  let dir;
  try {
    let text = "";
    req.setEncoding("utf8");
    for await (const part of req) {
      text += part;
      if (text.length > 1000000) throw Error("输入超过限制");
    }
    dir = await mkdtemp("/tmp/configlens-");
    const file = dir + "/nginx.conf";
    await writeFile(file, text, { mode: 0o600 });
    const result = await execute("nginx", ["-t", "-e", "stderr", "-c", file], {
      timeout: 8000,
      killSignal: "SIGKILL",
      maxBuffer: 65536,
    });
    res.end(result.stderr || "检查通过");
  } catch (e) {
    res.writeHead(422);
    res.end((e.stderr || e.message).slice(0, 4096));
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
    running = false;
  }
}).listen(socketPath);
