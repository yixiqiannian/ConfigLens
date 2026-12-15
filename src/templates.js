import { stringify } from "yaml";

const name = ["name", "资源名称", "shop-api"],
  ns = ["namespace", "命名空间", "default"];
const port = (key, title, value) => [key, title, value, "port"];
const app = [
  name,
  ns,
  ["image", "容器镜像", "example.com/shop:v1"],
  port("container", "容器端口", 8080),
  ["replicas", "副本数量", 2, "count"],
  ["cpu", "CPU 上限", "500m"],
  ["memory", "内存上限", "512Mi"],
];
const service = [
  ["type", "服务类型", "ClusterIP", ["ClusterIP", "NodePort", "LoadBalancer"]],
  port("servicePort", "服务端口", 80),
];
const site = [
  ["domain", "站点域名", "shop.example.com"],
  port("listen", "监听端口", 80),
];
export const templates = {
  "Deployment + Service": [...app, ...service],
  Deployment: app,
  Service: [
    name,
    ns,
    ["selector", "选择器 app", "shop-api"],
    ...service,
    port("target", "目标端口", 8080),
  ],
  Ingress: [
    ["name", "入口名称", "shop-ingress"],
    ns,
    ["domain", "入口域名", "shop.example.com"],
    ["path", "匹配路径", "/"],
    ["backend", "后端服务", "shop-api"],
    port("servicePort", "服务端口", 80),
  ],
  ConfigMap: [
    ["name", "配置名称", "shop-settings"],
    ns,
    ["key", "配置键", "LOG_LEVEL"],
    ["value", "配置值", "info", "textarea"],
  ],
  "Nginx 静态站点": [
    ...site,
    ["root", "站点根目录", "/var/www/html"],
    ["index", "首页文件", "index.html"],
    ["fallback", "找不到文件时", "=404", ["=404", "回退到首页"]],
  ],
  "Nginx 反向代理": [
    ...site,
    ["path", "匹配路径", "/api/"],
    ["proxy", "代理地址", "http://127.0.0.1:8080"],
    ["timeout", "读取超时（秒）", 60, "seconds"],
  ],
  "Nginx WebSocket": [
    ...site,
    ["path", "连接路径", "/ws/"],
    ["proxy", "WebSocket 上游", "http://127.0.0.1:9000"],
    ["timeout", "空闲超时（秒）", 3600, "seconds"],
  ],
};
export function defaults(t) {
  return Object.fromEntries(templates[t].map(([k, , v]) => [k, v]));
}
function dns(x) {
  return (
    x.length <= 253 &&
    x
      .split(".")
      .every(
        (s) => s.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(s),
      )
  );
}
export function generate(t, input) {
  const v = {};
  for (const [key, title, , type] of templates[t]) {
    const x = input[key];
    if (x == null || !String(x).trim()) throw Error("请填写" + title);
    if (["port", "count", "seconds"].includes(type)) {
      const n = Number(x);
      if (
        !Number.isSafeInteger(n) ||
        n < (type === "count" ? 0 : 1) ||
        n > (type === "port" ? 65535 : 2147483647)
      )
        throw Error(title + "超出范围");
      v[key] = n;
    } else {
      if (Array.isArray(type) && !type.includes(x)) throw Error(title + "无效");
      v[key] = type === "textarea" ? String(x) : String(x).trim();
    }
  }
  if (v.domain && !dns(v.domain)) throw Error("请填写不含协议和端口的有效域名");
  if (v.path && !/^\/[A-Za-z0-9_./~%-]*$/.test(v.path))
    throw Error("请填写以 / 开头的普通路径");
  if (t.startsWith("Nginx")) {
    let content;
    if (v.root) {
      if (
        !/^\/[a-zA-Z0-9_./-]*$/.test(v.root) ||
        !/^[-a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(v.index)
      )
        throw Error("请检查根目录和首页文件名");
      content = `root ${v.root};\n        index ${v.index};\n        try_files $uri $uri/ ${v.fallback === "=404" ? "=404" : "/" + v.index};`;
    } else {
      if (
        !/^https?:\/\/[A-Za-z0-9.-]+(?::\d+)?(?:\/[A-Za-z0-9_./~%-]*)?$/.test(
          v.proxy,
        )
      )
        throw Error("请使用 http:// 或 https:// 的静态上游地址");
      new URL(v.proxy);
      content = `proxy_pass ${v.proxy};\n        proxy_read_timeout ${v.timeout}s;`;
      if (t.includes("WebSocket"))
        content +=
          '\n        proxy_http_version 1.1;\n        proxy_set_header Upgrade $http_upgrade;\n        proxy_set_header Connection "upgrade";';
    }
    return [
      [
        v.domain + ".conf",
        `server {\n    listen ${v.listen};\n    server_name ${v.domain};\n    location ${v.path || "/"} {\n        ${content}\n    }\n}\n`,
      ],
    ];
  }
  for (const key of ["name", "namespace", "backend", "selector"])
    if (v[key] && (!dns(v[key]) || v[key].includes(".")))
      throw Error("资源名和命名空间请使用小写字母、数字、连字符，最长 63 位");
  const metadata = { name: v.name, namespace: v.namespace },
    result = [];
  const add = (kind, path, spec) =>
    result.push([
      v.name + "/" + path + ".yaml",
      stringify({
        apiVersion:
          kind === "Ingress"
            ? "networking.k8s.io/v1"
            : kind === "Deployment"
              ? "apps/v1"
              : "v1",
        kind,
        metadata,
        ...spec,
      }),
    ]);
  if (t.includes("Deployment")) {
    if (
      !/^\d+(\.\d+)?m?$/.test(v.cpu) ||
      !/^\d+(\.\d+)?([KMGT]i?)?$/.test(v.memory)
    )
      throw Error("请检查 CPU 和内存单位，例如 500m、512Mi");
    const labels = { app: v.name };
    const container = {
      name: v.name,
      image: v.image,
      ports: [{ containerPort: v.container }],
      resources: { limits: { cpu: v.cpu, memory: v.memory } },
    };
    add("Deployment", "deploy", {
      spec: {
        replicas: v.replicas,
        selector: { matchLabels: labels },
        template: {
          metadata: { labels: { ...labels } },
          spec: { containers: [container] },
        },
      },
    });
  }
  if (t.includes("Service"))
    add("Service", "svc", {
      spec: {
        type: v.type,
        selector: { app: v.selector || v.name },
        ports: [{ port: v.servicePort, targetPort: v.target || v.container }],
      },
    });
  if (t === "Ingress")
    add(t, "ingress", {
      spec: {
        rules: [
          {
            host: v.domain,
            http: {
              paths: [
                {
                  path: v.path,
                  pathType: "Prefix",
                  backend: {
                    service: {
                      name: v.backend,
                      port: { number: v.servicePort },
                    },
                  },
                },
              ],
            },
          },
        ],
      },
    });
  if (t === "ConfigMap") {
    if (
      !/^[A-Za-z0-9_.-]+$/.test(v.key) ||
      v.key.length > 253 ||
      v.key.startsWith("..") ||
      v.key === "."
    )
      throw Error("配置键格式无效");
    add(t, "config", { data: { [v.key]: v.value } });
  }
  return result;
}
