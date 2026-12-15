# 维护与发布

每次修改代码、配置或部署方式时，先在 CHANGELOG.md 顶部追加新版本或未发布条目，写出用户能观察到的变化。旧条目保持原文。涉及行为变更时补充测试、使用说明与回滚注意事项，正式发布同步更新 package.json、锁文件、页面版本和容器标签。

```bash
git config core.hooksPath .githooks
npm ci
npm test
npm run build
git add CHANGELOG.md
```

将相关修改一起暂存。启用后，提交钩子会检查变更及日志中新增的列表项。CI 也可使用 `node scripts/check-changelog.mjs 基线提交SHA` 比较。日志文字由维护者编写，检查脚本只核对有新增内容、旧记录仍保留。禁止提交真实配置、密钥、个人令牌或生产环境数据。
