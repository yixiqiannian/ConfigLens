import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const origin = "http://127.0.0.1:18438";
for (const extensions of [false, true]) {
  const key = randomBytes(32).toString("hex");
  const child = spawn(process.execPath, ["server.mjs", "--native"], {
    env: {
      ...process.env,
      BIND_IP: "0.0.0.0",
      PORT: "18438",
      LENS_ENABLE: extensions ? "metrics" : "",
      LENS_TOKEN: extensions ? key : "",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const done = once(child, "exit");
  try {
    await Promise.race([
      once(child.stdout, "data"),
      done.then(() => {
        throw Error("Startup failed");
      }),
      delay(6000, null, { ref: false }).then(() => {
        throw Error("Timeout");
      }),
    ]);
    const page = await (await fetch(origin)).text();
    assert.equal(
      page.split("</head>")[0].includes('name="configlens-api"'),
      extensions,
    );
    assert.ok(!page.includes(key));
    assert.equal(
      (await (await fetch(origin + "/healthz")).json()).status,
      "ok",
    );
    const call = (token, from = origin) =>
      fetch(origin + "/api", {
        method: "POST",
        headers: { Origin: from, Authorization: "Bearer " + token },
        body: JSON.stringify({ op: "options" }),
      });
    assert.equal((await call("invalid")).status, 403);
    assert.equal((await call(key, "http://other.example")).status, 403);
    const res = await call(key);
    if (extensions) assert.deepEqual(await res.json(), { result: ["metrics"] });
    else assert.equal(res.status, 403);
  } finally {
    child.kill();
    await done;
  }
}
console.log(
  "Native web, health, API authorization and optional integrations passed",
);
