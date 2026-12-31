# 猫猫学习助手 · 本地运行说明

本项目当前为本地运行版本，未部署公网服务器。按照下面的步骤可在 macOS（Apple Silicon）上独立完成环境准备、依赖安装、数据库恢复和项目启动。

## 一、项目简介

猫猫学习助手是一个面向计算机专业学生的 AI 技术问答学习系统。用户可以上传 PDF / Markdown / TXT 资料或粘贴网页链接作为知识库，与技术导师“猫猫老师”进行语音或文字对话式复习，系统会围绕资料主动提问、评阅作答、生成学习进度，并基于作答记录给出学习评估报告。

- 前端：React + TypeScript + Vite + Tailwind CSS
- 后端：Python 3.13 + FastAPI + SQLAlchemy 2 + SQLite
- 检索：ChromaDB 向量检索 + BM25，RRF 融合
- 文本模型：DeepSeek API（OpenAI 兼容接口）
- 语音识别与合成：阿里云百炼 DashScope API
- 本地嵌入：`mlx-community/bge-m3-mlx-8bit`（MLX，进程内运行）

## 二、环境要求

| 项目 | 要求 |
| --- | --- |
| 操作系统 | macOS + Apple Silicon（M 系列芯片） |
| 内存 | 建议 8GB 及以上（嵌入模型需约 1 到 2GB 内存） |
| Python | 3.13 |
| Node.js | 22 或更高版本（建议使用当前长期维护版本） |
| npm | 随 Node.js 安装 |
| 磁盘空间 | 至少预留 2GB（依赖、嵌入模型、向量索引和资料） |
| 网络 | 安装依赖、首次下载嵌入模型、调用 DeepSeek / 百炼 API 时需要联网 |
| 外部服务 | DeepSeek API Key、阿里云百炼 DashScope API Key |

> 说明：本项目使用 MLX 在 Apple Silicon 上本地加载嵌入模型，Intel Mac 不支持本地嵌入模型，Linux / Windows 不能直接按本说明运行。

## 三、运行包目录结构

运行包解压后应包含以下内容：

```text
404实训室-唐健-猫猫学习助手-运行包/
├── RUN.md                         # 本地运行说明（本文件）
├── database/
│   └── 猫猫学习助手.sql            # SQLite 数据库备份
└── source/                        # 完整项目源码
    ├── app/                       # FastAPI 后端
    ├── alembic/                   # 数据库迁移
    ├── web/                       # React 前端
    ├── scripts/                   # 启动、停止、演示数据与验证脚本
    ├── docs/                      # PRD 与架构文档
    ├── .env.example               # 环境变量示例
    ├── requirements.txt           # Python 依赖锁定列表
    └── README.md
```

如果直接使用完整源码目录运行，以下命令均在 `source/`（或项目根目录）下执行。

## 四、安装步骤

### 1. 进入项目目录

```bash
cd 404实训室-唐健-猫猫学习助手-运行包/source
```

### 2. 创建 Python 虚拟环境并安装后端依赖

```bash
python3 -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r requirements.txt
```

`requirements.txt` 已锁定主要依赖版本，安装可能需要几分钟。

### 3. 安装前端依赖

```bash
cd web
npm install
cd ..
```

> 如果网络访问 npm 较慢，可先配置可用的 npm 镜像源；安装完成后应存在 `web/node_modules/`。

### 4. 配置环境变量

项目首次启动时，如果根目录没有 `.env`，`scripts/start.sh` 会根据 `.env.example` 自动生成一份 `.env`（包含随机 `JWT_SECRET`，并默认开启 `DEV_LOGIN=true`）。也可以手动先复制：

```bash
cp .env.example .env
```

打开 `.env`，至少填写以下两项：

```env
LLM_API_KEY=你的 DeepSeek API Key
DASHSCOPE_API_KEY=你的阿里云百炼 DashScope API Key
```

其他常用配置：

| 变量 | 默认值 / 说明 |
| --- | --- |
| `LLM_BASE_URL` | `https://api.deepseek.com` |
| `LLM_MODEL` | `deepseek-flash` |
| `DASHSCOPE_BASE_URL` | `https://dashscope.aliyuncs.com/api/v1` |
| `TTS_MODEL` | `qwen3-tts-flash` |
| `ASR_MODEL` | `fun-asr-flash-2026-06-15` |
| `EMBED_MODEL` | `mlx-community/bge-m3-mlx-8bit` |
| `DEV_LOGIN` | 本地演示可设为 `true`；对外部署必须设为 `false` |
| `JWT_SECRET` | 首次启动自动生成随机值，也可手动填写长随机字符串 |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | 配置 GitHub OAuth 登录时需要填写 |
| `GITHUB_REDIRECT_URI` | 默认 `http://localhost:8000/api/auth/callback` |
| `WHITELIST_LOGINS` | 允许登录的 GitHub 用户名，多个用英文逗号分隔 |
| `OUTBOUND_PROXY` | 抓取网页和 GitHub 授权时使用的外发代理，例如 `http://127.0.0.1:7890` |
| `DATA_DIR` | 运行时数据目录，默认 `data/` |

本地演示登录说明：

- 设置 `DEV_LOGIN=true` 且不配置 GitHub OAuth 时，前端进入未登录状态后会自动以 `dev` 用户登录，适合本机演示。
- 如需正式登录，配置 `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`、`GITHUB_REDIRECT_URI` 和 `WHITELIST_LOGINS`，并将 `DEV_LOGIN` 设为 `false`。

### 5. 首次下载本地嵌入模型（可选但建议提前执行）

后端在建立资料索引时会使用 `bge-m3-mlx-8bit` 本地嵌入模型，首次使用需要下载约 1GB 模型文件。如果直接连接 Hugging Face 较慢，可以先设置镜像后再启动：

```bash
export HF_ENDPOINT=https://hf-mirror.com
```

`./scripts/start.sh model` 也会默认使用 `https://hf-mirror.com` 作为模型下载镜像。

## 五、恢复数据库（可选）

运行包 `database/猫猫学习助手.sql` 是项目 SQLite 数据库的文本备份。如需使用备份中的用户、技术栈、对话、题目与评估数据，请在首次启动前恢复：

```bash
mkdir -p data
sqlite3 data/app.db < ../database/猫猫学习助手.sql
```

注意：

- 恢复前应先停止后端服务，避免数据库被占用。
- 如果 `data/app.db` 已存在，建议先备份或移走原文件；恢复命令会向现有数据库执行 SQL，重复执行可能产生主键冲突。
- 不恢复数据库也可以直接启动，后端启动时会通过 Alembic 自动创建或升级 `data/app.db` 到最新结构。
- 数据库备份只包含业务表数据，不包含上传的原始资料文件、头像文件和向量索引；如需完整演示资料与对话，可重新上传资料或运行演示数据脚本。

可选：在后端已启动且 `.env` 已配置云端密钥后，生成演示数据（Go 与 MySQL 技术栈及示例对话）：

```bash
.venv/bin/python scripts/seed_demo.py
```

已有资料时如需重建：

```bash
.venv/bin/python scripts/seed_demo.py --reset
```

## 六、启动项目

在项目根目录执行：

```bash
./scripts/start.sh
```

脚本会依次启动：

- 后端 FastAPI：`http://127.0.0.1:8000`
- 前端 Vite：`http://127.0.0.1:5173`

启动成功后终端会输出本机访问地址和局域网访问地址。浏览器打开：

```text
http://127.0.0.1:5173
```

说明：

- 首次启动如果没有 `.env`，脚本会自动生成 `.env`，此时请回到第四节第 4 步填写 API Key 后重启。
- 已在监听端口会自动跳过，不会重复启动。
- 后端日志：`logs/backend.log`
- 前端日志：`logs/frontend.log`
- 进程号文件：`.run/backend.pid`、`.run/frontend.pid`

也可以只启动单个服务：

```bash
./scripts/start.sh backend    # 仅启动后端 8000
./scripts/start.sh frontend   # 仅启动前端 5173
```

### 停止项目

```bash
./scripts/stop.sh
```

该脚本只会停止由 `scripts/start.sh` 记录的进程。

## 七、功能验证建议

启动并打开 `http://127.0.0.1:5173` 后，可按以下顺序验证核心功能：

1. 登录后进入“学习方向”或“技术栈库”，确认内置工种与技术栈模板可见。
2. 新建或进入一个技术栈，上传 PDF / Markdown / TXT 资料或粘贴网页链接，等待解析与索引完成。
3. 调整章节，确认章节列表、状态和进度显示正常。
4. 进入“开始对话”，尝试文字提问、语音输入、出题、评阅、三级解锁和随堂小测。
5. 点击“视频对话”进入语音通话页，验证双栏对话记录、光球状态、字幕、音色切换、麦克风暂停/恢复与停止朗读。
6. 结束对话时选择“评估本次学习成果并保存对话”，确认直接进入评估详情页，并在“学习评估”列表查看历史和趋势。
7. 在“学习记录”中回看历史对话，在个人主页查看账号信息。

## 八、常见问题

**1. 启动提示缺少 `.venv`**

未创建 Python 虚拟环境或虚拟环境不完整，请回到第四节第 2 步重新安装。

**2. 后端启动失败，日志提示依赖或端口错误**

查看 `logs/backend.log`。如果 8000 端口已被其他程序占用，请先关闭占用程序，或修改启动命令中的端口并同步调整前端代理配置。

**3. 前端提示接口 401 或无法登录**

确认 `.env` 中的 `DEV_LOGIN=true`，或者正确配置 GitHub OAuth 的 `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`、`GITHUB_REDIRECT_URI` 及 `WHITELIST_LOGINS`。修改 `.env` 后需要重启后端。

**4. 资料上传或对话提示模型调用失败**

检查 `LLM_API_KEY`、`DASHSCOPE_API_KEY` 是否填写正确、账户是否有余额、网络是否能够访问对应 API。语音接口失败时仍可使用文字输入继续对话。

**5. 首次索引资料卡住或下载嵌入模型失败**

确认网络可以访问 Hugging Face，或设置：

```bash
export HF_ENDPOINT=https://hf-mirror.com
```

然后重新启动后端并重试资料索引。

**6. 麦克风无法使用**

浏览器只允许在安全上下文使用麦克风：本机 `http://127.0.0.1:5173` 可用；通过局域网 `http://<本机 IP>:5173` 访问时浏览器会禁用麦克风，此时可以使用文字输入。局域网语音需要配置 HTTPS。

**7. 抓取网页失败**

检查目标网址是否可访问，避免抓取本机和内网地址；如本机网络需要代理，在 `.env` 设置 `OUTBOUND_PROXY` 后重启后端。

## 九、验证脚本（可选）

源码中包含以下自测脚本，可按需运行：

```bash
.venv/bin/python scripts/smoke_migrations.py   # 数据库迁移与模型一致性
.venv/bin/python scripts/smoke_retrieval.py    # 解析、切块、嵌入与混合检索
.venv/bin/python scripts/smoke_chat.py         # 出题、评阅、解锁、答疑链路
.venv/bin/python scripts/smoke_speech.py       # 语音识别与语音合成链路
.venv/bin/python scripts/smoke_loop.py         # 完整闭环验证（约 5 分钟）
```

运行完整闭环和语音测试前，请确保 `.env` 已填写有效的 DeepSeek 与百炼 API Key，并具备外网访问能力。
