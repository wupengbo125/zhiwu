# 纸坞 · Zhiwu

回归整页写作的轻量离线笔记本（PWA），数据直接存在你自己的 GitHub 仓库里。

## 特性
- **整页读写**：告别块状编辑器的割裂感，支持 Markdown 渲染、写作模式与桌面分屏对照，阅读模式下可直接点选待办清单。
- **本地优先（Local-First）**：打开即读本地缓存（IndexedDB），支持完全离线读写，全平台通用（iPhone PWA / Android / 桌面浏览器）。
- **SHA 增量同步**：只拉取云端有变动的文件，绝不每次全量重下；多端冲突自动保留双版本，不丢字。
- **零后端、零托管**：Token 仅保存在你自己的设备本地，直连 GitHub API。

## 本地开发
```bash
npm install
npm run dev
```

## 部署到 Cloudflare
推代码到 `main` 分支后，GitHub Actions 会自动使用仓库内配置的 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID` 部署。
