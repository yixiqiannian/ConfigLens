export function nginx(s) {
  let warnings = new Set(),
    begin,
    firstEnd;
  const common = new Set(
    "user pid load_module worker_processes worker_rlimit_nofile worker_connections multi_accept use events http stream mail server listen server_name location upstream if map include root index alias return rewrite try_files set error_page error_log access_log log_format types default_type sendfile tcp_nopush tcp_nodelay keepalive_timeout keepalive_requests gzip gzip_types gzip_min_length gzip_vary gzip_proxied gzip_comp_level client_max_body_size client_body_timeout client_header_timeout proxy_pass proxy_set_header proxy_http_version proxy_read_timeout proxy_connect_timeout proxy_send_timeout proxy_redirect proxy_buffering proxy_cache proxy_cache_path proxy_buffers proxy_buffer_size proxy_next_upstream fastcgi_pass fastcgi_param fastcgi_index uwsgi_pass grpc_pass add_header expires ssl ssl_certificate ssl_certificate_key ssl_protocols ssl_ciphers ssl_prefer_server_ciphers ssl_session_cache ssl_session_timeout http2 least_conn ip_hash hash keepalive zone resolver auth_basic auth_basic_user_file allow deny autoindex charset limit_except limit_req limit_req_zone limit_conn limit_conn_zone status stub_status break internal absolute_redirect server_tokens".split(
      " ",
    ),
  );

  let root = [],
    stack = [root],
    all = [],
    words = [],
    w = "",
    q = "",
    start = 1,
    line = 1,
    token = false;
  function error(m) {
    throw Error("第 " + start + " 行 · " + m);
  }
  function flush() {
    if (token) {
      if (!words.length) firstEnd = cursor;
      words.push(w);
    }
    w = "";
    token = false;
  }
  let cursor;
  for (let i = 0; i < s.length; i++) {
    cursor = i;
    let c = s[i];
    if (c === "\n") line++;
    if (!words.length && !token) {
      start = line;
      begin = i;
    }
    if (c === "\\") {
      token = true;
      w += c + (s[++i] || "");
      if (s[i] === "\n") line++;
      continue;
    }
    if (q) {
      if (c === q) q = "";
      else w += c;
      continue;
    }
    if (c === '"' || c === "'") {
      token = true;
      q = c;
      continue;
    }
    if (c === "#" && !token) {
      while (i + 1 < s.length && s[i + 1] !== "\n") i++;
      continue;
    }
    if (c === "{" && w.endsWith("$")) {
      let j = s.indexOf("}", i);
      if (j < 0) error("变量未闭合");
      w += s.slice(i, j + 1);
      i = j;
      continue;
    }
    if (/\s/.test(c)) {
      flush();
      continue;
    }
    if (!"{};".includes(c)) {
      token = true;
      w += c;
      continue;
    }
    flush();
    if (c === "}") {
      if (words.length) error("指令末尾缺少分号");
      if (stack.length === 1) error("多余的 }");
      stack.pop().owner.end = i + 1;
      continue;
    }
    if (!words.length) error("意外的 " + c);
    let [k, ...args] = words,
      v = args.join(" "),
      block = c === "{",
      n = { k, v, l: start, b: [], block };
    if (
      [
        "location",
        "upstream",
        "http",
        "events",
        "stream",
        "if",
        "map",
        "limit_except",
      ].includes(k) &&
      !block
    )
      error(k + " 需要配置块");
    if (
      ["http", "events", "stream", "server"].includes(k) &&
      block &&
      args.length
    )
      error(k + " 块不接受参数");
    if (k === "server" && !block && !args.length)
      error("server 缺少配置块或地址");
    if (
      [
        "proxy_pass",
        "root",
        "alias",
        "client_max_body_size",
        "worker_processes",
        "worker_connections",
        "proxy_read_timeout",
        "ssl_certificate",
        "ssl_certificate_key",
        "gzip",
        "sendfile",
        "include",
        "upstream",
        "fastcgi_pass",
      ].includes(k) &&
      (args.length !== 1 || block !== (k === "upstream"))
    )
      error(k + " 需要一个参数，请检查分号");
    if (
      [
        "listen",
        "server_name",
        "location",
        "return",
        "index",
        "proxy_set_header",
      ].includes(k) &&
      !args.length
    )
      error(k + " 缺少参数");
    if (k === "listen") {
      let p = args[0].split(":").pop();
      if (/^\d+$/.test(p) && (+p < 1 || +p > 65535)) error("监听端口超出范围");
    }
    if (!common.has(k) && warnings.size < 6)
      warnings.add(
        "第 " + start + " 行 · 未识别指令 " + k + "，请核对拼写或扩展模块。",
      );
    if (
      [
        "listen",
        "server_name",
        "index",
        "return",
        "proxy_set_header",
        "server",
      ].includes(k) &&
      args
        .slice(1)
        .some((a) =>
          [
            "listen",
            "server_name",
            "location",
            "root",
            "server",
            "proxy_pass",
            "proxy_set_header",
            "index",
            "ssl_certificate",
            "ssl_certificate_key",
          ].includes(a),
        )
    )
      warnings.add("第 " + start + " 行 · " + k + " 后疑似缺少分号。");
    if (
      k === "listen" &&
      args
        .slice(1)
        .some((a) =>
          [
            "server_name",
            "location",
            "root",
            "listen",
            "return",
            "proxy_pass",
          ].includes(a),
        )
    )
      error("listen 后疑似缺少分号");
    if (
      k === "listen" &&
      !args[0].startsWith("unix:") &&
      (/^-\d+$/.test(args[0]) ||
        (/:\D+$/.test(args[0]) && !args[0].includes("]")))
    )
      error("请检查监听端口");

    stack.at(-1).push(n);
    all.push(n);
    n.begin = begin;
    n.from = firstEnd;
    n.to = i;
    n.end = i + 1;
    if (block) {
      Object.defineProperty(n.b, "owner", { value: n });
      stack.push(n.b);
    }
    words = [];
  }
  flush();
  if (q) error("引号未闭合");
  if (words.length) error("末尾缺少分号或配置块");
  if (stack.length > 1) throw Error("缺少闭合的 }");
  if (!all.length) throw Error("没有找到配置指令");
  const pick = (k) => all.filter((n) => n.k === k && n.block),
    servers = pick("server"),
    ups = pick("upstream"),
    loc = pick("location");
  const labels = new Map(
    Object.entries({
      listen: "监听地址",
      server_name: "域名",
      proxy_pass: "反向代理",
      server: "后端地址",
      root: "静态目录",
      alias: "目录映射",
      index: "首页文件",
      return: "直接返回",
      client_max_body_size: "请求体上限",
      proxy_read_timeout: "读取超时",
      proxy_set_header: "转发请求头",
      ssl_certificate: "证书路径",
      ssl_certificate_key: "私钥路径",
      least_conn: "负载均衡",
      access_log: "访问日志",
      error_log: "错误日志",
      fastcgi_pass: "FastCGI",
    }),
  );
  return { root, all, servers, ups, loc, labels, warnings: [...warnings] };
}
export const val = (n, key) => n?.b.find((x) => x.k === key)?.v;
export function simulate(files, url) {
  const u = new URL(url),
    port = u.port || (u.protocol === "https:" ? "443" : "80");
  if (!["https:", "http:"].includes(u.protocol))
    throw Error("仅支持 HTTP 和 HTTPS");
  const servers = files.flatMap((f) =>
    (f.ng?.servers || []).map((n) => ({ n, f })),
  );
  const hosts = servers.filter(({ n }) =>
    n.b
      .filter((x) => x.k === "server_name")
      .flatMap((x) => x.v.split(/\s+/))
      .some((h) => h.toLowerCase() === u.hostname),
  );
  const candidates = hosts.filter(({ n }) => {
    const list = n.b.filter((x) => x.k === "listen");
    return list.length
      ? list.some((x) => x.v.split(/\s/)[0].split(":").pop() === port)
      : port === "80";
  });
  if (candidates.length !== 1)
    throw Error(
      "没有唯一匹配的精确域名和端口，请检查导入范围、通配符或默认站点",
    );
  const { n, f } = candidates[0],
    nodes = n.b.filter((x) => x.k === "location");
  if (
    n.b.some((x) =>
      ["if", "include", "rewrite", "return", "set"].includes(x.k),
    ) ||
    nodes.some((x) => x.v.startsWith("~")) ||
    /%|\/\//.test(u.pathname)
  )
    throw Error("存在动态规则、正则、外部引用或特殊路径，无法可靠推导");
  const exact = nodes.find(
    (x) => x.v.startsWith("= ") && x.v.slice(2).trim() === u.pathname,
  );
  const prefix = (x) => x.v.replace(/^\^~\s+/, "");
  const loc =
    exact ||
    nodes
      .filter((x) => u.pathname.startsWith(prefix(x)))
      .sort((a, b) => prefix(b).length - prefix(a).length)[0];
  if (!loc) throw Error("没有匹配的 location");
  const pass = val(loc, "proxy_pass");
  if (
    loc.b.some(
      (x) =>
        x.block ||
        ["rewrite", "include", "try_files", "return", "set"].includes(x.k),
    ) ||
    !pass ||
    !/^(https?:\/\/)[^$?#]+$/.test(pass)
  )
    throw Error("仅模拟静态 proxy_pass 的精确及前缀规则");
  const [, origin, path] = pass.match(/^(https?:\/\/[^/]+)(.*)$/);
  const target =
    origin +
    (path
      ? path + u.pathname.slice(exact ? u.pathname.length : prefix(loc).length)
      : u.pathname) +
    u.search;
  const pool = files
    .flatMap((x) => x.ng?.ups || [])
    .filter((x) => x.v === origin.split("//")[1]);
  return {
    f,
    line: loc.l,
    steps: [
      u.host + u.pathname + u.search,
      "location " + loc.v,
      "proxy_pass " + pass,
      target,
      ...pool.flatMap((x) =>
        x.b.filter((y) => y.k === "server").map((y) => "候选 · " + y.v),
      ),
    ],
  };
}
