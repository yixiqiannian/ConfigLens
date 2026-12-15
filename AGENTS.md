# 项目维护约定

- 每次更新都在 CHANGELOG.md 追加中文变更条目，保留之前的版本记录。
- 变更部署参数时同步更新 docs/DEPLOY.md。不要提交真实用户配置、密钥或测试凭据。
- 完成修改后运行 npm test 和 npm run build，报告未能实测的集成。
