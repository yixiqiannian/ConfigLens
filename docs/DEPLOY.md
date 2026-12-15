# ConfigLens 2.2 部署、验证与回滚

## 选择部署方式

- [无需 Docker 的 Node.js 部署](NATIVE.md)：前台启动、systemd 开机自启、IP 加端口访问和手动 Nginx 校验。
- Docker Compose：按下文操作，包含独立的 Nginx 检查容器。
- 离线使用：构建后直接打开 dist/index.html，不启动后端。

## ECS 离线部署（推荐给构建下载慢的服务器）

GitHub Actions 在推送及手动运行时生成 `ConfigLens-offline-linux-amd64`。包内含完整版网页服务、Helm、kubectl、独立 Nginx 检查镜像、离线 Compose 文件和校验清单。无需在服务器构建或拉取镜像。仍需把压缩包传到 ECS。只支持 Linux x86_64，要求 Docker Engine 与支持 `--wait` 的 Compose v2。

1. 在本机登录 GitHub，打开 [Actions](https://github.com/yixiqiannian/ConfigLens/actions/workflows/check.yml)，选择 main 上成功的运行，下载 Artifacts 下的 `ConfigLens-offline-linux-amd64`。附件保留 30 天，过期可在 main 手动运行工作流重新生成。
2. 将 ZIP 上传至 ECS 的 /tmp。已有安装请在原 ConfigLens 项目目录操作，以复用同一项目名称、.env 和 settings。若曾使用 `-p` 指定 Compose 项目名，先导出原 COMPOSE_PROJECT_NAME。新装时可用 `mkdir -p ~/ConfigLens && cd ~/ConfigLens`。
3. 在选定目录执行：

```bash
uname -m
unzip -o /tmp/ConfigLens-offline-linux-amd64.zip
sh offline.sh
curl -fsS http://127.0.0.1:8088/healthz
```

没有 unzip 时可在本机解压，将四个文件一起传到项目目录，再运行 `sh offline.sh`。仅使用可信来源的包。解压会替换同名离线文件，不包含 .env 或 settings。脚本校验镜像包与 Compose 文件后执行 docker load 和禁止构建、禁止拉取的启动命令。端口按 .env 实际配置。运行时扩展默认仅打开 nginx，使用 Helm 或集群试运行仍需相应配置。

```bash
docker compose -f compose.offline.yaml ps
docker compose -f compose.offline.yaml logs --tail=80
docker compose -f compose.offline.yaml exec -T configlens cat /tmp/configlens-token
```

后续升级时先保留旧压缩包，下载新版并重复解压和执行脚本。回滚时使用旧包重复操作。离线部署不需要执行 `git pull` 或 `docker compose up --build`。不要在另一个目录同时启动相同端口的实例。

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

## 阿里云 ECS 构建加速

如果日志停在 `apk add --no-cache helm kubectl` 且最后一行是 `dl-cdn.alpinelinux.org`，慢的是 Alpine 软件包下载阶段。即使基础镜像已经拉取，apk 仍需访问 Alpine 仓库。`--no-cache` 是 apk 的参数，Docker 仍可复用成功构建的镜像层。未完成的安装不会形成可复用的成功层。

在仓库根目录更新后，保留全部工具并换用阿里云 Alpine 镜像：

```bash
git pull --ff-only
APK_MIRROR=aliyun docker compose up -d --build
```

如果只使用网页编辑、拓扑、YAML 静态检查和 Nginx 隔离检查，可直接跳过 Helm 和 kubectl 的安装：

```bash
APK_MIRROR=aliyun INSTALL_K8S_TOOLS=0 docker compose up -d --build
```

以上变量只在当前命令生效。长期使用请编辑项目根目录的 `.env`，保留其他已有参数，设置 `APK_MIRROR=aliyun`。需要精简构建时再设置 `INSTALL_K8S_TOOLS=0`。默认值分别是 `official` 和 `1`。修改后重新执行 `docker compose up -d --build`。精简构建不提供 Helm 渲染或 Kubernetes 服务端试运行。要恢复它们，请设回 `1` 后重新构建，再配置 LENS_ENABLE 及对应凭据。

如果只是启动已经构建好的同一版本，不需要重新编译，执行 `docker compose up -d --no-build`。需要看分步耗时时执行 `docker compose --progress plain build`。镜像设置仅作用于两个容器的 apk 仓库，不改宿主机、Docker Hub 或 npm 源。不同地域的网络表现可能不同，若阿里云镜像无法访问，可切回 official。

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
