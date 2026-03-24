# Confluence 读取环境配置

quality-hub 相关流程（如智能生成测试用例）需要从 Confluence 读取文档内容。若 Confluence 需账号密码才能查看，需配置以下环境变量。

## 一、适用工具

- **confluence-cli**：`read-confluence` 命令使用的 CLI，支持 `read`、`export` 等
- **quality-hub**：若后续增加从 Confluence 同步能力，同样依赖这些配置

## 二、环境变量配置

根据 [confluence-cli](https://www.npmjs.com/package/confluence-cli) 文档，支持以下环境变量：

| 变量名 | 必填 | 说明 |
|--------|------|------|
| `CONFLUENCE_DOMAIN` | 是 | Confluence 域名，如 `doc.huanleguang.com` |
| `CONFLUENCE_EMAIL` | 是* | 邮箱或用户名（Basic Auth 时必填） |
| `CONFLUENCE_API_TOKEN` | 是** | API Token 或登录密码 |
| `CONFLUENCE_API_PATH` | 否 | REST API 路径，默认见下 |
| `CONFLUENCE_AUTH_TYPE` | 否 | `basic` 或 `bearer` |

> - \* 自托管/Data Center 可用 `CONFLUENCE_USERNAME` 替代 `CONFLUENCE_EMAIL`
> - \*\* 自托管/Data Center 可用 `CONFLUENCE_PASSWORD` 替代 `CONFLUENCE_API_TOKEN`

### 自托管 Confluence（如 doc.huanleguang.com）

```bash
export CONFLUENCE_DOMAIN="doc.huanleguang.com"
export CONFLUENCE_USERNAME="你的用户名"      # 或工号/邮箱
export CONFLUENCE_PASSWORD="你的密码"       # 或 API Token（如有）
export CONFLUENCE_API_PATH="/rest/api"     # 自托管通常用此路径
export CONFLUENCE_AUTH_TYPE="basic"
```

### Atlassian Cloud（*.atlassian.net）

```bash
export CONFLUENCE_DOMAIN="company.atlassian.net"
export CONFLUENCE_EMAIL="your@email.com"
export CONFLUENCE_API_TOKEN="你的 API Token"  # 需在 id.atlassian.com 创建
export CONFLUENCE_API_PATH="/wiki/rest/api"   # Cloud 默认
export CONFLUENCE_AUTH_TYPE="basic"
```

## 三、配置方式

### 方式 1：Shell 会话临时配置

```bash
export CONFLUENCE_DOMAIN="doc.huanleguang.com"
export CONFLUENCE_USERNAME="your_username"
export CONFLUENCE_PASSWORD="your_password"
export CONFLUENCE_API_PATH="/rest/api"

npx confluence-cli read 498440014 --format markdown
```

### 方式 2：项目根目录 .env（quality-hub）

在 `quality-hub/` 下创建 `.env.local`（已加入 .gitignore，不会提交）。可复制 `.env.example` 修改：

```bash
cp .env.example .env.local
# 编辑 .env.local 填入实际值
```

- **confluence-cli**：需将变量导入当前 shell 后再执行，例如 `export $(grep -v '^#' .env.local | xargs)` 或逐行 `export`
- **quality-hub 服务端**：若集成 Confluence API，Next.js 会自动加载 `env` 文件

### 方式 3：一次性命令行传入

```bash
CONFLUENCE_DOMAIN=doc.huanleguang.com \
CONFLUENCE_USERNAME=xxx \
CONFLUENCE_PASSWORD=xxx \
CONFLUENCE_API_PATH=/rest/api \
npx confluence-cli export 498440014
```

### 方式 4：交互式初始化（confluence-cli）

```bash
npx confluence-cli init
```

按提示输入 domain、api-path、auth-type、email/username、token/password，配置会写入本地。

## 四、验证配置

```bash
# 读取单页内容
npx confluence-cli read PAGE_ID --format markdown

# 导出整页及附件
npx confluence-cli export PAGE_ID --dest ./output
```

若出现 401/403，检查用户名、密码或 Token 是否正确；若 404 或连接失败，检查 `CONFLUENCE_DOMAIN` 和 `CONFLUENCE_API_PATH`。

## 五、SSL 证书问题

若遇到自签名或证书校验失败：

```bash
NODE_TLS_REJECT_UNAUTHORIZED=0 npx confluence-cli export PAGE_ID
```

> 仅在测试环境使用，生产环境建议配置正确证书。

## 六、隐私与过期：推荐配置方式

账号密码涉及隐私，且需支持过期，建议按优先级选择：

### 方式 A：交互式输入（推荐，不落盘）

不写入任何文件，每次使用时输入密码，用完即失效：

```bash
cd quality-hub
npm run confluence -- -i read PAGE_ID --format markdown
```

会依次提示输入用户名、密码，**不会保存到磁盘**。`.env.local` 只需保留 `CONFLUENCE_DOMAIN`、`CONFLUENCE_API_PATH` 等非敏感项。

### 方式 B：API Token（可设过期）

若 Confluence 支持 Personal Access Token（Confluence 7.19+ 或 Data Center）：

1. 进入 Confluence → 个人设置 → 安全 → 个人访问令牌
2. 创建 Token，设置过期时间（如 30 天）
3. 用 Token 替代密码，写入 `CONFLUENCE_PASSWORD` 或 `CONFLUENCE_API_TOKEN`
4. 过期后可随时撤销并重新创建

Token 相比密码的优势：可单独撤销、可设过期、权限可限定为只读。

### 方式 C：confluence-cli init（存于用户目录）

```bash
npx confluence-cli init
```

配置存于 `~/.config/confluence-cli` 或类似路径，**不进入项目仓库**。适合本机长期使用，但仍会落盘，需自行定期更换。

### 方式 D：.env.local 存密码（不推荐）

仅当无法用上述方式时采用。务必确保 `.env.local` 在 `.gitignore` 中，且定期更换密码。

## 七、安全建议

1. **不要提交 `.env` 或 `.env.local`**：确保已在 `.gitignore` 中
2. **优先用 -i 交互式或 API Token**：避免明文密码落盘
3. **限制权限**：Token/账号仅需「读取」权限
4. **定期更换**：密码或 Token 建议 30～90 天轮换
