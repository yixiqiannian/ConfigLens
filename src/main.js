import CodeMirror from "codemirror";
import "codemirror/lib/codemirror.css";
import "codemirror/theme/material-darker.css";
import "codemirror/mode/nginx/nginx";
import "codemirror/mode/yaml/yaml";
import "codemirror/addon/dialog/dialog";
import "codemirror/addon/dialog/dialog.css";
import "codemirror/addon/search/searchcursor";
import "codemirror/addon/search/search";
import "codemirror/addon/fold/foldcode";
import "codemirror/addon/fold/foldgutter";
import "codemirror/addon/fold/foldgutter.css";
import "codemirror/addon/fold/brace-fold";
import "codemirror/addon/fold/indent-fold";
import "./style.css";
import { zipSync, strToU8 } from "fflate";
import { diffLines } from "diff";
import { unpack, supported } from "./archive.js";
import { templates, generate } from "./templates.js";
import { demos } from "./demo.js";
import { simulate, val } from "./nginx.js";
import { parse, patch, kindOf, relate, totals } from "./model.js";
const $ = (id) => document.getElementById(id),
  esc = (x) =>
    String(x ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
const cm = CodeMirror.fromTextArea($("src"), {
  theme: "material-darker",
  lineNumbers: true,
  tabSize: 2,
  indentUnit: 2,
  foldGutter: true,
  gutters: ["CodeMirror-linenumbers", "CodeMirror-foldgutter"],
  extraKeys: {
    "Ctrl-S": () => review(),
    "Cmd-S": () => review(),
    Tab: (c) => c.execCommand("insertSoftTab"),
  },
});
const tools = [
  "配置编辑",
  "关联拓扑",
  "请求模拟",
  "配置审计",
  "资源统计",
  "文件对比",
  "版本历史",
];
let files = [],
  active,
  tab = 0,
  changing = false,
  timer,
  url = "http://shop.example.com/api/orders?id=10",
  busy = false;
const projects = [{ name: "默认项目", linked: false }];
let project = projects[0];
const scope = () => (project.linked ? files : [active]);
const analysis = () =>
  relate(
    scope().filter((x) => !x.errors.length),
    project.linked,
  );
function refreshProjects() {
  $("project").innerHTML = projects
    .map(
      (p, i) =>
        `<option value="${i}" ${p === project ? "selected" : ""}>${esc(p.name)}</option>`,
    )
    .join("");
}
function switchProject(p) {
  if (busy) {
    refreshProjects();
    return;
  }
  if (active) active.doc = cm.getDoc();
  project.files = files;
  project.active = active;
  project = p;
  active = null;
  files = p.files || [create("untitled.conf", "")];
  $("search").value = "";
  refreshProjects();
  choose(p.active || files[0]);
}
$("project").onchange = () => switchProject(projects[+$("project").value]);
$("newProject").onclick = () => {
  modal(
    "新建项目",
    '<form id="projectForm"><label>项目名称<input required maxlength="48" id="projectName" placeholder="例如 shop-pre"></label><p>项目保存在本次浏览器会话中。关闭前请导出 ZIP。新项目默认只分析当前文件。</p><button class="primary">创建项目</button></form>',
  );
  $("projectName").focus();
  $("projectForm").onsubmit = (e) => {
    e.preventDefault();
    const name = $("projectName").value.trim();
    if (!name || projects.some((p) => p.name === name))
      return notice("请填写不重复的项目名称");
    const p = { name, linked: false };
    projects.push(p);
    $("modal").close();
    switchProject(p);
  };
};
for (const id of ["single", "linked"])
  $(id).onclick = () => {
    project.linked = id === "linked";
    draw();
    $("view").scrollTop = 0;
  };
$("moon").onclick = () =>
  modal(
    "微信公众号 · Moon杂选",
    `<div class="follow"><img width="258" height="258" src="${$("qr").src}" alt="Moon杂选"><h3>Moon杂选</h3><p>微信扫一扫，关注运维实践与工具分享</p></div>`,
  );
refreshProjects();
const dirty = (f) => f.text !== f.base;
function notice(msg) {
  if ($("modal").open) {
    $("notice").textContent = msg;
    return;
  }
  clearTimeout(timer);
  $("toast").textContent = msg;
  $("toast").hidden = false;
  timer = setTimeout(() => ($("toast").hidden = true), 4800);
}
function modal(title, html) {
  $("heading").textContent = title;
  $("content").innerHTML = '<div id="notice" class="bad"></div>' + html;
  $("modal").showModal();
}
$("close").onclick = () => $("modal").close();
$("theme").onclick = () => document.body.classList.toggle("dark");
function create(path, raw, handle = null, sample = false) {
  let text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  return parse({
    path,
    raw,
    text,
    base: text,
    type: kindOf(path, text),
    handle,
    sample,
    history: [],
  });
}
function list() {
  const q = $("search").value.toLowerCase();
  $("files").innerHTML = files
    .map((f, i) =>
      f.path.toLowerCase().includes(q)
        ? `<button class="${f === active ? "on" : ""}" data-file="${i}">${dirty(f) ? "● " : ""}${esc(f.path)}<small>${f.type === "nginx" ? "Nginx" : "Kubernetes"} · ${f.errors.length ? "有错误" : f.sample ? "示例" : f.handle ? "原文件" : "副本"}</small></button>`
        : "",
    )
    .join("");
}
$("search").oninput = list;
function choose(f, line) {
  if (busy || !f) return;
  if (active) active.doc = cm.getDoc();
  active = f;
  changing = true;
  cm.swapDoc(
    f.doc || new CodeMirror.Doc(f.text, f.type === "nginx" ? "nginx" : "yaml"),
  );
  changing = false;
  tab = 0;
  $("view").scrollTop = 0;
  draw();
  cm.refresh();
  if (line) jump(line);
}
function jump(line) {
  cm.focus();
  line = Math.min(Math.max(1, line), cm.lineCount());
  cm.setSelection(
    { line: line - 1, ch: 0 },
    { line: line - 1, ch: cm.getLine(line - 1).length },
  );
  cm.scrollIntoView({ line: line - 1, ch: 0 }, 90);
}
function edit(text) {
  if (!active || busy) return;
  cm.replaceRange(
    text,
    { line: 0, ch: 0 },
    { line: cm.lastLine(), ch: cm.getLine(cm.lastLine()).length },
  );
}
cm.on("change", () => {
  if (changing || !active) return;
  active.text = cm.getValue();
  parse(active);
  draw();
});
cm.on("cursorActivity", () => {
  if (active)
    $("foot").textContent =
      `第 ${cm.getCursor().line + 1} 行　UTF-8　Ctrl + F 搜索　Ctrl + S 保存`;
});
$("undo").onclick = () => cm.undo();
function reset(sample) {
  if (
    busy ||
    (files.some(dirty) && !confirm("工作区有未保存的修改，确认清空？"))
  )
    return;
  project.linked = sample;
  files = sample
    ? [
        create("shop.conf", demos[0], null, true),
        ...demos[1]
          .split("---\n")
          .map((s, i) => create(i ? "svc.yaml" : "deploy.yaml", s, null, true)),
      ]
    : [create("untitled.conf", "")];
  active = null;
  choose(files[0]);
}
$("clear").onclick = () => reset(false);
$("sample").onclick = () => reset(true);
const stats = (items) =>
  '<div class="stats">' +
  items
    .map(([n, k]) => `<div><strong>${esc(n)}</strong><small>${k}</small></div>`)
    .join("") +
  "</div>";
const msg = (t, c = "warn") => `<div class="msg ${c}">${esc(t)}</div>`;
const link = (f, line, t) =>
  `<button class="link" data-file="${files.indexOf(f)}" data-line="${line}">${esc(t)}</button>`;
const names = {
  name: "名称",
  namespace: "命名空间",
  replicas: "副本数",
  image: "镜像",
  containerPort: "容器端口",
  port: "服务端口",
  targetPort: "目标端口",
  memory: "内存",
  cpu: "CPU",
  host: "域名",
  path: "路径",
  type: "类型",
};
function field(x) {
  const f = active,
    i = f.fields.indexOf(x),
    key = x.label.split(".").pop();
  if (
    !f.ng &&
    (/\.env\.\d+\.value$/.test(x.label) ||
      /password|token|secret|private.key/i.test(x.label))
  )
    return (
      '<div class="field">敏感或环境字段<span>请在源码区核对</span>' +
      link(f, x.line, "L" + x.line) +
      "</div>"
    );
  return `<div class="field"><label for="v${i}">${esc(f.ng ? x.label : names[key] || key)}<small>${esc(f.ng ? x.node.k : x.label)}</small></label><input id="v${i}" data-index="${i}" aria-label="${esc(x.label)}" value="${esc(x.value)}">${link(f, x.line, "L" + x.line)}</div>`;
}
function forms(f) {
  if (f.errors.length) return f.errors.map((e) => msg(e, "bad")).join("");
  let body =
    '<p class="muted">修改字段后按 Enter 或移开焦点同步源码。点击行号定位。</p>';
  if (f.ng) {
    const ng = f.ng;
    function group(n) {
      const x = f.fields.find((x) => x.node === n);
      if (!n.block)
        return x ? field(x) : `<p>${link(f, n.l, n.k + " " + n.v)}</p>`;
      const i = ng.all.indexOf(n);
      return `<details open><summary>${esc(n.k + " · " + (val(n, "server_name") || n.v || "配置块"))}</summary>${x ? field(x) : ""}${n.b.map(group).join("")}<div class="row">${["upstream", "server"].includes(n.k) ? `<button class="link" data-add="${i}">＋ ${n.k === "server" ? "路径规则" : "后端节点"}</button>` : ""}${n.k === "location" ? `<button class="link" data-remove="${i}">移除路径</button>` : ""}</div></details>`;
    }
    return (
      stats([
        [ng.servers.length, "虚拟主机"],
        [ng.loc.length, "路径规则"],
        [ng.ups.length, "上游组"],
      ]) +
      body +
      ng.root.map(group).join("")
    );
  }
  return (
    stats([
      [f.resources.length, "资源"],
      [
        f.resources.reduce((n, r) => n + (r.pod?.containers?.length || 0), 0),
        "容器定义",
      ],
      [f.resources.filter((r) => r.k === "Service").length, "服务"],
    ]) +
    body +
    f.resources
      .map(
        (r) =>
          `<details open><summary>${esc(r.k + " · " + r.name + " / " + r.ns)}</summary>${r.k === "Secret" ? "<p>敏感内容仅在源码区可见</p>" : r.fields.map(field).join("")}</details>`,
      )
      .join("")
  );
}
function flow(f, line, steps) {
  return (
    '<div class="flow">' +
    steps.map((t) => link(f, line, t)).join("<span>→</span>") +
    "</div>"
  );
}
function table(headers, rows) {
  return (
    "<table><thead><tr>" +
    headers.map((h) => "<th>" + esc(h) + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (r) =>
          "<tr>" + r.map((v) => "<td>" + esc(v) + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</tbody></table>"
  );
}
function capacity(rs) {
  const rows = totals(rs),
    sum = rows.reduce((a, x) => a.map((v, i) => v + x.sums[i]), [0, 0, 0, 0]);
  const fmt = (s) =>
    s.map((v, i) =>
      !Number.isFinite(v)
        ? "未完整声明"
        : +(v / (i % 2 ? 2 ** 20 : 1)).toFixed(4) + (i % 2 ? " Mi" : " 核"),
    );
  return (
    "<p>按 Pod、Deployment、ReplicaSet、StatefulSet 的期望副本和普通容器计算。未去重控制器，不含初始化容器、调度开销和实时用量。</p>" +
    table(
      ["工作负载", "副本", "CPU 请求", "内存请求", "CPU 上限", "内存上限"],
      [
        ...rows.map(({ r, count, sums }) => [
          r.ns + "/" + r.name,
          count,
          ...fmt(sums),
        ]),
        ["合计", rows.reduce((s, r) => s + r.count, 0), ...fmt(sum)],
      ],
    ) +
    '<h3>节点容量试算</h3><div class="row">节点数 <input id="nodes" type="number" min="1" value="3">每台可分配 CPU 核 <input id="cpu" type="number" value="4">内存 Gi <input id="mem" type="number" value="8"><button id="calc">估算请求占比</button></div><div id="rate"></div>'
  );
}
function diff(a, b) {
  if (a === b) return msg("内容一致", "ok");
  const pieces = diffLines(a, b, { timeout: 500, maxEditLength: 4500 });
  return pieces
    ? pieces
        .map(
          (x) =>
            `<pre class="${x.added ? "add" : x.removed ? "del" : ""}">${esc(x.value.replace(/^./gm, (m) => (x.added ? "+ " : x.removed ? "− " : "  ") + m))}</pre>`,
        )
        .join("")
    : msg("差异过大，请使用外部工具进行对比");
}
function compare() {
  const picks = ["a", "b", "c"]
    .map(
      (k, i) =>
        `<select id="${k}"><option value="">${i === 2 ? "不选择第三份" : "当前文件保存前"}</option>${files.map((f, j) => `<option value="${j}" ${i === 1 && f === active ? "selected" : ""}>${esc(f.path)}</option>`).join("")}</select>`,
    )
    .join("");
  return `<div class="row">${picks}<button id="compare">对比</button></div><div id="result">${diff(active.base, active.text)}</div>`;
}
function compareNow() {
  const selected = ["a", "b", "c"]
    .map((k) =>
      $(k).value !== ""
        ? files[+$(k).value]
        : k === "c"
          ? null
          : create(active.path, active.base),
    )
    .filter(Boolean);
  const maps = selected.map((f) => {
    let entries = new Map(),
      count = new Map();
    for (const x of f.fields) {
      const n = (count.get(x.label) || 0) + 1;
      count.set(x.label, n);
      entries.set(x.label + " #" + n, String(x.value));
    }
    return entries;
  });
  const rows = [...new Set(maps.flatMap((m) => [...m.keys()]))]
    .map((k) => [k, ...maps.map((m) => m.get(k) ?? "—")])
    .filter((r) => new Set(r.slice(1)).size > 1);
  $("result").innerHTML =
    "<h3>字段差异</h3><p>同名字段按出现次序对齐。顺序变化或复杂结构请核对源码。</p>" +
    table(["字段", ...selected.map((x) => x.path)], rows) +
    "<h3>前两份源码差异</h3>" +
    diff(selected[0].text, selected[1].text);
}
function draw() {
  list();
  $("single").className = project.linked ? "" : "on";
  $("linked").className = project.linked ? "on" : "";
  $("scopeHelp").textContent = project.linked
    ? "分析本项目内的配置关系"
    : "只分析当前文件，不跨文件检查";
  const range = scope();
  const f = active,
    { rs, routes, issues } = analysis();
  const errors = range.flatMap((x) =>
    x.errors.map((t) => ({ f: x, msg: t, error: true })),
  );
  const notes = range
    .flatMap((x) => x.notes.map((t) => ({ f: x, msg: t })))
    .concat(issues);
  $("tools").innerHTML = tools
    .map(
      (t, i) =>
        `<button class="${tab === i ? "on" : ""}" data-tab="${i}">${t}${i === 3 ? " · " + (errors.length + notes.length) : ""}</button>`,
    )
    .join("");
  $("name").textContent = f.path + (dirty(f) ? "　● 已修改" : "");
  $("save").disabled = busy || !!f.errors.length;
  $("foot").textContent =
    "第 " +
    (cm.getCursor().line + 1) +
    " 行　UTF-8　Ctrl + F 搜索　Ctrl + S 保存";
  $("studio").className = tab ? "wide" : "";
  $("title").textContent = tab
    ? tools[tab]
    : f.type === "nginx"
      ? "Nginx 配置"
      : "Kubernetes 配置";
  $("health").className =
    "tag " + (errors.length ? "bad" : notes.length ? "warn" : "ok");
  $("health").textContent = errors.length
    ? errors.length + " 项错误"
    : notes.length
      ? notes.length + " 项提醒"
      : "基础检查通过";
  let html;
  if (!tab && !f.text && !dirty(f)) {
    html =
      '<div class="welcome"><h3>添加第一份配置</h3><p>将单个文件、ZIP 或目录拖入页面。配置在浏览器中读取，无需上传到服务器。</p><button class="primary" id="importFirst">上传文件 / ZIP</button></div>';
    $("health").textContent = "等待导入";
    $("health").className = "tag";
  } else if (!tab)
    html =
      forms(f) +
      '<p class="muted">仅静态检查，上线前请使用实际版本和环境验证。</p>';
  if (tab === 1)
    html =
      "<p>点击任一节点定位规则来源。连线按已导入的声明推导，未查询运行状态。请分开导入不同环境。</p>" +
      routes.map((x) => flow(x.f, x.line, x.chain)).join("") +
      (routes.length ? "" : msg("没有找到可展示的转发关系"));
  if (tab === 2)
    html = `<div class="row"><input class="fill" id="url" value="${esc(url)}"><button class="primary" id="simulate">模拟转发</button></div><p>仅推导精确域名与静态代理路径，不发送网络请求。候选节点不代表实际调度结果。</p><div id="trace"></div>`;
  if (tab === 3)
    html =
      stats([
        [range.length, "文件"],
        [errors.length, "错误"],
        [notes.length, "待核对"],
      ]) +
      errors
        .concat(notes)
        .map((x) => {
          const line =
            x.line || Number(x.msg.match(/(?:第\s*|at line )(\d+)/)?.[1] || 1);
          return `<button class="auditItem ${x.error ? "bad" : "warn"}" data-file="${files.indexOf(x.f)}" data-line="${line}"><strong>${esc(x.f.path)} · L${line}　↗</strong><span>${esc(x.msg)}</span></button>`;
        })
        .join("") +
      "<p>范围限已导入文件。检查不覆盖完整语法、证书、实时端点或准入策略。</p>";
  if (tab === 4) html = capacity(rs);
  if (tab === 5) html = compare();
  if (tab === 6)
    html =
      "<p>当前文件 · " +
      esc(f.path) +
      '。仅保留本次会话最近 10 次保存前的快照，关闭页面即清除。恢复后仍需手动保存。</p><button id="revert">还原至最近一次保存</button>' +
      f.history
        .map(
          (x, i) =>
            `<h3>${esc(x.time)} <button data-restore="${i}">恢复此版本</button></h3>${diff(f.text, x.text)}`,
        )
        .join("");
  $("view").innerHTML = html;
  if ($("importFirst")) $("importFirst").onclick = () => $("open").click();
  if (tab === 4)
    $("calc").onclick = () => {
      const rows = totals(rs);
      $("rate").textContent = [0, 1]
        .map((i) => {
          let amount = rows.reduce((a, r) => a + r.sums[i], 0),
            total =
              +$("nodes").value *
              (i ? +$("mem").value * 2 ** 30 : +$("cpu").value);
          return (
            (i ? "内存 " : "CPU ") +
            (total > 0 && rows.length && Number.isFinite(amount)
              ? ((100 * amount) / total).toFixed(1) + "%"
              : "无法估算")
          );
        })
        .join("　");
    };
  if (tab === 2)
    $("simulate").onclick = () => {
      url = $("url").value;
      try {
        const x = simulate(
          scope().filter((f) => !f.errors.length),
          url,
        );
        $("trace").innerHTML = flow(x.f, x.line, x.steps);
      } catch (e) {
        $("trace").innerHTML = msg(e.message);
      }
    };
  if (tab === 5) $("compare").onclick = compareNow;
  if (tab === 6)
    $("revert").onclick = () => {
      edit(f.base);
      choose(f);
    };
}
$("view").onchange = (e) => {
  const i = e.target.dataset.index;
  if (i == null) return;
  try {
    edit(patch(active, active.fields[i], e.target.value));
  } catch (err) {
    notice(err.message);
    draw();
  }
};
$("view").onkeydown = (e) => {
  if (e.key === "Enter" && e.target.dataset.index != null) e.target.blur();
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || busy) return;
  const d = b.dataset;
  if (d.file != null) choose(files[d.file], +d.line);
  if (d.tab != null) {
    tab = +d.tab;
    draw();
    $("view").scrollTop = 0;
    cm.refresh();
  }
  if (d.restore != null) {
    edit(active.history[d.restore].text);
    choose(active);
  }
  if (d.remove != null && confirm("移除此 location 块？可通过撤销恢复。")) {
    const n = active.ng.all[d.remove];
    edit(active.text.slice(0, n.begin) + active.text.slice(n.end));
  }
  if (d.add != null) {
    const n = active.ng.all[d.add],
      s = active.text;
    const v = prompt(
      n.k === "server" ? "输入路径" : "输入后端地址",
      n.k === "server" ? "/new/" : "127.0.0.1:8080",
    );
    if (!v || /[;{}\s#]/.test(v)) return;
    const body =
      n.k === "server"
        ? "location " +
          v +
          " {\n        proxy_pass http://127.0.0.1:8080;\n    }"
        : "server " + v + ";";
    edit(s.slice(0, n.end - 1) + "\n    " + body + "\n" + s.slice(n.end - 1));
  }
});
function append(batch) {
  if (!batch.length || busy) return;
  if (files.every((f) => (f.sample || !f.text) && !dirty(f))) {
    if (files.some((f) => f.sample)) project.linked = false;
    files = [];
  }
  for (const f of batch) {
    let n = 1,
      orig = f.path;
    while (files.some((x) => x.path === f.path))
      f.path = "copy-" + n++ + "/" + orig;
    files.push(f);
  }
  $("search").value = "";
  choose(batch[0]);
}

async function read(file) {
  if (file.size > 1000000) throw Error("超过 1 MB");
  const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    await file.arrayBuffer(),
  );
  if (raw.includes("\0")) throw Error("不是文本");
  return raw;
}
async function collect(list, owner = project) {
  const batch = [],
    errors = [];
  let size = 0;
  for (const [path, file, h] of list) {
    if (/\.zip$/i.test(path)) {
      try {
        if (file.size > 10000000) throw Error("压缩包超过 10 MB");
        const configs = unpack(
          new Uint8Array(await file.arrayBuffer()),
          8000000 - size,
          150 - batch.length,
        );
        for (const [p, text, n] of configs) {
          batch.push(create(p, text));
          size += n;
        }
      } catch (e) {
        errors.push(path + " · ZIP 读取失败 " + e.message);
      }
      continue;
    }
    if (batch.length >= 150 || size + file.size > 8000000) {
      errors.push("达到 150 个文件或 8 MB 限制");
      break;
    }
    try {
      batch.push(create(path, await read(file), h));
      size += file.size;
    } catch (e) {
      errors.push(path + " " + e.message);
    }
  }
  if (owner !== project || busy)
    return notice("工作区已切换或正忙，请重新导入");
  append(batch);
  if (errors.length) notice("已跳过 " + errors.join("，").slice(0, 160));
  else if (!batch.length) notice("没有找到配置文件");
  else
    notice(
      "已导入 " +
        batch.length +
        " 份配置 · " +
        (project.linked ? "项目关联" : "单文件模式"),
    );
}
async function walk(h, list, prefix = "") {
  if (list.length >= 151) return;
  if (h.kind === "file") {
    if (!prefix || supported(h.name))
      list.push([prefix + h.name, await h.getFile(), h]);
    return;
  }
  for await (const item of h.values())
    if (
      !item.name.startsWith(".") &&
      !["node_modules", "vendor"].includes(item.name)
    )
      await walk(item, list, prefix + h.name + "/");
}
async function openHandles(handles) {
  const owner = project;
  const list = [];
  for (const h of handles) await walk(h, list);
  await collect(list, owner);
}
for (const [btn, id] of [
  ["open", "picker"],
  ["folder", "dir"],
]) {
  $(btn).onclick = async () => {
    try {
      if (btn === "open" && window.showOpenFilePicker)
        await openHandles(await showOpenFilePicker({ multiple: true }));
      else if (btn === "folder" && window.showDirectoryPicker)
        await openHandles([await showDirectoryPicker()]);
      else $(id).click();
    } catch (e) {
      if (e.name !== "AbortError") $(id).click();
    }
  };
  $(id).onchange = (e) => {
    collect(
      [...e.target.files]
        .filter((f) => id === "picker" || supported(f.name))
        .map((f) => [f.webkitRelativePath || f.name, f, null]),
    );
    e.target.value = "";
  };
}
window.ondragover = (e) => {
  e.preventDefault();
  document.body.classList.add("drag");
};
window.ondragleave = (e) => {
  if (!e.relatedTarget) document.body.classList.remove("drag");
};
window.ondrop = async (e) => {
  e.preventDefault();
  document.body.classList.remove("drag");
  if ($("modal").open || busy) return;
  const fallback = [...e.dataTransfer.files];
  try {
    const pending = [...e.dataTransfer.items]
      .filter((x) => x.kind === "file")
      .map((x) => x.getAsFileSystemHandle?.());
    const hs = await Promise.all(pending);
    if (hs.length && hs.every(Boolean)) return await openHandles(hs);
  } catch (e) {
    notice(e.message);
  }
  await collect(fallback.map((f) => [f.name, f, null]));
};
function output(f) {
  return (
    (f.raw.startsWith("\uFEFF") ? "\uFEFF" : "") +
    (f.raw.includes("\r\n") ? f.text.replaceAll("\n", "\r\n") : f.text)
  );
}
function download(data, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data]));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$("download").onclick = () =>
  download(output(active), active.path.split("/").pop());
$("zip").onclick = () => {
  const entries = Object.create(null);
  for (const f of files) entries[f.path] = strToU8(output(f));
  download(zipSync(entries), project.name + ".zip");
};
function review() {
  const f = active;
  if (busy || f.errors.length || $("modal").open) return;
  modal(
    "保存前检查 · " + f.path,
    `<div class="row"><button class="primary" id="write">${f.handle ? "确认覆盖原文件" : window.showSaveFilePicker ? "另存为" : "下载副本"}</button><button id="backup">下载原始备份</button></div><p>绿色为新增，红色为删除。仅保存当前文件。静态检查不保证部署成功。</p>${diff(f.base, f.text)}`,
  );
  $("backup").onclick = () => download(f.raw, f.path.split("/").pop() + ".bak");
  $("write").onclick = async () => {
    busy = true;
    cm.setOption("readOnly", true);
    $("write").disabled = true;
    try {
      const s = output(f);
      if (!f.handle && !window.showSaveFilePicker) {
        download(s, f.path.split("/").pop());
        $("modal").close();
        return;
      }
      const h =
        f.handle ||
        (await showSaveFilePicker({ suggestedName: f.path.split("/").pop() }));
      if (f.handle) {
        if ((await h.requestPermission({ mode: "readwrite" })) !== "granted")
          throw Error("没有写入权限，可下载副本");
        if ((await read(await h.getFile())) !== f.raw)
          throw Error("磁盘内容已改变，已停止覆盖。请下载副本并重新打开文件。");
      }
      const w = await h.createWritable();
      await w.write(s);
      await w.close();
      f.history.unshift({ time: new Date().toLocaleString(), text: f.base });
      f.history.length = Math.min(10, f.history.length);
      if (!f.handle && !files.some((x) => x !== f && x.path === h.name))
        f.path = h.name;
      f.raw = s;
      f.base = f.text;
      f.handle = h;
      f.sample = false;
      $("modal").close();
      notice("已写入 " + h.name);
    } catch (e) {
      if (e.name !== "AbortError") notice(e.message);
    } finally {
      busy = false;
      cm.setOption("readOnly", false);
      $("write").disabled = false;
      draw();
    }
  };
}
$("save").onclick = review;
$("template").onclick = () => {
  modal(
    "新建配置",
    `<form id="create"><label>模板<select id="type" name="t">${Object.keys(
      templates,
    )
      .map((t) => `<option>${esc(t)}</option>`)
      .join(
        "",
      )}</select></label><div id="params"></div><button class="primary">生成到当前项目</button></form>`,
  );
  function render() {
    $("params").innerHTML = templates[$("type").value]
      .map(([key, label, v, type]) => {
        const input = Array.isArray(type)
          ? `<select name="${key}">${type.map((x) => `<option>${esc(x)}</option>`).join("")}</select>`
          : type === "textarea"
            ? `<textarea name="${key}" rows="4" required>${esc(v)}</textarea>`
            : `<input name="${key}" required value="${esc(v)}" ${type ? `type="number" step="1" min="${type === "count" ? 0 : 1}" max="${type === "port" ? 65535 : 2147483647}"` : ""}>`;
        return `<label>${label}${input}</label>`;
      })
      .join("");
  }
  $("type").onchange = render;
  render();
  $("create").onsubmit = (e) => {
    e.preventDefault();
    try {
      const v = Object.fromEntries(new FormData(e.target));
      const batch = generate(v.t, v).map(([path, s]) => ({
        ...create(path, s),
        base: "",
        raw: "",
      }));
      $("modal").close();
      append(batch);
    } catch (err) {
      notice(err.message);
    }
  };
};
window.onbeforeunload = (e) => {
  if (
    projects.some((p) => (p === project ? files : p.files || []).some(dirty))
  ) {
    e.preventDefault();
    e.returnValue = "";
  }
};
reset(true);
let key =
  location.origin === "http://127.0.0.1:8787" ? location.hash.slice(1) : "";
if (document.querySelector('meta[name="configlens-api"]')) {
  const request = async (op, text = "") => {
    const r = await fetch("/api", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ op, text }),
    });
    if (r.status === 403) {
      key = "";
      throw Error("令牌无效或访问来源不匹配，请重新连接");
    }
    const data = await r.json();
    if (data.error) throw Error(data.error);
    return data.result;
  };
  const labels = {
    nginx: "Docker · nginx -t",
    helm: "渲染固定 Helm Chart",
    kube: "K8s 服务端试运行",
    gitlab: "读取 GitLab 文件",
    metrics: "查询 Prometheus",
    ai: "AI 解读审计摘要",
  };
  const btn = document.createElement("button");
  btn.textContent = "扩展工具";
  $("template").before(btn);
  btn.onclick = async () => {
    try {
      if (!key) {
        modal(
          "连接服务器扩展",
          '<p>输入管理员提供的扩展令牌，仅在当前页面内存中使用。HTTP 明文连接请仅在可信网络使用。</p><form id="auth"><input id="token" type="password" placeholder="扩展令牌" autocomplete="off" required><button class="primary">连接</button></form>',
        );
        $("auth").onsubmit = (e) => {
          e.preventDefault();
          key = $("token").value.trim();
          $("token").value = "";
          $("modal").close();
          btn.click();
        };
        return;
      }
      const opts = await request("options");
      modal(
        "服务器扩展",
        `<p>仅显示已授权的服务。Helm 与 GitLab 从后端预设位置读取，不会使用编辑区的修改。</p><div class="row" id="actions">${opts.map((k) => `<button data-op="${k}">${labels[k]}</button>`).join("") || "尚未配置 LENS_ENABLE"}</div><pre id="log"></pre>`,
      );
      $("actions").onclick = async (e) => {
        const op = e.target.dataset.op;
        if (!op) return;
        let payload = "";
        if (op === "nginx" || op === "kube") {
          if ((op === "nginx") !== (active.type === "nginx"))
            return notice("请先选择对应类型的文件");
          if (
            !confirm(
              op === "kube"
                ? "将当前文件全文发给后端预设的集群进行服务端试运行，可能含敏感数据。继续？"
                : "将当前完整主配置发送给后端隔离容器检查，不包含其他文件。继续？",
            )
          )
            return;
          payload = active.text;
        }
        if (op === "ai") {
          const summary = [
            ...active.errors,
            ...active.notes,
            ...analysis()
              .issues.filter((i) => i.f === active)
              .map((i) => i.msg),
          ].join("\n");
          if (!summary) return notice("当前没有审计提示");
          payload = prompt(
            "以下内容会发往配置的模型服务，请检查并删除敏感内容后确认",
            summary.replaceAll("\n", " | "),
          );
          if (!payload) return;
        }
        const log = $("log");
        log.textContent = "处理中…";
        e.target.disabled = true;
        try {
          const result = await request(op, payload);
          if (!log.isConnected || !$("modal").open) return;
          if (["helm", "gitlab"].includes(op)) {
            $("modal").close();
            append([
              create(
                op === "helm"
                  ? "rendered.yaml"
                  : kindOf("", result) === "k8s"
                    ? "gitlab.yaml"
                    : "gitlab.conf",
                result,
              ),
            ]);
          } else log.textContent = result;
        } catch (err) {
          log.textContent = err.message;
        } finally {
          e.target.disabled = false;
        }
      };
    } catch (err) {
      notice(err.message);
    }
  };
}
