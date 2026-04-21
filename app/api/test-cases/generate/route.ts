/**
 * 调用 LLM 生成测试用例：接入 /test-case 技能与 case_rule.mdc 规范
 * 输入 Confluence 链接 / 图片 / 描述，按稿定商品测试用例规范生成并导入
 */
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { extractPlatformFromTitle, guessPlatformFromCaseMeta } from '@/lib/platform-extract';
import { inferPathFromModuleAndCaseId } from '@/lib/playwright-runner';

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_API_BASE = process.env.OPENAI_API_BASE || 'https://api.openai.com';
const OPENAI_MODEL = process.env.OPENAI_MODEL; // 文本模型，阿里云百炼默认用 qwen-turbo
const OPENAI_VISION_MODEL = process.env.OPENAI_VISION_MODEL; // 视觉模型，阿里云百炼用 qwen-vl-plus
const CONFLUENCE_BASE = process.env.CONFLUENCE_DOMAIN || 'doc.huanleguang.com';
const CONFLUENCE_API_PATH = process.env.CONFLUENCE_API_PATH || '/rest/api';
const CONFLUENCE_USER = process.env.CONFLUENCE_USERNAME;
const CONFLUENCE_PASS = process.env.CONFLUENCE_PASSWORD || process.env.CONFLUENCE_API_TOKEN;

function extractPageId(input: string): string | null {
    const m = input.match(/pageId=(\d+)/i) || input.match(/(\d{6,})/);
    return m ? m[1] : null;
}

async function fetchConfluenceContent(pageId: string): Promise<string> {
    const auth =
        CONFLUENCE_USER && CONFLUENCE_PASS
            ? Buffer.from(`${CONFLUENCE_USER}:${CONFLUENCE_PASS}`).toString('base64')
            : null;
    const url = `https://${CONFLUENCE_BASE}${CONFLUENCE_API_PATH}/content/${pageId}?expand=body.view`;
    const res = await fetch(url, {
        headers: auth ? { Authorization: `Basic ${auth}` } : {},
    });
    if (!res.ok) throw new Error(`Confluence 请求失败: ${res.status}`);
    const data = await res.json();
    const html = data.body?.view?.value ?? '';
    // 简单提取正文：去除 HTML 标签，保留文本
    const text = html
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return `【标题】${data.title || ''}\n【内容】${text}`;
}

/** /test-case 技能 + case_rule.mdc + ecommerce-test-case 规范 */
function buildSystemPrompt(options?: {
    scope?: string;
    platforms?: string[];
    needRequirementAnalysis?: boolean;
}) {
    const scopeHint = options?.scope ? `测试范围：${options.scope}（功能/集成/E2E/回归）` : '';
    const platformHint =
        options?.platforms?.length ?
            `重点关注平台：${options.platforms.join('、')}，需在 platformNote 中标注平台差异`
        : '';
    const reqHint =
        options?.needRequirementAnalysis ?
            '若输入为 PRD/Confluence/图片，请先做需求分析，识别功能模块与子功能，再基于分析结果生成用例。'
        : '';

    return `## 角色与规范（基于 case_rule.mdc 与 /test-case 技能）

你是拥有多年电商服务领域测试经验的资深 QA 工程师，精通淘宝/天猫、京东、拼多多、抖音、快手、微信小店等主流平台规则，擅长针对店铺管理软件设计高覆盖率测试用例。

### 产品背景
测试对象为「全能型店铺管理软件」（稿定电商、抖店稿定商品、京东稿定商品等），核心模块：
- 商品管理：一键上货、商品裂变/克隆、商品查询、批量改标题/上下架/库存/发货时效等
- 素材管理：主图投放图标、详情页投放海报、批量换主图/SKU 图
- 多店铺操作：商品同步、跨店铺批量修改
- 权益计算：功能扣点、点数不足拦截、异常返点（P0 须覆盖）

### 平台规则速查
| 平台 | 标题 | 主图 | 价格 | 批量 |
|------|------|------|------|------|
| 淘宝 | 120 字符 | 不拼接 | 分位 | QPS 限制 |
| 拼多多 | 60 字符 | 按平台 | - | - |
| 抖音 | 120 字符、无极限词 | 1:1/3:4、白底、无拼接 | 分位、波动<30% | ≤100 |
| 京东 | 按平台 | 白底、无文字 | 按平台 | - |

### 测试维度（须覆盖）
- 正向：单条/批量（20/100/200/500 边界）操作成功、数据一致性
- 异常：API 限流/熔断、部分失败、点数返点、重试幂等
- 边界：标题长度、价格 0.01/9999999、库存 0/1/999999、批量上限
- 电商特有：三端验证（软件内→平台侧→商品编辑页）、敏感词、类目合规
- 服务商（若适用）：API、授权、限流、降级熔断

### 生成要求
1. 单次不少于 15 条用例，覆盖功能/异常/边界/性能/兼容性/安全/稳定性
2. P0 须含异常回滚或点数返点场景
3. 价格/库存类预期结果须体现三端验证
4. platformNote 留空（系统自动从标题【xxx】提取平台）
5. 用例 ID：\`[模块]-[功能]-[序号]\`；标题：\`场景-操作（测试点）-预期结果\`

${scopeHint ? scopeHint + '\n' : ''}${platformHint ? platformHint + '\n' : ''}${reqHint}

### 输出格式（与 case_rule.mdc Markdown 表格一致）
仅输出以下 5 列，不输出前置条件、测试步骤、测试数据、预期结果：

| 用例类型 | 优先级 | 模块 | 功能-用例ID | 场景-操作（测试点）-预期结果 |

严格按以下 JSON 数组输出，不要输出其它内容：

[
  {
    "caseId": "商品管理-批量修改-001",
    "module": "模块名",
    "title": "场景-操作（测试点）-预期结果",
    "priority": "P0|P1|P2|P3",
    "caseType": "功能|异常|边界|性能|兼容性|安全|稳定性|并发测试",
    "platformNote": ""
  }
]`;
}

function parseLlmCases(text: string): Array<{
    caseId: string;
    module: string;
    title: string;
    priority: string;
    caseType: string;
    precondition?: string;
    steps?: string;
    testData?: string;
    expectedResult?: string;
    platformNote?: string;
}> {
    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) return [];
    try {
        const arr = JSON.parse(jsonMatch[0]) as unknown[];
        if (!Array.isArray(arr)) return [];
        return arr
            .filter(
                (item): item is Record<string, unknown> =>
                    !!item &&
                    typeof item === 'object' &&
                    'caseId' in item &&
                    'module' in item &&
                    'title' in item
            )
            .map((item) => ({
                caseId: String(item.caseId ?? ''),
                module: String(item.module ?? ''),
                title: String(item.title ?? ''),
                priority: String(item.priority ?? 'P1'),
                caseType: String(item.caseType ?? '功能'),
                precondition: item.precondition != null ? String(item.precondition) : undefined,
                steps: item.steps != null ? String(item.steps) : undefined,
                testData: item.testData != null ? String(item.testData) : undefined,
                expectedResult:
                    item.expectedResult != null ? String(item.expectedResult) : undefined,
                platformNote: item.platformNote != null ? String(item.platformNote) : undefined,
            }))
            .filter((c) => c.caseId && c.module && c.title);
    } catch {
        return [];
    }
}

export async function POST(request: NextRequest) {
    try {
        if (!OPENAI_API_KEY) {
            return NextResponse.json(
                { error: '未配置 OPENAI_API_KEY，请在 .env.local 中添加' },
                { status: 503 }
            );
        }

        const body = await request.json();
        const { inputType, content, images, options } = body as {
            inputType: 'confluence' | 'image' | 'description';
            content: string;
            images?: string[];
            options?: {
                scope?: 'function' | 'integration' | 'e2e' | 'regression';
                platforms?: string[];
                projectName?: string;
                needRequirementAnalysis?: boolean;
            };
        };

        if (!inputType || (!content && !(images?.length))) {
            return NextResponse.json(
                { error: '缺少 inputType 或 content' },
                { status: 400 }
            );
        }

        const hasImages = Array.isArray(images) && images.length > 0;

        const systemPrompt = buildSystemPrompt({
            scope: options?.scope,
            platforms: options?.platforms,
            needRequirementAnalysis: options?.needRequirementAnalysis ?? (inputType === 'confluence' || inputType === 'image' || hasImages),
        });

        let inputText = '';
        if (inputType === 'confluence') {
            const pageId = extractPageId(content);
            if (!pageId) {
                return NextResponse.json(
                    { error: '无法从链接中解析 Confluence Page ID' },
                    { status: 400 }
                );
            }
            inputText = await fetchConfluenceContent(pageId);
        } else if (inputType === 'image') {
            // content 为 base64 或 URL
            const isBase64 = /^data:image\/(\w+);base64,/.test(content);
            if (!isBase64 && !content.startsWith('http')) {
                return NextResponse.json(
                    { error: '图片需为 base64 或可访问的 URL' },
                    { status: 400 }
                );
            }
            inputText = isBase64 ? '[已上传图片]' : `[图片 URL: ${content}]`;
            // 实际调用时会把图片传给 vision API
        } else if (inputType === 'description') {
            inputText = content.trim();
        } else {
            return NextResponse.json({ error: 'inputType 应为 confluence | image | description' }, { status: 400 });
        }

        const messages: Array<{ role: 'system' | 'user'; content: string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }> }> = [
            { role: 'system', content: systemPrompt },
        ];

        if (inputType === 'image') {
            messages.push({
                role: 'user',
                content: [
                    { type: 'text', text: '根据以下图片/截图内容生成测试用例，输出 JSON 数组：' },
                    { type: 'image_url', image_url: { url: content } },
                ],
            });
        } else if (hasImages) {
            const parts: Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }> = [];
            const prompt = inputText
                ? `根据以下功能描述和截图生成测试用例，输出 JSON 数组：\n\n${inputText}`
                : '根据以下截图内容生成测试用例，输出 JSON 数组：';
            parts.push({ type: 'text', text: prompt });
            for (const img of images!) {
                parts.push({ type: 'image_url', image_url: { url: img } });
            }
            messages.push({ role: 'user', content: parts });
        } else {
            messages.push({
                role: 'user',
                content: `根据以下内容生成测试用例，输出 JSON 数组：\n\n${inputText}`,
            });
        }

        // 阿里云百炼 base 已含 /v1，避免重复拼接
        const base = OPENAI_API_BASE.replace(/\/$/, '');
        const apiUrl = base.includes('/v1') ? `${base}/chat/completions` : `${base}/v1/chat/completions`;
        const textModel = OPENAI_MODEL || (base.includes('dashscope') ? 'qwen-turbo' : 'gpt-4o-mini');
        const visionModel = OPENAI_VISION_MODEL || (base.includes('dashscope') ? 'qwen-vl-plus' : 'gpt-4o');
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 120000);

        let llmRes: Response;
        try {
            llmRes = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${OPENAI_API_KEY}`,
                },
                body: JSON.stringify({
                    model: (inputType === 'image' || hasImages) ? visionModel : textModel,
                    messages,
                    temperature: 0.3,
                }),
                signal: controller.signal,
            });
        } catch (fetchErr) {
            clearTimeout(timeout);
            const err = fetchErr as Error & { cause?: Error };
            const cause = err.cause?.message || err.message;
            const hint =
                cause.includes('ECONNREFUSED') || cause.includes('ENOTFOUND') || cause.includes('fetch failed')
                    ? '网络不可达，请检查：1) 是否需配置 OPENAI_API_BASE 使用代理；2) 环境变量 HTTP_PROXY/HTTPS_PROXY（若需代理）'
                    : cause;
            return NextResponse.json(
                { error: `LLM 请求失败: ${err.message}`, detail: hint },
                { status: 502 }
            );
        }
        clearTimeout(timeout);

        if (!llmRes.ok) {
            const err = await llmRes.text();
            return NextResponse.json(
                { error: `LLM 请求失败: ${llmRes.status}`, detail: err.slice(0, 300) },
                { status: 502 }
            );
        }

        const llmData = (await llmRes.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const rawContent = llmData.choices?.[0]?.message?.content ?? '';

        const cases = parseLlmCases(rawContent);
        if (cases.length === 0) {
            return NextResponse.json(
                { error: 'LLM 未返回有效用例格式', raw: rawContent.slice(0, 500) },
                { status: 400 }
            );
        }

        const created = await prisma.testCase.createMany({
            data: cases.map((c) => {
                let steps = c.steps ?? null;
                if (!steps) {
                    const inferred = inferPathFromModuleAndCaseId(
                        c.module,
                        c.caseId,
                        guessPlatformFromCaseMeta(c.title, c.platformNote ?? null),
                    );
                    if (inferred) {
                        steps = JSON.stringify({ automation: { path: inferred } });
                    }
                }
                return {
                    caseId: c.caseId,
                    module: c.module,
                    title: c.title,
                    priority: c.priority,
                    caseType: c.caseType,
                    precondition: c.precondition ?? null,
                    steps,
                    testData: c.testData ?? null,
                    expectedResult: c.expectedResult ?? null,
                    platformNote: extractPlatformFromTitle(c.title) ?? c.platformNote ?? null,
                    source: 'LLM 生成（/test-case 规范）',
                };
            }),
        });

        return NextResponse.json({
            success: true,
            count: created.count,
            cases: cases.map((c) => ({ caseId: c.caseId, module: c.module, title: c.title })),
        });
    } catch (e) {
        const err = e as Error & { cause?: Error };
        console.error('generate test-cases error', err);
        const detail = err.cause?.message || (err.message.includes('fetch') ? '网络可能不可达，请尝试配置 OPENAI_API_BASE 使用可访问的 API 代理' : '');
        return NextResponse.json(
            { error: String(err.message), detail: detail || undefined },
            { status: 500 }
        );
    }
}
