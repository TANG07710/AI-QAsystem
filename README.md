# 鸭鸭学习助手

面向计算机专业学生的 AI 技术问答学习系统：用户上传学习资料，AI 主动出题、逐题评阅、三级解锁，最后给出掌握结论与复习建议。对话以语音为主（麦克风常开的实时对话：停顿自动断句发送、可随时打断朗读、逐句朗读回复），打字作为辅助输入；导师形象为鸭鸭老师。全部数据留在本机，模型在本地运行（Apple Silicon + MLX）。

产品需求见 [docs/PRD.md](docs/PRD.md)（Word 版：[docs/鸭鸭学习助手-项目需求文档.docx](docs/鸭鸭学习助手-项目需求文档.docx)），技术选型与架构见 [docs/技术选型与架构设计.md](docs/技术选型与架构设计.md)。

## 环境要求

- macOS + Apple Silicon（模型基于 MLX，Intel Mac 不可用）
- Python 3.13、Node.js ≥ 22
- 首次启动需要下载模型：`Qwen3-8B-4bit`（约 4.6 GB）、`bge-m3-mlx-8bit`（约 1 GB）、语音合成 `Qwen3-TTS-0.6B-4bit`（约 1 GB）、语音识别 `whisper-large-v3-turbo`（约 1.6 GB）
- 网络：下载模型与抓取网页需要外网。国内环境可设 `HF_ENDPOINT=https://hf-mirror.com`（`start.sh` 已默认设置）或 `OUTBOUND_PROXY=http://127.0.0.1:7890`

## 安装

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

cd web && npm install && cd ..
```

依赖已全量固定版本（`requirements.txt` 由 `pip freeze` 导出，142 个包）。

## 启动与停止

```bash
./scripts/start.sh          # 模型服务 8080 → 后端 8000 → 前端 5173
./scripts/start.sh model    # 也可以只启动其中一个：model / backend / frontend
./scripts/stop.sh           # 按 .run/ 里的 pid 停止
```

- 首次运行自动从 `.env.example` 生成 `.env`：随机 `JWT_SECRET`，并打开 `DEV_LOGIN=true`。
- 端口已在监听时自动跳过，不会重复启动。
- 日志在 `logs/model.log`、`logs/backend.log`、`logs/frontend.log`。
- 打开 `http://127.0.0.1:5173`；前端监听所有网卡，同一局域网设备可用 `http://<本机 IP>:5173` 访问。
- 演示模式下前端遇到 401 会跳到 `/api/auth/login`，未配置 GitHub OAuth 时直接以 `dev` 用户登录。

`DEV_LOGIN=true` 只适合本机或家庭局域网演示，对外部署必须关闭。接入 GitHub OAuth：在 `.env` 填 `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`，回填地址 `http://<主机>:8000/api/auth/callback`，并把 GitHub 用户名填进 `WHITELIST_LOGINS`。首次登录会自动导入 GitHub 昵称和头像（头像下载走 `OUTBOUND_PROXY`，失败时用首字母兜底），之后可在个人主页自行修改。

## 演示数据

在后端与模型服务都启动后运行，走真实接口创建「后端开发」工种下的 Go（8 章）与 MySQL（7 章），Go 附带一轮完整对话（出题、评阅、解锁、评估）。约 3–4 分钟。

```bash
.venv/bin/python scripts/seed_demo.py            # 首次；已有资料时会拒绝覆盖
.venv/bin/python scripts/seed_demo.py --reset    # 清空这两个技术栈的资料与对话后重建
```

## 验证

完整闭环脚本使用独立临时 `DATA_DIR`，不动演示数据。需要 8080 模型服务与公网，约 5 分钟，覆盖 36 步（登录 → 工种/技术栈 → 上传 → 分析 → 章节编辑 → 索引 → 检索 → 链接抓取 → 范围确认 → 出题 → 评阅 → 引用还原 → 三级解锁 → 换一题/太难/跳过 → 答疑 → 进度 → 章节与技术栈评估 → 学习记录 → 资料失效/恢复 → 删除）：

```bash
.venv/bin/python scripts/smoke_loop.py
```

单项验证脚本都在 `scripts/smoke_*.py`，直接运行即可，例如：

| 脚本 | 覆盖点 |
| --- | --- |
| `smoke_migrations.py` | Alembic 迁移与模型一致性，不需要模型服务 |
| `smoke_retrieval.py` | 解析、切块、嵌入、Chroma + BM25 混合检索 |
| `smoke_chat.py` | 出题 → 评阅 → 解锁 → 答疑的 SSE 主链路 |
| `smoke_review_verdict.py` | 三档评阅结论稳定性 |
| `smoke_url.py` | 网页/PDF 链接抓取与失败原因 |
| `smoke_summary.py` | 长对话摘要压缩 |
| `smoke_speech.py` | 语音合成/识别链路，三个音色、缓存、术语归一化（进程内加载模型，不需要模型服务） |

注意：`scripts/smoke_eval.py` 是登录机制引入前的老脚本，接口现在都需要登录，已不再维护，新断言请加到 `smoke_loop.py`。

## 目录结构

```
app/            FastAPI 后端（routers/ 接口，services/ 解析、检索、LLM、评估等）
alembic/        数据库迁移，后端启动时自动 upgrade 到最新版本
web/            Vite + React 前端（src/pages 各页面，src/components 通用组件）
scripts/        启停脚本、演示数据、验证脚本
docs/           PRD 与架构文档
data/           运行时数据（SQLite、资料、索引），不提交
```

## 配置项（.env）

| 变量 | 说明 |
| --- | --- |
| `LLM_BASE_URL` / `LLM_MODEL` | OpenAI 兼容接口地址与模型名，默认指向本地 8080 |
| `EMBED_MODEL` | 本地嵌入模型，进程内调用 |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | GitHub OAuth，留空则只能走 dev 登录 |
| `JWT_SECRET` | 会话签名密钥，`start.sh` 首次运行随机生成 |
| `DEV_LOGIN` | 开发用免 OAuth 登录，对外部署必须为 `false` |
| `OUTBOUND_PROXY` | 抓取网页与 GitHub 授权的外发代理，留空直连 |
| `DAILY_QUESTION_LIMIT` 等 | 每日题量、对话量、技术栈数量与配额上限 |
| `URL_FETCH_PER_MINUTE` | 链接抓取频率限制 |
| `DATA_DIR` | 运行时数据目录，默认 `data/` |

## 已知限制

- 本地单模型在 M3 / 24GB 上只能保证单人流畅，PRD 中"峰值并发 5、首字 ≤ 8 秒"需要切换云端 OpenAI 兼容 API 才满足（改 `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL` 即可）。
- 自动章节边界不可靠，章节按固定窗口切分后由用户手动调整。
- 模型偶尔仍会把完整作答判为「部分正确」，或生成多问合一的题干，属 8B 模型的波动。
- 浏览器只在安全上下文开放麦克风：`127.0.0.1` 可用，局域网 `http://<本机 IP>:5173` 只能打字；要让局域网设备用语音需配 HTTPS。
- 语音合成约 2–4 秒一句，回复按句合成并预取下一句；识别与合成共用一把推理锁，同时操作会排队。
