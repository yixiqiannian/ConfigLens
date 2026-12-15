# ConfigLens

面向运维的 Nginx 与 Kubernetes 配置工作台。将多个配置拖到同一页面，查看转发关系和静态检查结果，在源码与表单之间切换，核对差异后保存。

[部署与回滚](docs/DEPLOY.md) · [使用手册](docs/USAGE.md) · [更新日志](CHANGELOG.md) · [维护约定](CONTRIBUTING.md)

## 快速启动

安装 Node.js 22 和 npm 后运行以下命令。

```bash
git clone https://github.com/yixiqiannian/ConfigLens.git
cd ConfigLens
npm ci
npm test
npm run build
```

用 Chrome 或 Edge 打开 `dist/index.html`。构建产物包含全部前端依赖，可离线使用。也可以执行 `docker compose up -d --build`，浏览器访问 http://127.0.0.1:8088 。

## 一分钟体验

1. 打开内置的 `shop.conf`，在「请求模拟」里运行示例地址。确认代理目标保留了 `/api/` 前缀。
2. 将 `proxy_pass` 改为 `http://order_api/`，再运行一次，观察转发路径的区别。
3. 选择 `svc.yaml`，把 `targetPort` 从 8080 改到 8090。「配置审计」会提示目标容器未声明该端口。
4. 打开「文件对比」核对变更。示例只会另存为新文件。

## 功能范围

| 模块 | 可用功能 |
| --- | --- |
| 工作区 | 多选、目录导入、文件搜索、源码折叠、撤销、表单编辑、打包下载 |
| Nginx | 指令与配置块、include 文件关联、站点及上游关系、静态代理模拟 |
| Kubernetes | 多文档 YAML、List、常见资源字段、标签和端口校对、期望资源汇总 |
| 变更管理 | 保存前 Diff、外部修改检测、可下载备份、会话内恢复、三份文件字段对比 |
| 可选本机服务 | 隔离 nginx -t、Helm 渲染、集群试运行、GitLab 文件导入、Prometheus 查询、模型解读 |

默认页面不上传文件。可选扩展需要在本机单独启用。审计结果仅供复核，不能证明线上连通性。工具没有发布、重载 Nginx 或实际更新集群的功能。

## 项目结构

- `src/main.js` 管理界面、工作区与保存流程。
- `src/nginx.js` 解析 Nginx 指令并推导 URI。
- `src/model.js` 负责资源模型、字段修改和跨文件分析。
- `src/templates.js` 提供新建配置模板。
- `build.mjs` 打包前端，`server.mjs` 提供可选本机接口。
- `tests/` 包含可重复运行的测试。
