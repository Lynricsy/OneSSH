<div align="center">

<img src="web/public/logo.svg" alt="OneSSH" width="88" height="88" />

# OneSSH

**面向 AI Agent 的集中式 SSH 网关**

一个 Go 二进制，同时提供无状态 Streamable HTTP MCP、OAuth 2.1 授权、管理 API、实时活动流和浏览器终端。

[![CI](https://github.com/Lynricsy/OneSSH/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Lynricsy/OneSSH/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Lynricsy/OneSSH?display_name=tag&sort=semver&label=release&color=0d9488)](https://github.com/Lynricsy/OneSSH/releases/latest)
[![License](https://img.shields.io/github/license/Lynricsy/OneSSH?color=0d9488)](LICENSE)
[![Go](https://img.shields.io/github/go-mod/go-version/Lynricsy/OneSSH?logo=go&logoColor=white&color=00ADD8)](go.mod)
[![Code size](https://img.shields.io/github/languages/code-size/Lynricsy/OneSSH?color=64748b)](https://github.com/Lynricsy/OneSSH)

[![Last commit](https://img.shields.io/github/last-commit/Lynricsy/OneSSH?color=64748b)](https://github.com/Lynricsy/OneSSH/commits/main)
[![Commit activity](https://img.shields.io/github/commit-activity/m/Lynricsy/OneSSH?color=64748b)](https://github.com/Lynricsy/OneSSH/pulse)
[![Issues](https://img.shields.io/github/issues/Lynricsy/OneSSH?color=64748b)](https://github.com/Lynricsy/OneSSH/issues)
[![Stars](https://img.shields.io/github/stars/Lynricsy/OneSSH?style=flat&label=stars&color=f59e0b)](https://github.com/Lynricsy/OneSSH/stargazers)

[![GHCR](https://img.shields.io/badge/ghcr.io-lynricsy%2Fonessh-2dd4bf?logo=docker&logoColor=white)](https://github.com/Lynricsy/OneSSH/pkgs/container/onessh)
[![Docker Hub](https://img.shields.io/badge/docker.io-lynricsy%2Fonessh-2dd4bf?logo=docker&logoColor=white)](https://hub.docker.com/r/lynricsy/onessh)
[![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP-0d9488)](#mcp-接入)
[![OAuth](https://img.shields.io/badge/OAuth-2.1%20%2B%20S256%20PKCE-0d9488)](#两种凭据)
[![Platform](https://img.shields.io/badge/platform-Linux%20%C2%B7%20macOS%20%C2%B7%20Windows%20%C2%B7%20FreeBSD-334155)](#本地开发)
[![Arch](https://img.shields.io/badge/arch-amd64%20%C2%B7%20arm64-334155)](#持续集成与镜像)
[![CGO](https://img.shields.io/badge/CGO-free-334155)](#本地开发)

</div>

---

## 为什么需要它

让 Agent 直接持有 SSH 私钥，安全性并非无解——`authorized_keys` 的 `command=`、`from=`、`restrict`、`permitopen=`，以及 CA 证书的有效期和 principals，都能实打实地收窄一把钥匙。真正的问题是这些控制点**分散在每一台主机上**：调整一次授权要遍历所有机器，撤销同理；而 sshd 的日志只到会话粒度，看不出 Agent 究竟读写了哪些文件。OneSSH 把这些控制点收敛到网关一侧：

- **凭据不出网关。** 私钥和密码由 32 字节主密钥经 AES-256-GCM 加密存储，只在建立 SSH 连接时解密，Agent 永远拿不到明文。
- **权限可收敛。** 每个令牌绑定一组主机；执行权限与主机配置管理权限彼此独立，默认关闭后者。
- **随时可撤销。** 令牌是网关侧的一行记录，删掉即失效，不需要登录每台机器轮换 `authorized_keys`。
- **全程留痕。** 每次调用、每次权限拒绝都写审计；`exec`、`exec_many` 与 `job_start` 另有逐次命令记录，可查看真实退出码和 stdout / stderr。文件正文和编辑内容只记长度摘要。

对 Agent 侧则是一个标准 MCP 服务：`exec`、`file_read`、`file_edit`、`grep`、`find`、`memory_remember`、`memory_recall` 等工具开箱即用；运维事实按主机跨会话持久保存。

## 快速开始

```sh
export ONESSH_MASTER_KEY="$(openssl rand -hex 32)"
export ONESSH_ADMIN_PASSWORD='replace-with-a-strong-password'

docker compose up -d
curl --fail http://localhost:8866/healthz
```

默认的 `docker-compose.yml` 会直接拉取 `ghcr.io/lynricsy/onessh:latest`，无需在部署机器上构建镜像。

打开 <http://localhost:8866/>，然后：

1. 用 `ONESSH_ADMIN_PASSWORD` 登录控制台。
2. 在**密钥**页生成 ed25519 密钥或导入 OpenSSH 私钥；受口令保护的私钥在导入时填写口令，网关解密后改由主密钥加密保存，口令本身不落库。也可以直接用主机密码。
3. 在**主机**页添加目标并点击「测试」，首次连接会记录 TOFU 指纹；目标无法直达时，可选择已配置主机作为跳板。
4. 在**令牌**页创建 Agent 令牌并选择执行范围；或者让支持 MCP OAuth 的客户端直接连 `/mcp`，在授权页勾选同样的主机与权限。
5. 手工令牌的明文只显示一次，立刻复制进 Agent 的安全配置。

> [!WARNING]
> 主密钥丢失后，已加密的 SSH 密钥和密码**无法恢复**。生产环境必须持久化保存主密钥，不要每次启动重新生成。

不想让主密钥出现在环境变量里，可以改用 Docker secrets：把密钥写入 `master.key`，把 `ONESSH_MASTER_KEY` 置空，再叠加一个 `compose.secrets.yml`：

```yaml
services:
  onessh:
    environment:
      ONESSH_MASTER_KEY_FILE: /run/secrets/onessh_master_key
    secrets:
      - onessh_master_key
secrets:
  onessh_master_key:
    file: ./master.key
```

```sh
# 已有部署：把当前主密钥原样写入文件，切勿重新生成，否则已加密凭据无法解密。
# 全新部署把第一行换成：(set -C; umask 077; openssl rand -hex 32 > master.key) &&
# set -C 拒绝覆盖已存在的 master.key；任一步失败都不会继续。
# 之后把 ONESSH_MASTER_KEY 置空：与文件互斥，但 compose 仍要求该变量已定义，down 等命令也一样。
(set -C; umask 077; printf '%s\n' "${ONESSH_MASTER_KEY:?请先导出当前主密钥}" > master.key) &&
  export ONESSH_MASTER_KEY= &&
  docker compose -f docker-compose.yml -f compose.secrets.yml up -d
```

停服不会删数据；只有确实要清空数据库和密钥时才带 `-v`：

```sh
docker compose down      # 保留数据卷
docker compose down -v   # 连数据一起删除
```

### 升级

控制台左上角版本号旁出现「可更新」提示时，按部署方式升级（数据目录在新版本启动时自动迁移）：

- **Docker Compose**：默认的 `docker-compose.yml` 使用 `latest` 标签。只 `pull` 不会替换正在运行的容器，要再 `up -d` 用新镜像重建：

  ```sh
  docker compose pull
  docker compose up -d
  ```

  如果把 `image` 固定成了具体版本标签，先改成新标签再执行。
- **二进制**：从 [Releases](https://github.com/Lynricsy/OneSSH/releases) 下载对应平台的压缩包，用 `checksums.txt` 校验后替换旧二进制并重启服务。

更新提示由浏览器直接查询 GitHub 最新发布，每 12 小时一次，网关服务器不发起对外请求；可在「系统设置 → 偏好」关闭。

## 架构

```mermaid
flowchart LR
    subgraph clients["客户端"]
        direction TB
        Agent["AI Agent"]
        Browser["浏览器控制台"]
    end

    Gateway["OneSSH 网关<br/>单个 Go 二进制 · :8866"]

    subgraph state["本地状态"]
        direction TB
        DB[("SQLite<br/>/data/onessh.db")]
        Art["命令输出与 artifacts<br/>/data/command-runs · /data/artifacts"]
    end

    subgraph remote["远端主机"]
        direction TB
        H1["SSH 主机 A"]
        H2["SSH 主机 B"]
    end

    Agent -->|"无状态 Streamable HTTP<br/>OAuth 2.1 / Bearer"| Gateway
    Browser -->|"REST · SSE · WebSocket"| Gateway
    Gateway --> DB
    Gateway --> Art
    Gateway -->|"SSH · SFTP"| H1
    Gateway -->|"SSH · SFTP"| H2

    classDef gw fill:#0d9488,stroke:#0f766e,color:#ffffff
    class Gateway gw
```

后端只用 Go 标准库的 HTTP 路由，配合 `modelcontextprotocol/go-sdk`、`x/crypto/ssh`、`pkg/sftp` 和 CGO-free 的纯 Go SQLite。前端是 React 18 + React Router 7 + TanStack Query + Tailwind CSS v4，在 Radix UI 之上自建组件体系（浅色 / 深色 / 跟随系统三档主题），终端用 Ghostty Web 的 WASM + Canvas 实现，图表用 Recharts，最后由 `go:embed` 整体打进二进制——部署物就是一个文件。

## 能力总览

| 领域 | 能力 |
|---|---|
| **连接** | SSH 主机与 OpenSSH 密钥管理，密码与密钥两种认证；连接复用与 keepalive |
| **凭据** | 私钥与密码经 AES-256-GCM 加密存储，仅在建立 SSH 连接时解密 |
| **信任** | TOFU 主机指纹，指纹变更直接拒绝连接，重装后需在 WebUI 显式重置 |
| **授权** | MCP OAuth 2.1 授权码流程：S256 PKCE、动态客户端注册、刷新令牌轮换、授权时选择主机范围 |
| **执行** | 持久 cwd/env 的命令会话、超时控制、并发批量执行、大输出转 artifact |
| **任务** | 后台任务的启动、状态、日志与终止，远端不留常驻组件 |
| **文件** | SFTP 读取、写入（已有文件原地覆盖，保留 inode、符号链接、硬链接、属主与权限；新文件原子落盘）、`expected_sha256` 乐观锁编辑、目录浏览、跨主机传输 |
| **搜索** | `grep` / `find` 优先调用远端 ripgrep / fd，缺失时使用临时静态 helper 或纯 SFTP 自动降级 |
| **多媒体** | PNG、JPEG、GIF 首帧、WebP 的查看与缩放 |
| **监控** | Linux CPU、内存、负载、磁盘指标采集，保留 7 天 |
| **记忆** | 每台主机独立 bank + 全局 bank；FTS5、重要度与时近度混合召回，可选 OpenAI 兼容语义向量 |
| **控制台** | React 管理界面、多服务器文件管理（多标签与双栏、跨主机复制/移动、在线编辑、压缩解压、预览）、常驻多会话终端与分屏、服务器档案、主机分布地图、记忆筛选与删除、SSE 实时活动流 |
| **审计** | 结构化审计记录，保留调用令牌名称与 ID；文件正文与编辑内容只留长度摘要 |

> [!NOTE]
> **目标主机平台要求**：OneSSH 服务端可部署在 Linux / macOS / Windows / FreeBSD 上，但被管理的远程 SSH 目标主机当前默认要求 POSIX shell（`exec`、`exec_many`、`job_start`）与 Linux `/proc`（`host_status` 监控）。连接 Windows OpenSSH 目标主机时，目前仅 SFTP 相关工具（`file_*` 及降级为纯 SFTP 的 `grep`/`find`）可用。

## MCP 接入

端点固定为 `/mcp`：

```text
http://localhost:8866/mcp
```

端点采用无状态 Streamable HTTP：每个请求独立鉴权，响应可按协议使用请求级 SSE；不依赖 `MCP-Session-Id`。

`initialize` 响应会提供服务器级 `instructions`，提示 Agent 在主机任务前按需召回、在确认长期有效事实后写入、禁止保存秘密、校验记忆时效，并在事实变化时更新或删除旧记录。是否自动注入模型上下文取决于 MCP 客户端实现。

### 两种凭据

<table>
<tr><th>OAuth 2.1<br/><sub>推荐</sub></th><th>手工令牌<br/><sub>兼容</sub></th></tr>
<tr valign="top">
<td>

客户端通过资源元数据自动发现内置授权服务器，用 S256 PKCE 走授权码流程。管理员登录后在授权页选择全部主机、指定主机以及是否给出主机管理权限。

访问令牌 1 小时有效，刷新令牌 30 天有效且**每次使用都会轮换**。刷新原地续期同一条令牌记录：令牌页每个授权只占一行，按令牌保存的会话目录、后台任务归属在刷新后保持不变；无法再刷新的授权由每小时的定期清理移除。

</td>
<td>

给不能执行 OAuth 流程的客户端使用。在**令牌**页创建后，弹窗会给出已填好令牌的常见客户端配置；所有请求携带：

```http
Authorization: Bearer osh_...
```

</td>
</tr>
</table>

### 客户端配置

```json
{
  "mcpServers": {
    "onessh": {
      "type": "streamable-http",
      "url": "http://localhost:8866/mcp",
      "headers": {
        "Authorization": "Bearer osh_REPLACE_ME"
      }
    }
  }
}
```

具体字段名取决于 MCP 客户端。若客户端没有独立的 `headers` 配置，需要通过它的 HTTP transport 注入 `Authorization`。控制台**令牌**页顶部给出本实例的 MCP 地址与 Claude Code、Codex 等客户端的现成写法。

### 脚本直接调用

`/mcp` 本身就是 HTTP 上的 JSON-RPC：端点无状态，不需要先 `initialize`，脚本或 CI 里用手工令牌即可直接列出与调用工具，权限、命令策略和审计与 Agent 调用完全一致，不另开一套 REST 接口。请求须声明 `Accept: application/json, text/event-stream`，响应以 SSE 的 `data:` 行返回：

```sh
ONESSH_TOKEN=osh_REPLACE_ME
mcp() {
  curl -sS http://localhost:8866/mcp \
    -H "Authorization: Bearer $ONESSH_TOKEN" \
    -H 'Content-Type: application/json' \
    -H 'Accept: application/json, text/event-stream' \
    -d "$1" | sed -n 's/^data: //p'
}

mcp '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | jq -r '.result.tools[].name'
mcp '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"hosts_list","arguments":{}}}' | jq '.result.structuredContent'
mcp '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"exec","arguments":{"host":"web-1","command":"uptime"}}}' | jq '.result.structuredContent'
```

<details>
<summary><b>从本机上传二进制文件</b></summary>

`file_upload` 只申请一次性上传凭据，不会读取客户端磁盘。Agent 需要能在文件所在的机器上执行 `curl` 或发送 HTTP 请求。只有远程 MCP 工具时可改用 WebUI 的文件管理上传；文件已在另一台授权主机上时用 `file_transfer`。`file_write` 用于整份 UTF-8 文本，不会解码 Base64。

沿用上面的 `mcp` 函数和令牌。假设当前目录有 `build.tar.gz`，令牌可访问 `web-1`，本机已安装 `jq`、`sha256sum` 和 `curl`。示例中网关与上传端点均在 `http://localhost:8866`，部署时请换成实际的同一个 HTTPS 来源。

```sh
upload_build() {
  digest=$(sha256sum build.tar.gz) || return 1
  ticket=$(mcp "$(jq -nc --arg hash "${digest%% *}" '{
    jsonrpc:"2.0", id:4, method:"tools/call",
    params:{name:"file_upload", arguments:{host:"web-1", path:"~/build.tar.gz", sha256:$hash}}
  }')" | jq -e '.result.structuredContent | select(.upload_token != null)') || return 1
  url=$(printf '%s' "$ticket" | jq -r '.upload_url') || return 1
  [ "$url" = 'http://localhost:8866/mcp/uploads' ] || return 1
  printf '%s' "$ticket" | jq -r '"Authorization: Bearer " + .upload_token' |
    curl --fail-with-body -sS -H @- -T build.tar.gz "$url"
}
upload_build
```

`PUT /mcp/uploads` 直接接收原始文件，要求 `Content-Length`，最大 8 GiB。成功返回 `bytes` 和网关计算的 `sha256`。申请时可省略 `sha256`；传入时，摘要不符返回 422，原文件不变。上传会自动创建父目录，写完临时文件再替换目标，**会换 inode，末级符号链接会被替换**，与原地编辑不同。

- `upload_token` 仅用于该主机和路径，须在 5 分钟内开始上传，失败后重新申请。不要把它放进 URL、日志或聊天回复。不要把长期 MCP 令牌发到上传地址。
- 上传前和替换目标前都会复查令牌、主机和路径策略。审计中的 `file_upload` 表示签发，`file_upload_put` 才是实际上传结果。禁用 `files` 组同时禁止两步。
- 票据保存在内存中，重启失效；反向代理须将两步转给同一实例。生产环境设置 `ONESSH_PUBLIC_URL` 并转发 `/mcp/uploads`。Nginx 可在上传路径设置 `proxy_request_buffering off;`、`client_max_body_size 8g;`，按链路调整超时，避免代理先缓存整个文件导致票据过期。

</details>

<details>
<summary><b>OAuth 端点与生产部署要求</b></summary>

客户端会自动发现以下端点：

```text
/.well-known/oauth-protected-resource/mcp
/.well-known/oauth-authorization-server
/oauth/register
/oauth/authorize
/oauth/token
```

生产环境必须通过 HTTPS 暴露这些端点，并把 `ONESSH_PUBLIC_URL` 设为浏览器和 MCP 客户端实际访问的来源地址。只有 `localhost` 或回环地址的回调 URI 允许使用 HTTP。

</details>

### 服务器图标

设置 `ONESSH_PUBLIC_URL` 后，`initialize` 返回的 `serverInfo` 会带上 `icons`（MCP 2025-11-25 起的字段），指向与 `/mcp` 同源的 `/logo.png`：

```json
"icons": [{ "src": "https://ssh.example.com/logo.png", "mimeType": "image/png", "sizes": ["256x256"] }]
```

用 PNG 而非 SVG 是为了互操作性：规范只要求支持渲染图标的客户端必须认 `image/png` 与 `image/jpeg`，SVG 与 WebP 仅为 SHOULD。`src` 必须是绝对 URI，而 `initialize` 时拿不到请求上下文推导地址，所以未配置 `ONESSH_PUBLIC_URL` 时不发布图标。客户端是否渲染由客户端决定。

### 交互卡片（MCP Apps）

OneSSH 提供 32 张 [MCP Apps](https://modelcontextprotocol.io/) 交互卡片。`file_upload` 的结果含一次性凭据，不提供卡片，也不允许卡片回调。支持该扩展的客户端（ChatGPT 网页版、Claude 网页版与桌面版、MCPJam Inspector 等）会把其他工具结果直接渲染成卡片：命令输出带行号与折叠、文件编辑显示彩色 diff、目录可以点进去、资源指标画成用量条、图片直接显示。

实现方式是标准的三件套，不依赖任何厂商私有协议：

- 每个工具在 `tools/list` 里带 `_meta.ui.resourceUri`，指向 `ui://onessh/<工具名>?v=<内容哈希>`。
- 同时附带旧版 `openai/outputTemplate` 别名，指向同一份正文的 `text/html+skybridge` 版本，供只认旧字段的 ChatGPT 版本读取。这份旧版资源走 URI 模板发布：按 URI 能读到，但不会出现在 `resources/list` 里，标准客户端看到的仍是干净的 32 条。
- 对应资源以 `text/html;profile=mcp-app` 返回一份**完全自包含**的 HTML：样式与脚本全部内联，`_meta.ui.csp` 声明不访问任何外部域，宿主据此把 iframe 的 CSP 收到最紧。卡片不申请专用沙箱源（不发布 `ui.domain`）：正文自包含、不读写任何存储，没有需要稳定独立来源的理由。
- 卡片通过 `postMessage` 上的 JSON-RPC 与宿主通信：`ui/initialize` 握手、`ui/notifications/tool-result` 接收结果、`ui/notifications/size-changed` 自适应高度，并跟随宿主下发的主题与设计令牌自动切换深浅色。

卡片内的交互**只做只读导航**：翻页、进入子目录、预览文件、刷新任务与指标、复制、全屏。执行命令、写文件、删除主机、修改记忆等有副作用的工具在 `_meta.ui.visibility` 中不带 `app`，卡片自身也有白名单拦截，不会从界面上被触发。

设置 `ONESSH_MCP_APPS=off` 可以完全关闭卡片：工具的 `_meta` 与全部 `ui://` 资源都不再发布，工具本身不受影响。被 `ONESSH_DISABLED_TOOLS` 关掉的工具组同样不再发布对应卡片——卡片按工具名发布，留着只会指向一个调用不到的工具。

### 工具清单

表中的「工具组」同时是 `ONESSH_DISABLED_TOOLS` 的取值：列进去的组既不出现在 `tools/list`，也不出现在服务器 `instructions` 里。

| 类别 | 工具组 | 工具 |
|---|---|---|
| 主机 | `hosts` | `hosts_list` · `hosts_manage_list` · `host_create` · `host_update` · `host_test` · `host_reset_fingerprint` · `host_delete` |
| 执行 | `exec` | `exec` · `session_env` · `output_read` |
| 批量执行 | `fanout` | `exec_many` |
| 后台任务 | `jobs` | `job_start` · `job_list` · `job_status` · `job_logs` · `job_kill` |
| 文件 | `files` | `file_read` · `file_write` · `file_edit` · `file_list` · `file_transfer` · `file_upload` |
| 搜索 | `search` | `grep` · `find` |
| 监控 | `monitor` | `host_status` |
| 多媒体 | `image` | `image_view` |
| 记忆 | `memory` | `memory_remember` · `memory_recall` · `memory_list` · `memory_update` · `memory_forget` · `memory_stats` · `memory_sleep` |

常用编码工具是完整对齐的：`file_read`、`file_write`、`file_edit`、`exec`、`grep`、`find`、`file_list` 分别对应 read、write、edit、bash、grep、find、ls。

Agent 自带记忆系统时，用 `ONESSH_DISABLED_TOOLS=memory` 让网关只做 SSH 运维；关闭仅影响 MCP 暴露面，WebUI 的记忆页与 `/api/v1/memories` 仍可查看与清理既有记忆。多 Agent 共用同一实例时，可在令牌创建/更新或 OAuth 同意页按相同工具组再收紧：对该 Bearer 隐藏 `tools/list`、拒绝 `tools/call` 并记审计，无需重启进程；有效禁用为进程级与令牌级的并集。

`GET /api/v1/tool-groups` 返回可选工具组。`PUT /api/v1/tokens/{id}` **全量替换**令牌的名称、主机范围与工具组，不是部分更新：请求应提交 `name`、`all_hosts`、`manage_hosts`、`host_ids` 和 `disabled_tools`；未提供的布尔字段按 `false`、列表按空列表处理。`all_hosts=true` 时忽略 `host_ids`。命令策略是例外：省略 `command_policy` 时保留原策略，显式提交 `{"mode":"off"}` 才清除，这样旧客户端不会静默关掉安全收紧。编辑当前 OAuth 访问令牌也会同步其尚未使用、未撤销的刷新令牌，使后续刷新继承更新后的权限。

工具组限制不是主机操作沙箱：保留 `exec` 仍可通过命令读写文件，`fanout` 和 `jobs` 也有独立的命令执行入口。不要仅靠禁用 `files` 或 `exec` 一组来实现主机只读权限；远程账号本身仍应遵循最小权限原则。

`file_edit` 支持 `expected_sha256` 乐观锁，冲突时应重新读取。大输出会返回 `artifact_id`，再用 `output_read` 分段读取或正则过滤。
主机配置支持可选的 `jump_host`（REST/MCP 输入使用跳板主机名，列表输出仍以稳定 ID 关联）。连接会复用连接池中的跳板并通过 SSH TCP 隧道到达目标，对命令、文件、任务、终端和监控工具透明；最多串联 5 级且禁止成环。被其他主机依赖的跳板不能直接删除，需先把依赖者改回直连或切换到其他跳板。
`hosts_list` 会返回每台授权主机的 `tags`（无标签时为 `[]`），普通执行令牌无需 `manage_hosts` 即可据此按环境或用途筛选目标；标签本身的增删改仍归主机管理工具。
主机可在 WebUI 主机列表的「⋯」菜单中归档（REST：`POST /api/v1/hosts/{id}/archive`、`/unarchive`）。归档保留配置、凭据、令牌授权、记忆与历史记录，但会断开连接池中的连接、停止监控轮询、停止刷新其后台任务，并对所有令牌隐藏：`hosts_list` 不再返回它，按主机或 `job_id` 调用的 MCP 工具返回 `host archived`；`hosts_manage_list` 以 `archived` 字段标出。仍被未归档主机用作跳板的主机不能归档，跳板处于归档状态时其依赖者也不能取消归档。取消归档后一切恢复，运行中任务的 7 天失联判定从取消归档时刻重新起算。

WebUI 的「活动」页会为每次 `exec`、`job_start`，以及 `exec_many` 中的每台目标主机生成独立 `run_id`。点击对应审计记录即可从右侧查看真实退出码和输出。记录先进入 `running`，再按真实退出码落为成功、失败、超时、取消或失联；同步命令的 stdout / stderr 分开保存并支持分段读取，后台任务页可增量查看合并日志。网关异常重启时，无法确认结果的同步命令会明确标为失联，远端仍可能继续运行的后台任务则由后续状态刷新收敛。


记忆按 `host_id` 绑定到主机 bank；主机改名不会丢失，删除主机时对应记忆一并清理。不带 `host` 写入或召回全局 bank；指定主机召回时会同时合并该主机与全局记忆。`memory_sleep` 不调用 LLM，只执行确定性去重、长期未使用记忆衰减和低分旧记忆清理。正文参数在审计中只记录长度。

默认召回使用 trigram FTS5、重要度和 72 小时时近度衰减。配置 OpenAI 兼容 embedding 后自动加入余弦相似度；embedding 写入或查询失败会记录服务端日志并退化到纯 FTS，不中断 Agent 调用。

<details>
<summary><b>搜索的原生路径、临时 helper 与 SFTP 降级</b></summary>

`grep` 和 `find` 优先在目标主机上运行 `rg` 与 `fd`（Debian 的 `fdfind` 也识别），保留原生性能。命令不可用且目标为 Linux amd64/arm64 时，OneSSH 会经 SFTP 上传一个随机命名的临时静态 helper，在远端本地完成遍历；helper 启动即自删除，网关在运行结束后也会再次清理，不安装任何常驻组件。

`/tmp` 不可写、禁止执行、平台不受支持或 helper 基础设施失败时，会自动切换到纯 SFTP + Go 实现。两条降级路径共享同一搜索内核：遵循项目内的忽略文件，跳过二进制、大文件和符号链接，并保留 30 秒搜索超时、256 KiB 输出上限和 100,000 项遍历上限。可设置 `ONESSH_SEARCH_HELPER=off` 禁用临时 helper。

结构化结果里的 `engine` 字段标明实际路径：原生为 `rg` / `fd`，远端临时遍历为 `helper`，最终降级为 `sftp`。降级时返回 `warning`，说明临时文件行为或纯 SFTP 的性能影响。

</details>

### 命令策略（护栏，不是沙箱）

`exec`、`exec_many`、`job_start` 的命令原文会在创建执行记录、取 SSH 连接之前先过一层策略；`host_test` 固定执行的 `uptime` 同样受策略约束，没有绕过白名单的执行入口。`session_env.set` 与 `job_start.env` 的变量名也会检查，避免用 `PATH`、`BASH_ENV`、`LD_PRELOAD` 改变下一条命令的解释方式。拒绝规则同时匹配命令原文、去首尾空白与 NUL 截断前缀及其叠加形式，`^` 锚定的规则不会被前导换行或 NUL 填充绕过；白名单规则自动按整条命令（含去首尾空白）锚定并直接拒绝含 NUL 字节的命令，`^git fetch` 只放行 `git fetch` 本身，不会放行 `git fetch && …`。注意 Go 正则的 `.` 默认不跨行，覆盖 heredoc 这类多行命令需写 `(?s)`。默认关闭，命令与敏感键的判定行为不变；环境变量键名始终要求合法 shell 标识符（`[A-Za-z_][A-Za-z0-9_]*`），该校验与档位无关（`session_env` 此前已有，`job_start.env` 为本次新增）。

| 档位 | 行为 |
|---|---|
| `off`（默认） | 完全不检查，规则即使存在也不生效 |
| `deny` | 只拒绝命中 `ONESSH_COMMAND_DENY` 的命令；拒绝规则为空时等同于 `off` |
| `allow` | 白名单：必须命中 `ONESSH_COMMAND_ALLOW` 才放行；空白名单等于拒绝全部命令 |

```sh
# 一行一条 Go 正则，空行与 # 开头的行忽略；非法正则在启动时直接报错，不会静默跳过
export ONESSH_COMMAND_POLICY=deny
export ONESSH_COMMAND_DENY='rm\s+-rf\s+/(?:\s|$)'
export ONESSH_COMMAND_DENY="$ONESSH_COMMAND_DENY
docker\s+system\s+prune"
# 只对 allow 档有意义；allow 档下拒绝规则仍优先
export ONESSH_COMMAND_ALLOW='^uptime$'
# 在内置敏感键之外追加（逗号分隔，大小写不敏感）
export ONESSH_COMMAND_ENV_KEYS='HTTP_PROXY,HTTPS_PROXY'
```

内置敏感键按「让后续进程加载或执行额外代码」的标准收录了常见的键（名单并不穷尽，`ONESSH_COMMAND_ENV_KEYS` 可追加）：`PATH`、`ENV`、`BASH_ENV`、`SHELLOPTS`、`BASHOPTS`、`PROMPT_COMMAND`、`PS4`、`IFS`、`LD_PRELOAD`、`LD_LIBRARY_PATH`、`LD_AUDIT`、`GCONV_PATH`、`PYTHONSTARTUP`、`PYTHONPATH`、`PYTHONHOME`、`PERL5OPT`、`PERL5LIB`、`RUBYOPT`、`RUBYLIB`、`NODE_OPTIONS`、`GIT_SSH`、`GIT_SSH_COMMAND`、`GIT_EXEC_PATH`、`GIT_CONFIG_GLOBAL`、`GIT_CONFIG_SYSTEM`、`GIT_CONFIG_COUNT`、`GIT_CONFIG_PARAMETERS`、`JAVA_TOOL_OPTIONS`、`_JAVA_OPTIONS`、`JDK_JAVA_OPTIONS`、`SSH_ASKPASS`、`SUDO_ASKPASS`、`OPENSSL_CONF`、`SSL_CERT_FILE`、`HOSTALIASES`、`BASH_XTRACEFD`。环境变量名必须是合法 shell 标识符（`[A-Za-z_][A-Za-z0-9_]*`）；`job_start.env` 与 `session_env` 都按这个规则拒绝 `PATH; export ...` 之类的键名，避免把变量名拼进远端脚本时注入命令。启用策略后 `exec` 每次执行前还会复查已有会话环境，残留这些键会直接拒绝，先用 `session_env` 的 `unset` 删除即可恢复（拒绝文案按实际存储的键名指认）。

令牌级策略只能收紧实例级策略，二者按逻辑 AND 组合：任何一层的拒绝规则命中都会拒绝；处在 `allow` 档的每一层都必须放行。实例级的拒绝规则不会被令牌的 `off`/`deny` 放宽，令牌的 `allow` 也只是在实例白名单之上继续收窄。WebUI 的令牌创建/编辑与 OAuth 同意页都可以配置，REST 形状为：

```json
{"command_policy": {"mode": "deny", "deny": ["rm\\s+-rf"], "allow": []}}
```

`PUT /api/v1/tokens/{id}` 对名称/主机/工具组仍是全量替换；`command_policy` 省略或为 `null` 时保留原策略（避免旧客户端静默清空），显式提交一个规范化后为 `off` 的策略才清除——包括 `{"mode":"off"}`、空对象 `{}` 或仅含空白规则的列表。OAuth 刷新令牌会继承签发时的策略以及之后的管理面更新。

被策略拒绝的调用不会创建命令执行记录或后台任务，审计中标为 `outcome=denied` 并记录 `deny_reason`（策略层级与拒绝原因：命中的规则，或白名单为空/未命中）。`GET /api/v1/audit?outcome=denied` 可筛选；WebUI「活动与审计」页把「策略拒绝」与执行失败分开显示，实时事件的 `tool_call` 载荷带 `denied=true`。服务器 `instructions` 也会说明「被拒绝不是连接失败，原样重试不会成功」，避免模型把策略拦截当成主机故障反复重连。

**它不是安全边界。** 规则只匹配网关收到的原始命令/环境变量名，不做 shell 解析，也不理解引号拼接、变量展开、管道或 `sh -c`：`r""m -rf /`、`echo ... | base64 -d | sh` 等都能绕过。它拦的是手滑和明文 prompt injection 里明着写的危险命令，不防有意构造绕过的攻击者；后者应在目标机使用 `ForceCommand` 或受限账号。命令策略不覆盖 `file_write`、`file_edit` 等文件写入能力（由下面的路径策略负责），也不覆盖管理员使用的 WebUI 终端。`file_write` 与 `allow` 档组合有一条值得点破的链路：写 `/etc/environment` 或 `~/.pam_environment` 会在每次新 SSH 会话注入 `PATH`，让白名单命令执行攻击者放置的同名程序——需要封死这条链时，启用路径策略（内置规则已包含这两处），或把 files 工具组一并禁用。

### 路径策略（护栏，不是沙箱）

命令策略看不见文件工具：不开路径策略时，一次 `file_write` 就能写 `~/.ssh/authorized_keys`、`/etc/sudoers.d/…`、`/etc/cron.d/…`。路径策略在 `file_write` / `file_edit` / `file_upload` 的 `path` 与 `file_transfer` 的 `dst_path` 真正写入之前判定目标路径；`file_read` 与 `file_transfer` 的源路径没有副作用，不在范围内，`exec` 的工作目录与输出重定向仍交给命令策略。

| 档位 | 行为 |
|---|---|
| `off`（默认） | 完全不检查，不产生任何额外的 SFTP 请求，行为与引入策略之前一致 |
| `deny` | 目标的字面路径或真实路径落在任一规则之下即拒绝；未配置 `ONESSH_PATH_DENY` 时使用内置规则 |

```sh
export ONESSH_PATH_POLICY=deny
# 可选：一行一条，空行与 # 开头的行忽略；配置后整体替换内置规则
export ONESSH_PATH_DENY='/etc/sudoers
/etc/sudoers.d/
~/.ssh/authorized_keys
/srv/onessh/data/'
```

规则是绝对路径，或以 `~/` 开头（按目标主机的登录目录展开，即 SFTP 起始目录）；相对路径、`~user/…` 等写法启动即报错。匹配按路径分量：`/etc/ssh` 命中 `/etc/ssh` 与 `/etc/ssh/sshd_config`，不命中 `/etc/sshd`，末尾斜杠不影响语义。单列表上限 100 条、单条 512 字节。内置规则：`/etc/sudoers`、`/etc/sudoers.d`、`/etc/passwd`、`/etc/shadow`、`/etc/group`、`/etc/gshadow`、`/etc/pam.d`、`/etc/ssh`、`/etc/crontab`、`/etc/cron.d`、`/var/spool/cron`、`/etc/systemd/system`、`/etc/ld.so.preload`、`/etc/environment`、`/boot`、`/root`、`/proc`、`/sys`、`/dev`、`~/.ssh/authorized_keys`、`~/.ssh/authorized_keys2`、`~/.pam_environment`。需要让 Agent 维护 systemd 单元等场景时，复制这份列表删掉对应条目后写进 `ONESSH_PATH_DENY`。

**符号链接与 `..`**：只比字面路径时，远端先 `ln -s /etc /tmp/x` 再写 `/tmp/x/sudoers` 就能绕过。启用后网关会经 SFTP 逐级 `lstat` / `readlink` 解析目标（不依赖各家实现语义不一的 SFTP `REALPATH`），`..` 按链接目标的真实父目录回退，不存在的目录按写入时 `MkdirAll` 会新建的普通目录处理，并比对三种形态，任一命中即拒绝：字面路径、末级链接也解引用的真实路径，以及**实际改写的目录项**（真实父目录 + 未解引用的末级名）。第三种不可省：`file_transfer` 以 rename 落盘，rename 跟随父目录中的链接却不跟随末级链接，父目录与末级都是链接时前两种都可能不命中，被替换的却是受保护目录项。放行后不把字面路径交给远端再解析一遍：`file_write` / `file_edit` 原地覆盖已有文件、跟随末级链接，直接写已校验的真实路径，判定之后再改链接指向也改变不了落点；`file_transfer` 的 `MkdirAll`、临时文件与 rename 使用已校验的目录项；目标必须以文件名结尾，以 `/`、`/.`、`/..` 结尾的路径直接拒绝。`~` 规则同时按登录目录的字面与真实形态展开。每级前缀的 `lstat` 并发发出，常见路径只多一两个 SFTP 往返，遇到符号链接再多一轮。解析失败（权限不足、链接环）时按拒绝处理；连不上主机仍照常报连接错误。

**边界**：判定与写入之间远端仍可能被改动（TOCTOU），`exec` 也能写任何文件，所以它和命令策略一样只拦误操作与明文 prompt injection，不是沙箱。规则按目标主机上的路径匹配，不会自动包含 OneSSH 自己的数据目录——网关本身也被纳管时，把宿主机上数据卷的实际路径（例如 Docker 卷的挂载源，而不是容器内的 `/data`）加进 `ONESSH_PATH_DENY`，避免 Agent 用 `file_write` 改写 `onessh.db` 或主密钥文件。WebUI 的文件接口属于管理员操作，不受路径策略约束。被拒绝的调用审计为 `outcome=denied`，`deny_reason` 以「路径策略」开头；服务器 `instructions` 也会告诉模型不要改用符号链接或别名路径重试。

### 给 Agent 的说明层

工具选得对不对，取决于服务器把话说清楚了没有。OneSSH 在三处提供说明，都会随 `initialize` 和 `tools/list` 一次性交给客户端：

- **服务器 instructions**：网关整体工作协议——`hosts_list` 是所有 `host` 参数的唯一来源、`manage_hosts` 是独立权限、优先用专用工具而不是拿 `exec` 拼命令、长任务走 `job_start`、截断输出走 `output_read`、破坏性操作前先确认现状，以及记忆的读写与安全红线。启用命令策略时会额外告诉模型「被拒绝不是连接失败、原样重试不会成功」。说明按工具组拼装：`ONESSH_DISABLED_TOOLS` 关掉的组，其段落一并消失，避免提示词指向不存在的工具；命令策略段落提到的环境变量入口也会按当前启用的工具组裁剪。
- **工具 `description` 与 `title`**：每个工具写清适用场景、与相邻工具的取舍、默认值和硬上限、失败时该怎么办。
- **参数 `description` 与 `annotations`**：每个入参都有说明，每个工具都标注 `readOnlyHint` / `destructiveHint` / `idempotentHint` / `openWorldHint`，客户端据此决定是否需要用户确认。

`TestToolCatalogGivesAgentsEnoughContext` 把这套说明固化为契约：新增工具若缺标题、描述过短、没有注解或有参数没写说明，测试直接失败。注意 `jsonschema` 标签的首个空格前不能出现 `=`，否则 schema 推导会 panic。

### 权限模型

令牌的 `all_hosts` / `host_ids` 只约束命令、文件、任务这类**远程执行**工具能访问哪些主机。

记忆工具沿用同一主机授权：令牌可读写其 `host_ids` 范围内的主机 bank，不能通过记忆 ID 越权更新或删除其他主机记忆。全局 bank 对所有有效令牌开放读写；`memory_stats` 只返回当前令牌可见的 bank。

`manage_hosts` 是一项独立的全局配置管理权限，默认关闭，同时也是一项**高信任权限**：`host_create` / `host_update` 可写入任意 `addr:port` 的目标配置（只写配置、不建立连接），`host_test` 随即可对任意已配置主机建立真实 SSH 连接并透传错误详情，不建议授予暴露在不可信输入（prompt injection 风险）下的 Agent 令牌。开启后可以维护全部 SSH 目标，但**既不扩大执行范围，也不会把新建的目标自动加进该令牌的授权列表**。主机密码经管理工具只写不读；所有管理调用和权限拒绝都会写入审计，密码参数固定脱敏。

## 配置

| 变量 | 必填 | 默认值 | 说明 |
|---|:---:|---|---|
| `ONESSH_MASTER_KEY` | * | — | 64 位十六进制字符串，即 32 字节主密钥 |
| `ONESSH_MASTER_KEY_FILE` | * | — | 主密钥文件路径，内容同上（允许首尾空白与换行）；适合 Docker secrets、systemd credential 等只读文件注入，避免明文出现在环境变量 |
| `ONESSH_ADMIN_PASSWORD` | ✅ | — | WebUI 管理员初始密码；在控制台「系统设置」改过密码后以库中的 bcrypt 摘要为准，此变量只在未改过密码时生效 |
| `ONESSH_ADMIN_RESET` | | — | 设为 `1` / `true` 启动一次：清除控制台设置的密码、恢复为 `ONESSH_ADMIN_PASSWORD`，并注销全部登录会话；恢复后请去掉该变量 |
| `ONESSH_GEOIP` | | `off` | 主机分布地图的自动定位 † ：`on`（兼容 `1` / `true`）时经 HTTPS 把主机公网 IP 发给 ipwho.is 查询位置；默认关闭，只显示手动标注的位置，不发起任何对外查询 |
| `ONESSH_LISTEN` | | `:8866` | HTTP 监听地址 |
| `ONESSH_PUBLIC_URL` | | 按请求推导 | 对外访问来源，如 `https://ssh.example.com`；生产 OAuth 部署应显式设置，同时决定是否发布 MCP 服务器图标 |
| `ONESSH_DATA_DIR` | | `/data` | SQLite 与 artifact 数据目录 |
| `ONESSH_POLL_INTERVAL` | | `60` | 监控轮询秒数 † ，设为 `0` 关闭；单轮最多并发采样 5 台，上一轮未结束时跳过新一轮。控制台可选 0 或 10–86400 秒 |
| `ONESSH_MCP_APPS` | | `on` | `on` 为全部工具发布 MCP Apps 交互卡片资源与 `_meta.ui`；`off` 完全关闭卡片 |
| `ONESSH_SEARCH_HELPER` | | `auto` | `auto` 在 Linux amd64/arm64 上启用临时搜索 helper；`off` 强制使用原生工具或纯 SFTP |
| `ONESSH_DISABLED_TOOLS` | | — | 逗号分隔的工具组名（见工具清单），列出的组不注册为 MCP 工具，服务器 `instructions` 里的对应说明同时移除；未知组名启动即报错 |
| `ONESSH_COMMAND_POLICY` | | `off` | 命令策略档位：`off` / `deny` / `allow`；未知值启动报错。见「命令策略」 |
| `ONESSH_COMMAND_DENY` | | — | 换行分隔的 Go 正则，一行一条，空行与 `#` 注释忽略；按子串匹配，判定同时覆盖命令原文、去首尾空白与 NUL 截断前缀。`deny` 档命中即拒绝，`allow` 档下仍优先拒绝。非法正则启动报错。单列表上限 100 条、单条上限 512 字节 |
| `ONESSH_COMMAND_ALLOW` | | — | 换行分隔的 Go 正则，自动按整条命令锚定（无需手写 `^…$`，写了也不冲突）并拒绝含 NUL 字节的命令；`.` 不跨行，多行命令（如 heredoc）用 `(?s)`。`allow` 档必须命中才放行，空白名单拒绝全部命令。`off`/`deny` 档不使用。单列表上限 100 条、单条上限 512 字节 |
| `ONESSH_COMMAND_ENV_KEYS` | | — | 逗号分隔的额外敏感环境变量名，追加到内置键表；大小写不敏感 |
| `ONESSH_PATH_POLICY` | | `off` | 文件写入路径策略档位：`off` / `deny`；未知值启动报错。见「路径策略」 |
| `ONESSH_PATH_DENY` | | 内置规则 | 换行分隔的受保护路径，一行一条，空行与 `#` 注释忽略；绝对路径或 `~/` 开头，按路径分量匹配字面路径与远端解析出的真实路径。配置后整体替换内置规则。单列表上限 100 条、单条上限 512 字节 |
| `ONESSH_EMBEDDING_API_URL` | | — | OpenAI 兼容 API 根地址 † ，如 `https://api.example.com/v1`；需同时设置模型才启用 |
| `ONESSH_EMBEDDING_API_KEY` | | — | embedding 服务 Bearer 密钥 † ；服务不需要鉴权时可留空。控制台保存的密钥经主密钥加密落库，接口不回传明文 |
| `ONESSH_EMBEDDING_MODEL` | | — | embedding 模型名 † ；换模型后旧向量自然不参与召回 |

标 † 的项也可以在控制台「系统设置 → 运行配置」修改，保存后立即生效、无需重启。对应环境变量非空时以环境变量为准，控制台只读；三个 `ONESSH_EMBEDDING_*` 视为一组，设置任一个即整组由环境变量接管。其余变量（主密钥、监听地址、命令/路径策略、禁用工具组等）只能经环境变量设置并重启生效，运行配置页只读展示它们的当前值。

生成主密钥：

```sh
openssl rand -hex 32
```

> `ONESSH_MASTER_KEY` 与 `ONESSH_MASTER_KEY_FILE` 必须且只能设置其一，同时设置会在启动时报错。

## 本地开发

需要 Go 1.26+ 与 Node.js 22+。项目以 CGO-free 方式构建；官方发布覆盖 Linux、macOS、Windows、FreeBSD 的 amd64 与 arm64，容器镜像覆盖 `linux/amd64` 与 `linux/arm64`。

```sh
cd web && npm install && npm run build && cd ..
CGO_ENABLED=0 go build -o onessh ./cmd/onessh
```

```sh
export ONESSH_MASTER_KEY="$(openssl rand -hex 32)"
export ONESSH_ADMIN_PASSWORD='replace-with-a-strong-password'
export ONESSH_DATA_DIR="$PWD/data"
./onessh
```

原生二进制必须把 `ONESSH_DATA_DIR` 指向当前用户可写目录；容器内继续使用 `/data`。网关部署平台与 SSH 目标平台彼此独立，但内置 CPU、内存和负载监控目前只采集 Linux 目标机的 `/proc`。

前端热更新用 `cd web && npm run dev`，Vite 会把 `/api` 与 `/mcp` 代理到 `:8866`。

## 测试

单元测试与前端生产构建：

```sh
go test -count=1 ./...
(cd web && npm run build)
```

WebUI 行为回归测试使用 Playwright，在独立浏览器中运行真实前端并模拟 API，无需启动网关或连接真实 SSH 主机：

```sh
cd web
npm ci
npx playwright install --with-deps --only-shell chromium
npm test
```

卡片预览画廊（不依赖 Go 与宿主，直接在浏览器里逐张验收 32 张卡片的浅色、深色、错误态与窄屏表现）：

```sh
python3 -m http.server 8877 --directory internal/mcpserver/apps
# 打开 http://localhost:8877/preview/
```

卡片运行时的协议与安全路径另有一份零依赖的一致性测试，CI 里随前端检查一起跑：

```sh
node --test internal/mcpserver/apps/runtime.test.mjs
```

它在 Node 里把 `runtime.js` 真的执行起来，覆盖 `ui/*` 握手与通知的报文形状、只读回调白名单（破坏性工具一律不能由卡片发起）、以及 32 张卡片对真实样例数据在成功态与错误态下的渲染。

画廊会用与 Go 侧完全相同的方式拼装卡片 HTML，并扮演宿主完成 `ui/initialize` 握手、推送 `preview/fixtures/<工具>.json` 里的样例结果、应答卡片发起的只读回调。三个页面各有分工：`preview/index.html` 逐张挑选并切换浅色、深色、错误态与窄屏；`preview/one.html` 用查询参数直接定位一张卡片，便于截图；`preview/sheet.html` 把 32 张一次性铺开做总览。

样例数据里的时间戳按「相对现在」生成，放久了「3 小时前」会退化成绝对日期，重跑一次即可贴回当下：

```sh
python3 internal/mcpserver/apps/preview/fixtures/generate.py
```

预览目录不参与 `go:embed`（`internal/mcpserver/apps.go` 里的嵌入清单只列了 `shell.html`、`style.css`、`runtime.js` 和 `views/*.js`），不会进入二进制。

<details>
<summary><b>四主机端到端测试</b></summary>

完整 E2E 会拉起 OneSSH、两个带 `rg` / `fd` 的 OpenSSH 容器、一个刻意不装搜索二进制的容器，以及一个将 `/tmp` 挂载为 `noexec` 的容器。测试固定使用管理员密码 `test123`，并通过管理 API 创建 `ssh1`、`ssh2`、`ssh-no-tools`、`ssh-noexec` 和测试令牌：

```sh
export ONESSH_MASTER_KEY="$(openssl rand -hex 32)"
export ONESSH_ADMIN_PASSWORD='test123'
docker compose -f docker-compose.yml -f docker-compose.test.yml down -v
docker compose -f docker-compose.yml -f docker-compose.test.yml up -d --build
ONESSH_URL=http://localhost:8866/mcp \
  go test -count=1 -tags e2e -run TestEndToEnd -v ./e2e
```

覆盖范围：持久 cwd、大输出 artifact、后台任务、结构化文件编辑、跨主机传输、原生搜索、临时 helper 搜索、noexec 时的纯 SFTP 回退与清理、图片、记忆写入/召回/删除与 bank 鉴权、主机授权、现场监控、审计脱敏和 WebSocket 终端。

</details>

## 持续集成与镜像

`.github/workflows/ci.yml` 在 push、指向 `main` 的 PR 以及手动触发时运行五组检查：

- **backend** — `gofmt`、`go mod tidy` 差异、`go vet`、单元测试、CGO-free 构建
- **compatibility** — 在 Linux 上交叉编译 Linux、macOS、FreeBSD 的 amd64 与 arm64
- **windows** — 分别使用 `windows-latest` x64 与 `windows-11-arm` ARM64 原生虚拟机执行单元测试、构建、启动进程并请求 `/healthz`
- **frontend** — 锁定依赖安装、TypeScript 检查、生产构建
- **e2e** — Docker Compose 四主机端到端（覆盖原生、临时 helper 与 noexec 纯 SFTP 回退）

只有 `v*` 标签的 push 会进入正式发布链路，普通分支 push 只运行检查，不写入任何镜像仓库。发布先独立构建并校验八个平台压缩包与 `checksums.txt`，随后把完整资产上传到隐藏的 GitHub Draft Release；草稿准备成功后，一次构建同时把 `linux/amd64`、`linux/arm64` 镜像推送到 GHCR 与 Docker Hub（两边摘要一致），再分别附加 provenance，最后公开对应的 GitHub Release。两个 Windows 压缩包由对应架构的 Windows runner 原生构建，其余六个平台压缩包由 Linux runner 交叉构建。

整条链路没有事务，可能出现部分发布：两个镜像仓库的推送互相独立，可能一边的标签（含 `latest`）已经更新、另一边失败；provenance 在镜像推送之后才附加，它失败时两边镜像都已公开；最后公开 Release 失败时，镜像已更新而 Release 仍是草稿。任何一步失败都不会回滚已公开的镜像，排除原因后重跑整个工作流即可补齐——构建产物按标签重新推送，草稿资产以 `--clobber` 覆盖上传。更新已有部署见[升级](#升级)。

也可以直接拉取镜像，GHCR 与 Docker Hub 任选其一：

```sh
docker pull ghcr.io/lynricsy/onessh:latest
docker pull lynricsy/onessh:latest
```

每次正式发布会在两个仓库同时更新 Git 标签、`sha-<commit>` 和 `latest` 三类镜像标签；分支名不再作为镜像标签发布。

**发布凭据**：GHCR 使用仓库自带的 `GITHUB_TOKEN`；Docker Hub 需要在 GitHub 仓库 *Settings → Secrets and variables → Actions* 中配置：

- 变量 `DOCKERHUB_USERNAME` — Docker Hub 用户名，镜像发布为 `<用户名小写>/onessh`
- Secret `DOCKERHUB_TOKEN` — Docker Hub 个人访问令牌，权限至少为 *Read & Write*

缺少任一项时，发布在推送任何镜像之前就会失败，只留下可重试的草稿 Release。

> [!NOTE]
> GHCR 首次发布的包默认私有。需要匿名拉取的话，要在 GitHub Packages 设置里显式改为公开。Docker Hub 仓库在首次推送时自动创建，可见性取决于账号的默认仓库设置。

## 数据与安全

**存储布局**

- `/data/onessh.db` — 容器内的主机、加密凭据、令牌哈希、记忆、任务、审计与指标数据库；原生部署使用 `ONESSH_DATA_DIR/onessh.db`。记忆正文和可选 embedding 向量同库存储。
- `/data/artifacts/` — 容器内被截断的命令输出；原生部署使用 `ONESSH_DATA_DIR/artifacts/`。启动时以及每小时清理超过 7 天的文件，指标数据同样保留 7 天。该清理独立于监控轮询，`ONESSH_POLL_INTERVAL=0` 也照常执行。
- `/data/command-runs/` — `exec` / `exec_many` 的完整 stdout 与 stderr，文件权限为 `0600`，保留 7 天；到期后数据库仍保留命令、状态、退出码和耗时，但清除输出预览并标记为已过期。命令输出可能包含敏感数据，应像数据库与主密钥一样保护整个数据目录。
- 后台任务记录 — 启动约 1 分钟后以及此后每小时，网关会登录主机刷新所有运行中任务；连续 7 天无法确认状态的任务标为 `lost`（之后不再跟踪，即使主机恢复），结束超过 30 天的任务记录从数据库删除，关联的命令记录保留但日志不再可读。远端 `~/.onessh/jobs/<job_id>/` 目录不会被自动删除。
- 升级既有数据目录会自动执行数据库迁移；迁移失败时不会跳过，也不会部分登记版本号。

**凭据与令牌**

- 手工令牌、OAuth 访问令牌、授权码、刷新令牌一律只以 SHA-256 哈希入库，明文不落盘。
- OAuth 访问令牌绑定到授权请求中的 `/mcp` 资源，换到其他资源不可复用；授权码 5 分钟过期且只能用一次。
- 刷新令牌属于稳定的授权族：轮换后的旧值一旦被重放，该族现存的访问令牌与刷新令牌会被全部撤销。

**Web 会话**

- WebUI 会话令牌只在服务端保存其 SHA-256，默认 24 小时，勾选「记住我」为 30 天；「系统设置」可查看与单独注销各设备，修改密码时自动注销其他设备。OAuth 同意页复用同一个管理员会话。
- WebUI 的每一个响应（含登录页与 OAuth 同意页）都带 `Content-Security-Policy: frame-ancestors 'none'` 与 `X-Frame-Options: DENY`，阻断第三方页面嵌入发起的点击劫持。
- 生产环境必须通过 HTTPS 反向代理访问。

**运维约束**

- 首次连接会接受并保存主机指纹；指纹变化即拒绝连接，确认主机确实重装后才能在 WebUI 重置。
- SSH TCP 建连与协议握手均限制为 15 秒；调用上下文更早取消或到期时立即中断，避免失常目标长期占用连接与监控槽位。
- 令牌与 OAuth 授权都按最小权限分配主机，不再使用立即删除。
- 不要把 `ONESSH_MASTER_KEY`、`master.key` 等主密钥文件、管理员密码、Agent 令牌、OAuth 令牌或导出的数据卷提交到版本控制。

## 友情链接

- [LINUX DO](https://linux.do/)

## Star History

<div align="center">

<a href="https://github.com/Lynricsy/OneSSH/stargazers">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/star-history-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset=".github/assets/star-history-light.svg" />
    <img alt="OneSSH Star History" src=".github/assets/star-history-light.svg" width="720" />
  </picture>
</a>

</div>

## 许可证

[GNU General Public License v3.0](LICENSE)。你可以自由使用、修改和分发本项目；分发修改版或基于它的衍生作品时，必须同样以 GPL-3.0 提供完整对应源码。
