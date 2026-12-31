# KinoLab

AI 短剧与视频创作实验室 —— 目标是承接 **梦笔** 生成的完整小说，自动化完成 **剧本改编 → 角色/场景/道具资产提取 → 分镜拆解 → 角色图/分镜图/音色生成 → 视频生成 → 字幕与 FFmpeg 合成 / 剪映草稿导出**。

> 本项目基于开源项目 [chatfire-AI/huobao-drama](https://github.com/chatfire-AI/huobao-drama)（火宝短剧）进行二次开发，遵循 **CC BY-NC-SA 4.0** 协议，详见 [NOTICE.md](./NOTICE.md)。上游原始中文说明保留在 [README.zh-CN.md](./README.zh-CN.md)。

## 架构与技术栈

- **后端 (`backend/`)**：Node.js 20+ / TypeScript / Hono / Drizzle ORM / SQLite (`better-sqlite3`, WAL 模式) / Mastra AI Agent (`@mastra/core`) / FFmpeg (`ffmpeg-static`, `ffprobe-static`)
- **前端 (`frontend/`)**：Nuxt 3 (`ssr: false`) / Vue 3 / vue-i18n（中/英/日/韩）
- **数据存储 (`data/`，已在 `.gitignore` 中忽略)**：SQLite 数据库 + `static/{images,videos,merged,temp}` 媒体文件

## 核心能力（当前已具备）

- **剧目与分集管理**：`dramas` / `episodes` / 快照回滚（`episode_snapshots`）
- **AI Agent 工作台**（`backend/src/agents/`）：基于 Mastra + 可编辑 Prompts/Skills（`backend/workspace/`），支持流式 SSE 剧本改写、角色/场景/道具提取、分镜拆解、图片与视频提示词生成
- **多厂商模型适配**（`backend/src/services/adapters/`）：OpenAI / Anthropic / Gemini / 火山引擎（Seedream / Seedance）/ 阿里云 Wan / MiniMax / Sandai
- **后期合成与导出**：FFmpeg 视频拼接、ASS/SRT 字幕、剪映草稿 ZIP 导出（`jianying-export.ts`）
- **任务队列与恢复**：`sys_task` 持久化队列，服务重启后自动恢复中断任务；支持对象存储临时中转（`media-relay.ts`）与垃圾回收（`storage-gc.ts`）

## 快速启动

```bash
# 1. 配置环境变量（可选）
cp backend/.env.example backend/.env

# 2. 启动后端（默认同时托管 frontend/dist 静态页面，端口 5679）
./start.command
# 或
cd backend && npm start

# 3. 前端二次开发与重新构建
cd frontend && npm install
npm run dev       # http://localhost:3013（代理后端 5679）
npm run generate  # 构建产物到 frontend/dist/
```

## 验证命令

```bash
npm run typecheck   # 后端 TypeScript 类型检查
npm test            # 运行后端 + 前端单元测试
```

## 与「梦笔」联动规划

- [ ] 新增 **梦笔小说导入 API / 界面**：对接梦笔导出的书目、设定集（`story_bible`）、角色卡、章节正文，一键生成 KinoLab 剧目与分集
- [ ] **角色一致性打通**：直接复用梦笔人物档案与外形/声口卡，生成统一角色定妆与音色参考
- [ ] **章节 → 分镜流水线**：按章批量执行改编、提取资产、拆镜、批量生图/生视频与全集合成

## 近期工程与安全加固

- 修复 `start.command` 中硬编码失效代理 `127.0.0.1:7890`
- 修复 `requestLogger` 明文打印请求体中 `api_key` / `secret` / `token` / `password` 的安全隐患，并跳过 `/api/v1/auth/login` 请求体日志
- 新增登录 IP 级防爆破限频（15 分钟 10 次失败 → 429）、`COOKIE_SECURE` 可配置与基础安全响应头（`nosniff` / `DENY` / `Referrer-Policy`）
- 支持 `CORS_ALLOWED_ORIGINS`、`HOST` 与 `KINOLAB_*` 环境变量（向后兼容 `HUOBAO_*` 与既有 `data/huobao.sqlite3`）
- 收敛 `/api/v1/dramas` 分页参数边界
- 停止默认请求旧上游更新源，避免二开分支误报火宝短剧版本更新
- 添加根 `.gitignore`，严防数据库、密钥、媒体文件与依赖误提交至 GitHub
