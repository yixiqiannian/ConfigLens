import { stringify } from "yaml";
export function generate(t, n, ns, port, image, replicas, cpu, mem) {
  if (!/^[a-z0-9][a-z0-9.-]*$/.test(n) || !/^[a-z0-9][a-z0-9-]*$/.test(ns))
    throw Error("名称和命名空间格式无效");
  if (t.startsWith("Nginx")) {
    const block = t.includes("静态")
      ? "root /var/www/html;\n        try_files $uri $uri/ /index.html;"
      : `proxy_pass http://backend;${t.includes("WebSocket") ? '\n        proxy_http_version 1.1;\n        proxy_set_header Upgrade $http_upgrade;\n        proxy_set_header Connection "upgrade";' : ""}`;
    return [
      [
        n + ".conf",
        (t.includes("静态")
          ? ""
          : `upstream backend {\n    server 127.0.0.1:${port};\n}\n\n`) +
          `server {\n    listen 80;\n    server_name ${n};\n    location / {\n        ${block}\n    }\n}\n`,
      ],
    ];
  }
  const metadata = { name: n, namespace: ns },
    labels = { app: n },
    container = {
      name: n,
      image,
      ports: [{ containerPort: port }],
      resources: { limits: { cpu, memory: mem } },
    };
  const deploy = {
    apiVersion: "apps/v1",
    kind: "Deployment",
    metadata,
    spec: {
      replicas,
      selector: { matchLabels: labels },
      template: { metadata: { labels }, spec: { containers: [container] } },
    },
  };
  const service = {
    apiVersion: "v1",
    kind: "Service",
    metadata,
    spec: { selector: labels, ports: [{ port, targetPort: port }] },
  };
  if (t === "Ingress")
    return [
      [
        n + "/ingress.yaml",
        stringify({
          apiVersion: "networking.k8s.io/v1",
          kind: t,
          metadata,
          spec: {
            rules: [
              {
                host: "shop.example.com",
                http: {
                  paths: [
                    {
                      path: "/",
                      pathType: "Prefix",
                      backend: { service: { name: n, port: { number: port } } },
                    },
                  ],
                },
              },
            ],
          },
        }),
      ],
    ];
  if (t === "ConfigMap")
    return [
      [
        n + "/config.yaml",
        stringify({
          apiVersion: "v1",
          kind: t,
          metadata,
          data: { LOG_LEVEL: "info" },
        }),
      ],
    ];
  return [
    [n + "/deploy.yaml", stringify(deploy)],
    [n + "/svc.yaml", stringify(service)],
  ];
}
