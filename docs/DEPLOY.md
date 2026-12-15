# 部署、验证与回滚

## 方案一 · 单文件静态部署

需要 Git、Node.js 22 和 npm。下载仓库后在项目根目录构建。

```bash
git clone https://github.com/yixiqiannian/ConfigLens.git
cd ConfigLens
npm ci
npm test
npm run build
```

Windows 可执行 `Start-Process .\dist\index.html`。Linux 服务器只需发布构建后的 HTML。已有 Nginx 可以在受访问控制的 HTTPS 站点内增加如下精确路径。

```bash
sudo install -D -m 0644 dist/index.html /srv/configlens/index.html
```

```nginx
location = /configlens/ {
    alias /srv/configlens/index.html;
    default_type text/html;
    add_header Cache-Control "no-store" always;
    add_header X-Frame-Options "DENY" always;
}
```

先按现场要求保存旧文件与原站点配置。确认现有站点的安全响应头未因新增 add_header 被覆盖，使用 `sudo nginx -t` 复核，通过后按变更流程执行 `sudo systemctl reload nginx`。访问站点的 `/configlens/`。更新 HTML 本身一般不需要重载。

## 方案二 · Docker Compose 静态站点

安装 Docker Engine 与 Compose v2，拉取仓库后执行。

```bash
docker compose config
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1:8088/ | grep -o '<title>[^<]*'
docker compose logs --tail=50 configlens
```

默认只绑定宿主机回环接口。远程使用可以通过 `ssh -L 8088:127.0.0.1:8088 user@server` 建立隧道，再打开 http://127.0.0.1:8088 。已有 HTTPS 网关也可将静态站点路径代理到该地址。容器只提供静态页面，无需挂载 Docker socket、凭据或配置目录。停止服务用 `docker compose down`。

## 方案三 · 可选本机扩展

先完成方案一构建，再启动 Node 服务。它只监听 127.0.0.1:8787。使用终端输出的含随机片段的完整网址，该片段随进程重启变化。请勿分享网址，不要将本机扩展转发到公网。省略 LENS_ENABLE 时不启用任何扩展。

```bash
docker pull nginx:stable-alpine
LENS_ENABLE=nginx node server.mjs
```

Windows PowerShell 示例

```powershell
docker pull nginx:stable-alpine
$env:LENS_ENABLE="nginx"
node .\server.mjs
```

在页面上选择对应文件，单击「扩展工具」。多个功能使用英文逗号分隔，例如 `LENS_ENABLE=helm,kube`。只启用需要的功能。建议本机以普通用户运行，使用专门的测试环境和最小权限凭据。

| 功能 | 配置和依赖 | 实际行为 |
| --- | --- | --- |
| nginx | Docker CLI，预先拉取 `NGINX_IMAGE`，默认 nginx:stable-alpine | 当前单份完整 nginx.conf 经标准输入送入非特权、无网络、只读根目录的临时容器进行 nginx -t。无宿主机目录挂载。单个 server 片段、真实 DNS、证书、写日志目录和外部 include 可能导致环境差异。 |
| helm | Helm CLI，`CHART_DIR` 指向可信 Chart 目录，可选 `VALUES_FILE` | 在本机执行 helm template preview，返回值导入工作区。依赖请提前准备，渲染结果可能含 Secret。 |
| kube | kubectl、有效 kubeconfig、`KUBE_CONTEXT`、`KUBE_NAMESPACE` | 确认后发送当前完整清单到指定集群，使用 apply --dry-run=server --validate=strict，需要对应 RBAC。命名空间参数不能限制集群级资源，请使用权限受限的测试身份。 |
| gitlab | `GITLAB_RAW_URL` 为固定的 GitLab API 文件 raw URL（含 ref），`GITLAB_TOKEN` 为 Bearer 令牌 | 导入单个文件副本，不回写仓库。 |
| metrics | `PROM_URL` 为 Prometheus 根地址，可选 `PROM_TOKEN` 和 `PROM_QUERY` | 使用固定 PromQL 查询即时值。默认按命名空间和 Pod 汇总五分钟 CPU 速率，输出 JSON。 |
| ai | `AI_URL` 为完整的 OpenAI 兼容 chat/completions URL、`AI_MODEL`、`AI_KEY` | 仅在用户检查并确认后发送审计文本。审计信息可能包含内部名称、路径或原文片段，需手动脱敏。 |

```bash
export CHART_DIR="$HOME/charts/shop"
export KUBE_CONTEXT="my-test-context"
export KUBE_NAMESPACE="demo"
export LENS_ENABLE="helm,kube"
node server.mjs
```

令牌由受控环境注入，避免写入 Git、截图或命令历史。远程地址使用 HTTPS。本机服务不接受客户端自定义命令、目标 URL 或文件系统路径。返回 403 时重新使用当前终端输出的地址。端口占用时先确认现有进程。关闭服务按 Ctrl + C。

## 升级与回滚

记录当前提交，在干净工作树中操作。静态发布前另存一份线上 HTML。

```bash
git rev-parse HEAD
git pull --ff-only
npm ci
npm test
npm run build
```

静态部署替换 HTML，Compose 部署重新执行 `docker compose up -d --build`。检查标题、示例请求模拟、文件导入及副本下载。失败时恢复备份 HTML，或用 `git worktree add ../configlens-rollback 旧提交SHA` 构建原版本。Compose 在原目录运行 `docker compose build` 后可为旧镜像打独立标签留存，回滚时使用原 Compose 项目名称和旧版本工作树。先确认旧版本也有部署文件。仓库初始 README 提交不能作为可运行版本。

## 验证范围

本次开发环境验证了 Node 构建、单元测试、Chromium 编辑流程、浏览器私有文件系统写入、冲突检测、扩展鉴权。Docker 构建、nginx -t、Helm、kubectl 及真实外部服务需要在目标环境按上表复核。不要将未验证的配置直接用于生产。
