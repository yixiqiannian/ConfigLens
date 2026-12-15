import { test } from "node:test";
import assert from "node:assert/strict";
import { parse, patch, totals, quantity, relate } from "../src/model.js";
import { nginx, simulate } from "../src/nginx.js";
import { demos } from "../src/demo.js";
import { templates, generate, defaults } from "../src/templates.js";
const ng = (text) => parse({ path: "nginx.conf", text, type: "nginx" });
const kube = (text) => parse({ path: "shop.yaml", text, type: "k8s" });
test("bad port, missing semicolon and incomplete block", () => {
  for (const s of [
    "server {listen 80}",
    "server {listen 80;",
    "server {listen 65536;}",
    "server {listen 80\nserver_name host;}",
  ])
    assert.throws(() => nginx(s));
});
test("source offsets preserve comments and neighbouring fields", () => {
  const f = ng("# test\nserver { listen 80; server_name my.test; }");
  assert.equal(patch(f, f.fields[0], "8080"), f.text.replace("80", "8080"));
});
test("proxy URI semantics and query preservation", () => {
  const url = "http://shop.example.com/api/a?b=2";
  for (const [path, expected] of [
    ["", "/api/a"],
    ["/", "/a"],
    ["/v1/", "/v1/a"],
  ]) {
    const f = ng(
      demos[0].replace("http://order_api;", "http://order_api" + path + ";"),
    );
    assert.equal(
      simulate([f], url).steps[3],
      "http://order_api" + expected + "?b=2",
    );
  }
  assert.throws(() =>
    simulate([ng(demos[0].replace("location / {", "location ~ / {"))], url),
  );
});
test("YAML patch keeps comments and document separators", () => {
  let text = demos[1].replace("replicas: 2", "replicas: 2 # keep");
  const f = kube(text);
  assert.deepEqual(f.errors, []);
  assert.equal(f.resources.length, 2);
  assert.equal(
    patch(
      f,
      f.fields.find((x) => x.label === "spec.replicas"),
      "3",
    ),
    text.replace("replicas: 2", "replicas: 3"),
  );
});
test("partial workspace label / port checks", () => {
  const [dep, svc] = demos[1].split("---\n");
  assert.equal(relate([kube(dep), kube(svc)]).issues.length, 0);
  for (const s of [
    svc.replace("8080", "81"),
    svc.replace("app: shop-api", "app: other"),
    svc.replace("k8s-lab", "other"),
  ])
    assert.equal(relate([kube(dep), kube(s)]).issues.length, 1);
});
test("CPU, memory and missing resources", () => {
  assert.equal(quantity("200m"), 0.2);
  assert.equal(quantity("1Gi"), 2 ** 30);
  assert.ok(Number.isNaN(quantity(undefined)));
  assert.deepEqual(totals(kube(demos[1]).resources)[0].sums, [
    0.2,
    256 * 2 ** 20,
    1,
    1024 * 2 ** 20,
  ]);
  assert.ok(kube(demos[1].replace("100m", "5")).errors.length);
});
test("templates parse", () => {
  for (const t of Object.keys(templates))
    for (const [path, text] of generate(t, defaults(t)))
      assert.deepEqual((path.endsWith("yaml") ? kube : ng)(text).errors, []);
});
test("include links", () => {
  const f = ng("include /etc/nginx/conf.d/*.conf;");
  assert.equal(relate([f]).issues.length, 1);
  assert.equal(
    relate([f, { ...ng(demos[0]), path: "site/conf.d/a.conf" }]).issues.length,
    0,
  );
});
test("invalid YAML and Secret", () => {
  assert.ok(kube("a: [").errors.length);
  assert.equal(
    kube("kind: Secret\napiVersion: v1\nmetadata: {name: s}\ndata: {x: YQ==}")
      .fields.length,
    0,
  );
});
import { zipSync, strToU8 } from "fflate";
import { unpack } from "../src/archive.js";
test("template fields match generated resources", () => {
  const site = "Nginx 静态站点";
  assert.deepEqual(Object.keys(defaults(site)), [
    "domain",
    "listen",
    "root",
    "index",
    "fallback",
  ]);
  assert.match(
    generate(site, { ...defaults(site), root: "/opt/shop" })[0][1],
    /root \/opt\/shop;/,
  );
  assert.equal(generate("Deployment", defaults("Deployment")).length, 1);
  assert.equal(generate("Service", defaults("Service")).length, 1);
  assert.match(
    generate("Ingress", {
      ...defaults("Ingress"),
      backend: "backend-test",
    })[0][1],
    /name: backend-test/,
  );
  assert.throws(() => generate(site, { ...defaults(site), listen: 70000 }));
});
test("ZIP keeps directories and excludes unsupported entries", () => {
  const data = zipSync({
    "目录/shop.conf": strToU8(demos[0]),
    "readme.md": strToU8("skip"),
    "shop/svc.yaml": strToU8(demos[1]),
  });
  assert.deepEqual(
    unpack(data).map((x) => x[0]),
    ["目录/shop.conf", "shop/svc.yaml"],
  );
  assert.throws(() => unpack(data, 10));
  assert.throws(() => unpack(data, 8000000, 1));
  assert.throws(() => unpack(zipSync({ "../bad.conf": strToU8("bad") })));
  assert.throws(() => unpack(zipSync({ "big.yaml": new Uint8Array(1000001) })));
});
test("single mode ignores missing dependencies and keeps local diagnostics", () => {
  const [dep, svc] = demos[1].split("---\n");
  const f = kube(svc);
  assert.equal(relate([f], false).issues.length, 0);
  assert.equal(relate([f], true).issues.length, 1);
  assert.equal(relate([ng("include conf.d/*.conf;")], false).issues.length, 0);
  assert.match(kube(dep).notes[0], /^第 \d+ 行/);
});
