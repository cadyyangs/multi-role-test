# LLM 生成测试用例 - 环境配置

## 阿里云百炼（国内推荐）

在 [百炼控制台](https://bailian.console.aliyun.com/cn-beijing/?tab=model#/api-key) 获取 API Key 后，在 `.env.local` 配置：

```bash
OPENAI_API_KEY=你的百炼 API Key
OPENAI_API_BASE=https://dashscope.aliyuncs.com/compatible-mode/v1
```

无需额外配置，程序会自动使用千问模型（文本：qwen-turbo，图片：qwen-vl-plus）。可选自定义：

```bash
OPENAI_MODEL=qwen-turbo       # 默认
OPENAI_VISION_MODEL=qwen-vl-plus  # 默认
```

## 报错：AllocationQuota.FreeTierOnly / free tier exhausted

如果百炼返回类似下面的报错：

```text
The free tier of the model has been exhausted
```

说明当前模型的免费额度已耗尽。项目默认已切到 `qwen-turbo` 以规避 `qwen-plus` 当前的免费额度限制；如果你仍想继续使用 `qwen-plus`，需要到百炼控制台关闭“仅免费额度”模式，或改成其他可用文本模型，例如：

```bash
OPENAI_MODEL=qwen-max
```

---

## 报错：TypeError: fetch failed

多为**网络不可达**导致，如国内环境无法直接访问 `api.openai.com`。建议使用阿里云百炼（见上）。

## 解决方式（使用 OpenAI 时）

### 方式 1：配置 OpenAI API 代理

使用可访问的代理地址（兼容 OpenAI API 格式），在 `.env.local` 中配置：

```bash
OPENAI_API_KEY=sk-xxx
OPENAI_API_BASE=https://你的代理地址
```

代理地址示例（需自行确认可用性）：

- 自建代理 / 公司内部代理
- 第三方代理服务（如 api2d、openai-sb 等，需兼容 `/v1/chat/completions` 接口）

`OPENAI_API_BASE` 只需填写基础 URL，如 `https://api.example.com`，代码会自动拼接 `/v1/chat/completions`。

### 方式 2：使用系统代理

若本机已配置 HTTP/HTTPS 代理，可设置环境变量后启动：

```bash
export HTTPS_PROXY=http://127.0.0.1:7890
npm run dev
```

部分环境下 Node.js 原生 fetch 可能不读取代理，优先使用方式 1。

### 方式 3：使用其他 LLM 服务

若使用兼容 OpenAI API 的国内大模型（如 DeepSeek、通义、文心等），可配置其 API 地址：

```bash
OPENAI_API_KEY=你的API_Key
OPENAI_API_BASE=https://api.deepseek.com   # 或其他兼容服务
```

需注意模型名是否一致，必要时需在代码中调整 `model` 参数。

---

## 飞牛 OpenClaw / 京东云 GLM（OpenAI 兼容）

飞牛侧 OpenClaw 若接入 **京东云 Coding** 提供的 OpenAI 兼容接口，典型配置为：

| 项 | 值 |
|----|-----|
| Base URL（`baseURL`） | `https://modelservice.jdcloud.com/coding/openai/v1` |
| 模型 ID | `GLM-5` |

若你希望 **本仓库**（测试用例生成、质量分析等走 `OPENAI_API_*` 的功能）也使用同一网关，可在 `.env.local` 中设置：

```bash
OPENAI_API_BASE=https://modelservice.jdcloud.com/coding/openai/v1
OPENAI_API_KEY=你的京东云 pk- 密钥（勿提交到 Git）
OPENAI_MODEL=GLM-5
```

说明：

- 密钥与模型仅在 **飞牛 NAS 上的 OpenClaw** 配置里填写即可时，quality-hub 不必改上述变量；只有需要本机/本仓库直连京东模型时才配。
- 密钥若曾在聊天或仓库中泄露，请在京东云侧轮换。
