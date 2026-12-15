# ConfigLens 2.1.1 部署、验证与回滚

## 选择部署方式

- [无需 Docker 的 Node.js 部署](NATIVE.md)：前台启动、systemd 开机自启、IP 加端口访问和手动 Nginx 校验。
- Docker Compose：按下文操作，包含独立的 Nginx 检查容器。
- 离线使用：构建后直接打开 dist/index.html，不启动后端。

## Docker Compose 同机部署

准备安装了 Docker Engine 和 Docker Compose v2 的 Linux 服务器。构建时需要能访问 Docker 镜像仓库、npm 与 Alpine 包仓库。服务器无需另外安装 Node.js、Nginx、Helm 或 kubectl。

```bash
git clone https://github.com/yixiqiannian/ConfigLens.git
cd ConfigLens
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1:8088/healthz
```

例如服务器内网地址是 `192.168.1.20`，在同一网络的电脑访问 http://192.168.1.20:8088/ 。将示例 IP 换成你的服务器地址。预期两个服务都显示 healthy。

| 服务 | 作用 | 网络 |
| --- | --- | --- |
| configlens | Node.js 提供网页、POST /api、GET /healthz | 宿主机 TCP 8088 映射至容器 8080 |
| checker | 单次执行 nginx -t，结束后清理临时配置 | 无网络，仅通过共享 Unix 套接字通信 |

默认监听宿主机所有 IPv4 网卡。页面和健康检查无需登录，扩展接口须提供令牌。请只向可信网段放行 TCP 8088，同时检查安全组与宿主机的 Docker 转发规则。HTTP 不能保护传输中的令牌和配置。跨不可信网络请使用 VPN 或有认证的 HTTPS 入口，并保留原始 Host（含非默认端口）和 Origin。无需开放 8080、8787 或 Docker API。

**远程 HTTP 的文件限制**：通过普通服务器 IP 的 HTTP 页面仍可导入、编辑、对比、下载文件。浏览器通常只在安全上下文允许直接写回本地原文件。需要覆盖原文件时请使用受信任的 HTTPS、localhost 隧道或本地 HTML。编辑器操作的是浏览器选择的文件，不会自动改服务器上的 Nginx 配置。

## 使用扩展工具

基础编辑不需要令牌。第一次调用扩展前，在服务器项目目录执行以下命令，复制输出到网页「扩展工具」的密码框。

```bash
docker compose exec -T configlens cat /tmp/configlens-token
```

默认仅启用 Nginx 校验。令牌在服务进程启动时随机生成，重启后重新获取。令牌仅在网页内存中使用，具有所有已启用扩展的使用权。不要发给无关人员或写进仓库。

用以下完整配置验证「Docker · nginx -t」。片段需要先补齐主配置。检查容器不包含宿主机的证书、外部 include、站点文件和 DNS 环境。

```nginx
pid /tmp/nginx.pid;
events {}
http {
    access_log off;
    server {
        listen 8080;
        location / { return 200 "ok"; }
    }
}
```

此操作只检查语法，不启动站点或重载宿主机服务。容器以非 root 用户运行，生产配置中的绝对路径、权限和已安装模块可能不同。容器不联网，也未挂载宿主机 Docker 控制接口。

## 修改端口与开启其他功能

默认无需创建 .env。定制时首次执行 `cp -n .env.example .env` 并设置 `chmod 600 .env`。例如改为 9090，并仅绑定内网地址。

```dotenv
BIND_IP=192.168.1.20
PORT=9090
LENS_ENABLE=nginx
```

BIND_IP 必须是宿主机已有的地址。重新执行 `docker compose up -d --build`。如需固定令牌，可用 `openssl rand -hex 32` 生成后写入本地 .env 的 LENS_TOKEN，支持 32 至 128 位字母、数字、短横线和下划线。

在 LENS_ENABLE 中使用英文逗号分隔所需功能，例如 `nginx,helm,kube`。下表的配置只在使用对应功能时需要。

| 扩展 | .env 参数与文件 | 行为 |
| --- | --- | --- |
| helm | 将可信 Chart 放在 `settings/chart/`。可选 `VALUES_FILE=/settings/values.yaml` | 从只读目录渲染模板，返回工作区副本 |
| kube | 放置 `settings/kubeconfig` 并设置 KUBE_CONTEXT、KUBE_NAMESPACE | 使用 kubectl apply --dry-run=server --validate=strict 发送当前清单。使用权限受限的测试身份，服务器必须能访问集群 |
| gitlab | GITLAB_RAW_URL、GITLAB_TOKEN | 读取 GitLab API raw 文件，地址含 ref，使用 Bearer 令牌 |
| metrics | PROM_URL，可选 PROM_TOKEN、PROM_QUERY | 即时查询，默认按命名空间和 Pod 汇总 CPU 速率 |
| ai | AI_URL、AI_KEY、AI_MODEL | OpenAI 兼容 chat/completions 地址，确认后发送人工复核过的审计文本 |

Compose 会将项目下的 settings 只读挂载到 /settings。确保容器 UID 1000 有所需读取权限。建议使用证书内嵌的 kubeconfig，不依赖宿主机路径或外部认证插件。仅使用可信的 kubeconfig、Chart 和固定上游。外部 API 使用 HTTPS。敏感参数不会打包进页面，但有 Docker 管理权限的人员可读取容器环境。请勿公开完整 docker compose config 输出。

## 验证与排障

```bash
docker compose config --quiet
docker compose ps
docker compose logs --tail=80 configlens checker
curl -fsS http://127.0.0.1:8088/healthz
```

默认端口和扩展配置下可执行 `sh scripts/smoke-compose.sh` 验证网页、鉴权及 Nginx 正反例。自定义 IP、端口请同步调整验证地址。健康检查只表示进程可响应。

- 服务器本机能访问，其他电脑不能访问时，核对绑定地址、路由、端口映射和安全组来源。
- 出现 403 时，重新获取当前令牌并核对反向代理请求头。
- checker 无法启动时，检查日志、共享卷权限、镜像构建结果。检查失败时先用上面的完整示例排除路径依赖。
- 页面没有「扩展工具」时，确认访问的是新版 Node 服务，清理旧静态页面缓存。

## 升级、停止与回滚

如果已部署 2.0，在原项目目录操作。先保存未提交的本地改动，记录旧版本并下载未保存的配置。

```bash
git rev-parse HEAD
git pull --ff-only
docker compose up -d --build --remove-orphans
docker compose ps
```

2.0 的默认绑定为 127.0.0.1，2.1 默认改为所有 IPv4 网卡。升级前按需设置 BIND_IP。停止服务使用 `docker compose down`。回滚时先在原目录执行 down，再用 `git switch --detach 旧提交SHA` 切到已记录的可运行版本，重新运行 `docker compose up -d --build`。回到新版使用 `git switch main`。服务升级不会恢复本地已覆盖的配置文件。

## 其他运行方式

- 离线网页：Node.js 22 下运行 `npm ci && npm test && npm run build`，打开 dist/index.html。离线模式不连接后端。
- 本机开发：构建后运行 `LENS_ENABLE=nginx node server.mjs`，使用终端输出的回环地址。本机模式通过 Docker CLI 调用检查镜像，请提前运行 `docker pull nginx:stable-alpine`。此模式无需对其他电脑开放 8787。

## 公众号

关注微信公众号 **Moon杂选**。

![Moon杂选公众号二维码](images/moon.webp)
