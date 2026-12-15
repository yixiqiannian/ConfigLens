import { parseAllDocuments, LineCounter, isScalar, isMap, isSeq } from "yaml";
import { nginx, val } from "./nginx.js";
export const kindOf = (path, s) =>
  /\.(ya?ml|json)$/i.test(path) || /^\s*(apiVersion|kind):/m.test(s)
    ? "k8s"
    : "nginx";
const work = [
  "Deployment",
  "StatefulSet",
  "ReplicaSet",
  "DaemonSet",
  "Pod",
  "Job",
  "CronJob",
];
export const pairs = (o) =>
  Object.entries(o || {})
    .map(([k, v]) => k + "=" + v)
    .join(", ");
const matches = (a, b) =>
  a &&
  Object.keys(a).length &&
  Object.entries(a).every(([k, v]) => b?.[k] === v);
export function parse(f) {
  const s = f.text;
  f.errors = [];
  f.notes = [];
  f.resources = [];
  f.ng = null;
  f.fields = [];
  try {
    if (!s.trim()) throw Error("内容为空");
    if (s.length > 1000000) throw Error("单文件超过 1 MB");
    if (f.type === "nginx") {
      const ng = (f.ng = nginx(s));
      f.notes.push(...ng.warnings);
      ng.all.forEach((n) => {
        if (
          n.k === "listen" &&
          /\bssl\b/.test(n.v) &&
          !ng.all.some((x) => x.k === "ssl_certificate")
        )
          f.notes.push("第 " + n.l + " 行 · 未见证书指令，检查继承或引用");
        if (n.k === "proxy_pass" && n.v.endsWith("/"))
          f.notes.push("第 " + n.l + " 行 · 代理地址末尾含 /，请核对路径替换");
        if (n.v && !s.slice(n.from, n.to).includes("#"))
          f.fields.push({
            label: ng.labels.get(n.k) || n.k,
            line: n.l,
            value: s.slice(n.from, n.to).trim(),
            from: n.from,
            to: n.to,
            node: n,
          });
      });
      return f;
    }
    const lc = new LineCounter();
    const docs = parseAllDocuments(s, {
      lineCounter: lc,
      version: "1.2",
      schema: "core",
      uniqueKeys: true,
    });
    for (const doc of docs) {
      if (doc.errors.length) throw doc.errors[0];
      if (!doc.contents) continue;
      const data = doc.toJS({ maxAliasCount: 40 });
      if (!data) continue;
      const entries =
        data.kind === "List"
          ? data.items.map((x, i) => [x, ["items", i]])
          : [[data, []]];
      for (const [d, path] of entries) {
        const k = d.kind,
          m = d.metadata || {},
          p = d.spec || {},
          name = m.name || m.generateName,
          ns = m.namespace || "default";
        if (!d.apiVersion || !k || !name)
          throw Error(
            "请检查 apiVersion、kind、metadata.name。Helm 模板请先渲染",
          );
        const node = doc.getIn(path, true);
        const pod =
          k === "Pod"
            ? p
            : k === "CronJob"
              ? p.jobTemplate?.spec?.template?.spec
              : p.template?.spec;
        const r = {
          k,
          name,
          ns,
          p,
          pod,
          d,
          line: lc.linePos(node.range[0]).line,
          labels: k === "Pod" ? m.labels : p.template?.metadata?.labels,
          fields: [],
          f,
        };
        f.resources.push(r);
        const oldNotes = f.notes.length,
          oldErrors = f.errors.length;
        if (work.includes(k) && !pod?.containers?.length)
          f.errors.push(name + " 缺少 containers");
        if (["Deployment", "StatefulSet", "ReplicaSet"].includes(k)) {
          if (!p.selector) f.errors.push(name + " 缺少 selector");
          if (
            p.replicas != null &&
            (!Number.isInteger(p.replicas) || p.replicas < 0)
          )
            f.errors.push(name + " 副本数应为非负整数");
          if ((p.replicas ?? 1) === 1)
            f.notes.push(name + " 单副本，请确认可用性要求");
        }
        if (
          p.selector?.matchLabels &&
          Object.keys(p.selector.matchLabels).length &&
          !matches(p.selector.matchLabels, r.labels)
        )
          f.errors.push(name + " selector 与 Pod 标签不匹配");
        if (k === "Service")
          for (const port of p.ports || [])
            if (
              !Number.isInteger(port.port) ||
              port.port < 1 ||
              port.port > 65535
            )
              f.errors.push(name + " 服务端口无效");
        for (const c of pod?.containers || []) {
          if (!c.name || !c.image) f.errors.push(name + " 容器缺少名称或镜像");
          if (
            /:latest$/.test(c.image) ||
            !/[:@]/.test(c.image?.split("/").pop())
          )
            f.notes.push(name + " 建议固定镜像版本");
          if (!c.livenessProbe || !c.readinessProbe)
            f.notes.push(name + " · " + c.name + " 缺少存活或就绪探针");
          if (!c.resources?.limits)
            f.notes.push(name + " · " + c.name + " 未声明资源上限");
          for (const key of ["cpu", "memory"]) {
            const a = quantity(c.resources?.requests?.[key]),
              b = quantity(c.resources?.limits?.[key]);
            if (a > b) f.errors.push(name + " " + key + " 请求量超过上限");
          }
          if (
            c.env?.some(
              (x) => x.value && /pass|token|secret|private.key/i.test(x.name),
            )
          )
            f.notes.push(name + " 可能存在明文凭据，建议改用 Secret 引用");
        }
        function walk(n, a = []) {
          if (isMap(n))
            for (const pair of n.items)
              walk(pair.value, a.concat(String(pair.key)));
          else if (isSeq(n)) n.items.forEach((x, i) => walk(x, a.concat(i)));
          else if (
            isScalar(n) &&
            n.range &&
            n.value != null &&
            !n.anchor &&
            !n.tag &&
            !/^BLOCK/.test(n.type)
          ) {
            const [from, to] = n.range,
              line = lc.linePos(from).line;
            const field = {
              label: a.join("."),
              line,
              value: n.value,
              from,
              to,
              style: n.type,
            };
            r.fields.push(field);
            f.fields.push(field);
          }
        }
        if (k !== "Secret") walk(node);
        const locate = (text) => {
          const key = text.includes("副本")
            ? "replicas"
            : text.includes("镜像")
              ? "image"
              : text.includes("selector")
                ? "selector"
                : text.includes("端口")
                  ? "ports"
                  : text.includes("明文")
                    ? "env"
                    : text.includes("上限")
                      ? "resources"
                      : "containers";
          const container = r.fields.find(
            (x) =>
              x.label.includes("containers.") &&
              x.label.endsWith(".name") &&
              text.includes(" · " + x.value + " "),
          );
          const prefix = container?.label.slice(0, -4);
          const line =
            r.fields.find(
              (x) =>
                (!prefix || x.label.startsWith(prefix)) &&
                x.label.split(".").includes(key),
            )?.line ||
            container?.line ||
            r.fields.find((x) => x.label === "metadata.name")?.line ||
            r.line;
          return "第 " + line + " 行 · " + text;
        };
        for (let i = oldNotes; i < f.notes.length; i++)
          f.notes[i] = locate(f.notes[i]);
        for (let i = oldErrors; i < f.errors.length; i++)
          f.errors[i] = locate(f.errors[i]);
      }
    }
    if (!f.resources.length) throw Error("未找到 Kubernetes 资源");
  } catch (e) {
    f.errors.push(e.message);
  }
  return f;
}
export function patch(f, x, v) {
  let value = v;
  if (f.ng) {
    if (!v.trim() || /[;{}\n#]/.test(v)) throw Error("复杂指令请直接编辑源码");
    value = " " + v.trim();
  } else if (typeof x.value === "number") {
    if (!v.trim() || !Number.isFinite(Number(v))) throw Error("需要数字");
    value = String(Number(v));
  } else if (typeof x.value === "boolean") {
    if (!["true", "false"].includes(v)) throw Error("请输入 true 或 false");
    value = v;
  } else value = JSON.stringify(v);
  const text = f.text.slice(0, x.from) + value + f.text.slice(x.to);
  const t = parse({ ...f, text });
  if (t.errors.length) throw Error(t.errors.join("；"));
  return text;
}
export function quantity(v) {
  if (v == null) return NaN;
  const m = String(v).match(/^([0-9]+(?:\.[0-9]+)?)([a-zA-Z]*)$/);
  if (!m) return NaN;
  return (
    +m[1] *
    ({
      "": 1,
      n: 1e-9,
      u: 1e-6,
      m: 0.001,
      k: 1e3,
      K: 1e3,
      M: 1e6,
      G: 1e9,
      T: 1e12,
      Ki: 1024,
      Mi: 2 ** 20,
      Gi: 2 ** 30,
      Ti: 2 ** 40,
    }[m[2]] ?? NaN)
  );
}
export function totals(rs) {
  return rs
    .filter((r) =>
      ["Pod", "Deployment", "StatefulSet", "ReplicaSet"].includes(r.k),
    )
    .map((r) => {
      const count = r.p.replicas ?? 1;
      const sums = ["requests", "limits"].flatMap((t) =>
        ["cpu", "memory"].map((key) =>
          r.pod.containers.reduce(
            (n, c) => n + quantity(c.resources?.[t]?.[key]) * count,
            0,
          ),
        ),
      );
      return { r, count, sums };
    });
}
export function relate(files, linked = true) {
  const rs = files.flatMap((f) => f.resources),
    routes = [],
    issues = [],
    pools = files.flatMap((f) => f.ng?.ups || []);
  const add = (f, line, chain, err) => {
    routes.push({ f, line, chain });
    if (err) issues.push({ f, line, msg: err });
  };
  const seen = new Map();
  for (const f of files)
    for (const server of f.ng?.servers || []) {
      const domains = server.b
        .filter((n) => n.k === "server_name")
        .flatMap((n) => n.v.split(/\s+/));
      const listens = server.b
        .filter((n) => n.k === "listen")
        .map((n) => n.v.split(/\s/)[0]);
      for (const domain of domains)
        for (const listen of listens.length ? listens : ["80"]) {
          const key = domain.toLowerCase() + " · " + listen;
          if (seen.has(key))
            issues.push({
              f,
              line: server.l,
              msg:
                "重复域名与监听地址 " +
                key +
                "，请与 " +
                seen.get(key) +
                " 核对",
            });
          seen.set(key, f.path);
        }
    }
  const svc = rs.filter((r) => r.k === "Service");
  for (const r of rs) {
    if (linked && r.k === "Service" && r.p.selector) {
      const targets = rs.filter(
        (t) => t.ns === r.ns && t.pod && matches(r.p.selector, t.labels),
      );
      if (!targets.length)
        add(
          r.f,
          r.fields.find((x) => x.label.startsWith("spec.selector."))?.line ||
            r.line,
          [r.name, "未匹配 Pod"],
          r.name + " 在导入范围内找不到匹配的 Pod 标签",
        );
      for (const t of targets)
        for (const p of r.p.ports || []) {
          const dest = p.targetPort ?? p.port,
            ports = t.pod.containers.flatMap((c) => c.ports || []);
          const ok = ports.some(
            (x) =>
              (x.name === dest || x.containerPort === dest) &&
              (x.protocol || "TCP") === (p.protocol || "TCP"),
          );
          add(
            r.f,
            r.fields.find(
              (x) =>
                x.label ===
                "spec.ports." + r.p.ports.indexOf(p) + ".targetPort",
            )?.line || r.line,
            [r.ns + "/" + r.name, p.port + " → " + dest, t.k + " / " + t.name],
            ok
              ? null
              : r.name +
                  " 目标端口 " +
                  dest +
                  " 未在 " +
                  t.name +
                  " 声明，请确认实际监听",
          );
        }
    }
    if (r.k === "Ingress")
      for (const rule of r.p.rules || [])
        for (const path of rule.http?.paths || []) {
          const s = path.backend?.service;
          if (!s) continue;
          const target = svc.find((t) => t.ns === r.ns && t.name === s.name);
          const port = s.port?.number ?? s.port?.name;
          add(
            r.f,
            r.line,
            [(rule.host || "*") + (path.path || "/"), s.name + ":" + port],
            !linked ||
              target?.p.ports?.some((x) => x.port === port || x.name === port)
              ? null
              : r.name + " 未匹配到服务和端口 " + s.name + ":" + port,
          );
        }
    for (const c of r.pod?.containers || [])
      for (const e of c.env || []) {
        for (const [key, kind] of [
          ["secretKeyRef", "Secret"],
          ["configMapKeyRef", "ConfigMap"],
        ]) {
          const ref = e.valueFrom?.[key];
          if (linked && ref)
            add(
              r.f,
              r.line,
              [r.name, kind + " / " + ref.name],
              rs.some(
                (t) => t.ns === r.ns && t.name === ref.name && t.k === kind,
              )
                ? null
                : r.name + " 引用未导入的 " + ref.name,
            );
        }
      }
  }
  for (const f of files)
    if (f.ng) {
      for (const n of f.ng.all.filter((n) => n.k === "include")) {
        const pattern = n.v
          .replace(/^\/etc\/nginx\//, "")
          .split("*")
          .map((x) => x.replace(/[.*+?^$()|[\]\\]/g, "\\$&"))
          .join("[^/]*");
        const hits = files.filter((g) =>
          new RegExp("(^|/)" + pattern + "$").test(g.path),
        );
        if (linked && !hits.length)
          issues.push({ f, line: n.l, msg: "未导入引用 " + n.v });
        hits.forEach((g) => add(f, n.l, ["include", g.path]));
      }
      for (const s of f.ng.servers) {
        const h = val(s, "server_name") || "默认主机";
        for (const l of s.b.filter((n) => n.k === "location")) {
          const target =
            val(l, "proxy_pass") ||
            val(l, "root") ||
            val(l, "return") ||
            "其他规则";
          const host = target.match(/^https?:\/\/([^/:]+)/)?.[1];
          const pool = pools.find((p) => p.v === host);
          const back =
            pool?.b.filter((x) => x.k === "server").map((x) => x.v) || [];
          const service = svc.filter(
            (r) =>
              host === r.name ||
              host === r.name + "." + r.ns ||
              host === r.name + "." + r.ns + ".svc.cluster.local",
          );
          add(f, l.l, [
            h,
            l.v,
            target,
            ...(back.length ? [back.join(" / ")] : []),
            ...(service.length === 1
              ? ["可能关联 Service · " + service[0].ns + "/" + service[0].name]
              : []),
          ]);
        }
      }
    }
  return { rs, routes, issues };
}
