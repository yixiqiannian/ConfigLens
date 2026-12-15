# ConfigLens

面向运维的 Nginx 与 Kubernetes 配置工作台。将多个配置拖到同一页面，查看转发关系和静态检查结果，在源码与表单之间切换，核对差异后保存。

[部署与回滚](docs/DEPLOY.md) · [使用手册](docs/USAGE.md) · [更新日志](CHANGELOG.md) · [维护约定](CONTRIBUTING.md)

## 非 Docker 部署

安装 Git、Node.js 22 或 24 和 npm。前端与后端共用一个端口。

```bash
git clone https://github.com/yixiqiannian/ConfigLens.git
cd ConfigLens
npm ci && npm run build && npm start
```

用浏览器访问 `http://服务器IP:8088/`。长期运行可先按 Ctrl+C 退出，再执行 `sudo sh scripts/install-native.sh "$(command -v node)"` 安装 systemd 服务并启用开机自启。请只向可信网段开放端口。

[完整原生部署指南](docs/NATIVE.md) 包括自定义端口、扩展配置、手动 Nginx 检查、升级和回滚。原生模式默认使用浏览器静态检查，网页隔离执行 nginx -t 需要下方的 Compose 方案。

## 免构建安装（Linux x86_64）

在 [GitHub Actions](https://github.com/yixiqiannian/ConfigLens/actions/workflows/check.yml) 下载成功运行的 `ConfigLens-offline-linux-amd64` 压缩包，解压后执行 `sh offline.sh`。包含完整服务和两个 Docker 镜像，ECS 无需下载构建依赖。[离线安装与升级步骤](docs/DEPLOY.md#ecs-离线部署推荐给构建下载慢的服务器)

## Docker Compose 一键部署

在装有 Docker 和 Compose v2 的服务器上执行以下命令。

```bash
git clone https://github.com/yixiqiannian/ConfigLens.git
cd ConfigLens
docker compose up -d --build
```

阿里云 ECS 如遇 apk 下载慢，可用 `APK_MIRROR=aliyun docker compose up -d --build`。无需 Helm 和 kubectl 时可额外指定 `INSTALL_K8S_TOOLS=0`。参阅[构建加速说明](docs/DEPLOY.md#阿里云-ecs-构建加速)。

浏览器打开 **http://服务器IP:8088/**，例如 http://192.168.1.20:8088/ 。网页与 API 共用端口，独立的 Nginx 检查容器不开放端口。默认绑定所有 IPv4 网卡，请限制为可信内网访问。

编辑、可视化和下载可直接使用。使用「扩展工具」前，在服务器执行 `docker compose exec -T configlens cat /tmp/configlens-token` 获取令牌。默认启用 Nginx 校验，其他扩展按需配置。通过 HTTP 访问远程 IP 时浏览器通常限制直接覆盖本地原文件，可下载副本或使用 HTTPS。详细步骤见 [部署文档](docs/DEPLOY.md)。

如需离线使用，安装 Node.js 22 后运行 `npm ci && npm run build`，打开 `dist/index.html`。

## v2.2 项目工作区

点击「新建项目」后，通过「上传文件 / ZIP」选择配置，也可以拖入目录或压缩包。文件保留在当前浏览器会话中，切换项目时各自的编辑状态独立。关闭前可「导出项目 ZIP」。

新建项目默认使用「单文件」。只想看一个文件时无需导入依赖。切到「项目关联」才会核对当前项目中不同文件的标签、端口和引用。示例项目默认展示关联模式。点击右上角的提醒，再点具体条目，可直接定位源码。

## 一分钟体验

1. 打开内置的 `shop.conf`，在「请求模拟」里运行示例地址。确认代理目标保留了 `/api/` 前缀。
2. 将 `proxy_pass` 改为 `http://order_api/`，再运行一次，观察转发路径的区别。
3. 在「项目关联」下选择 `svc.yaml`，把 `targetPort` 从 8080 改到 8090。「配置审计」会提示目标容器未声明该端口。
4. 打开「文件对比」核对变更。示例只会另存为新文件。

## 功能范围

| 模块 | 可用功能 |
| --- | --- |
| 工作区 | 独立项目、单文件、目录与 ZIP 导入、文件搜索、源码折叠、撤销、表单编辑、打包下载 |
| Nginx | 指令与配置块、include 文件关联、站点及上游关系、静态代理模拟 |
| Kubernetes | 多文档 YAML、List、常见资源字段、标签和端口校对、期望资源汇总 |
| 变更管理 | 保存前 Diff、外部修改检测、可下载备份、会话内恢复、三份文件字段对比 |
| 服务器扩展 | 隔离 nginx -t、Helm 渲染、集群试运行、GitLab 文件导入、Prometheus 查询、模型解读 |

默认页面不上传文件。调用扩展时相关内容会按功能发送至后端或配置的上游。审计结果仅供复核，不能证明线上连通性。工具没有发布、重载 Nginx 或实际更新集群的功能。

## 项目结构

- `src/main.js` 管理界面、工作区与保存流程。
- `src/nginx.js` 解析 Nginx 指令并推导 URI。
- `src/model.js` 负责资源模型、字段修改和跨文件分析。
- `src/templates.js` 提供新建配置模板。
- `build.mjs` 打包前端，`server.mjs` 提供网页和扩展接口。
- `tests/` 包含可重复运行的测试。

## 关注微信公众号「Moon杂选」

欢迎扫码关注 **Moon杂选**，交流运维实践和工具使用心得。

![Moon杂选微信公众号二维码](docs/images/moon.webp)
