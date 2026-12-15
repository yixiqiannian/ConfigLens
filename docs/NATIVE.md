# 不使用 Docker 部署 ConfigLens

适用于单台 Linux 服务器。Node.js 同时提供网页、健康检查和可选 API，默认监听 `0.0.0.0:8088`。不依赖 Docker、数据库或反向代理。仅需离线编辑时，可以直接打开构建得到的 `dist/index.html`。

## 1. 准备并构建

安装 Git、Node.js 22 或 24 和 npm。准备使用 systemd 时，请将 Node.js 安装在所有用户可执行的系统路径，如 `/usr/bin/node` 或 `/opt/node/bin/node`。用户目录下的 nvm 适用于前台运行。以下命令使用普通用户执行。

```bash
git --version
node -v
npm -v
git clone https://github.com/yixiqiannian/ConfigLens.git
cd ConfigLens
npm ci
npm test
npm run build
```

已经有仓库时，进入项目目录并在干净工作树执行 `git pull --ff-only`，再从 `npm ci` 开始。构建机需要访问 npm 仓库，运行时只需 Node.js、`server.mjs` 和 `dist/index.html`。隔离网络可在构建机生成这些文件后按原目录结构复制。使用安装脚本时还需携带 `deploy/` 和 `scripts/install-native.sh`。

## 2. 选择一种启动方式

### 前台试用

```bash
npm start
```

等价于 `node server.mjs --native`。在另一终端执行 `curl -fsS http://127.0.0.1:8088/healthz`，确认返回 `"status":"ok"`。用电脑浏览器打开 `http://服务器IP:8088/`，例如 http://192.168.1.20:8088/ 。只向可信内网开放对应 TCP 端口。网页允许匿名访问，远程 HTTP 场景可下载副本，直接覆盖浏览器本机文件通常需要 HTTPS。

自定义地址和端口可执行 `BIND_IP=0.0.0.0 PORT=9090 npm start`。默认不会读取 Compose 的 .env。按 Ctrl+C 停止前台进程。不要在同一地址和端口同时运行前台进程、Compose 和 systemd 服务。

### systemd 常驻和开机自启

在已完成构建的项目根目录执行。安装脚本需要 root 权限写入系统目录，运行时服务使用独立的非特权动态用户。

```bash
sudo sh scripts/install-native.sh "$(command -v node)"
sudo systemctl status configlens --no-pager
sudo systemctl is-enabled configlens
curl -fsS http://127.0.0.1:8088/healthz
```

脚本安装文件到 `/opt/configlens`，链接系统 Node.js，创建 `/etc/configlens/native.env` 和 `/etc/systemd/system/configlens.service`，设置开机自启并启动。再次执行会更新程序和服务单元、重启服务并保留当前环境配置。上述路径请专用于 ConfigLens。

如需更改端口，使用 `sudoedit /etc/configlens/native.env`，例如设置以下内容。

```dotenv
BIND_IP=0.0.0.0
PORT=9090
LENS_ENABLE=
LENS_TOKEN=
```

```bash
sudo systemctl restart configlens
curl -fsS http://127.0.0.1:9090/healthz
sudo journalctl -u configlens -n 80 --no-pager
```

如果仅需本机使用或已有 HTTPS 网关，将 BIND_IP 改为 127.0.0.1。代理需转发页面和 /api，保留客户端的 Host（含端口）及 Origin。远程通过不可信网络访问须使用 HTTPS 或 VPN。不要在明文 HTTP 上发送敏感配置或扩展令牌。

## 3. 检查与扩展

网页默认提供本地静态检查、编辑、关联分析、对比和下载。未启用扩展时页面隐藏扩展入口，POST /api 会拒绝请求。

**Nginx 实际校验**：原生模式不会让 Web 进程在宿主机上执行上传的配置。不要设置 `LENS_ENABLE=nginx`。需要接近真实环境的检查时，在装有对应版本 Nginx 的测试机上，人工复核主配置、模块、路径、证书和 include 后，在可信的测试目录执行下列命令。仅适用于已检查的可信配置，单个 server 片段应放入完整主配置再测。

```bash
nginx -V
nginx -t -p "$PWD/" -c "$PWD/nginx.conf"
```

以上命令不重载服务。若需要网页直接执行隔离的 nginx -t，使用 [Compose 部署](DEPLOY.md)。

**其他扩展**：可选 helm、kube、gitlab、metrics、ai。设置 LENS_ENABLE 时用英文逗号分隔，并用 `openssl rand -hex 32` 生成独立的 LENS_TOKEN 填入配置。令牌不得提交到仓库。重启后点击「扩展工具」输入令牌。前台运行可用 `node --env-file=./native.env server.mjs --native` 加载自行准备的私有文件，权限设为 600。

- GitLab、Prometheus、AI 的变量见 [扩展配置表](DEPLOY.md)。上游地址应使用 HTTPS。
- Helm 需安装 helm，设置 CHART_DIR 及可选的 VALUES_FILE。Kubernetes 需安装 kubectl，设置 KUBECONFIG、KUBE_CONTEXT 和 KUBE_NAMESPACE。使用宿主机绝对路径。
- systemd 服务无法读取用户家目录。私有文件可通过 systemd 的 LoadCredential 传入，或通过受限的服务组授权读取，避免将 kubeconfig 设为全员可读。只启用可信来源和最小权限身份。

## 4. 升级、回滚与排障

在原仓库目录执行。升级前记录旧版本 SHA，保存未写入的编辑内容。

```bash
git rev-parse HEAD
git pull --ff-only
npm ci && npm test && npm run build && sudo sh scripts/install-native.sh "$(command -v node)"
```

需要回滚时，用 `git worktree add ../configlens-old 旧版本SHA` 检出支持原生模式的旧版本，进入该目录重新构建并执行安装脚本。2.1.1 是第一个支持此模式的版本。回退到更早的 Compose 版本前先停止原生服务。

| 情况 | 检查办法 |
| --- | --- |
| 端口占用 | `ss -lntp \| grep :8088`，停止冲突实例或改端口 |
| 找不到页面文件 | 确认 npm run build 成功，并重新安装 |
| 终端能启动但服务失败 | `sudo journalctl -u configlens -e`，检查系统 Node.js 路径、执行权限和环境变量 |
| 本机正常，远程连接失败 | 核对 BIND_IP、实际监听端口、路由和安全组 |
| 需要停止并取消自启 | `sudo systemctl disable --now configlens` |
