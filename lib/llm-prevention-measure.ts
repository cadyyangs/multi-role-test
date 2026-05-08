/**
 * 新引入缺陷「防范未然措施」LLM 推断模块
 *
 * 职责：根据缺陷的标题、平台、引入原因，推断可落地的防范未然措施
 * 使用场景：/api/quality-report 中填充新引入 Bug 的 preventionMeasure 字段
 * 环境变量：OPENAI_API_KEY、OPENAI_API_BASE、OPENAI_MODEL
 */
import { invokeHermesAgent } from '@/lib/hermes-agent';

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_API_BASE =
    process.env.OPENAI_API_BASE ||
    'https://dashscope.aliyuncs.com/compatible-mode/v1';
const OPENAI_MODEL = process.env.OPENAI_MODEL;

function resolveApiUrl(): string {
    const base = OPENAI_API_BASE.replace(/\/$/, '');
    // 确保 URL 以 /chat/completions 结尾
    if (base.endsWith('/chat/completions')) {
        return base;
    }
    if (base.includes('/v1')) {
        return `${base}/chat/completions`;
    }
    return `${base}/v1/chat/completions`;
}

function resolveTextModel(): string {
    // 百炼默认使用 qwen-turbo，避免 qwen-plus 免费额度耗尽时直接 403
    return OPENAI_MODEL || 'qwen-turbo';
}

export type PreventionMeasureInput = {
    id: string;
    title: string;
    platform: string;
    introductionReason: string;
};

export type PreventionMeasureOutput = {
    id: string;
    preventionMeasure: string;
};

function parsePreventionJson(raw: string): PreventionMeasureOutput[] {
    const trimmed = raw.trim();
    const codeBlock = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
    const jsonStr = codeBlock ? codeBlock[1].trim() : trimmed;
    const arr = JSON.parse(jsonStr) as unknown;
    if (!Array.isArray(arr)) {
        throw new Error('not array');
    }
    return arr.map((item) => {
        const o = item as Record<string, unknown>;
        return {
            id: String(o.id ?? ''),
            preventionMeasure: String(o.preventionMeasure ?? o.measure ?? o.suggestion ?? '').trim(),
        };
    });
}

function buildRuleBasedMeasure(row: PreventionMeasureInput): string {
    const text = `${row.title} ${row.introductionReason}`;
    if (/上传|图片|素材|主图|底图|sku/i.test(text)) {
        return '补充素材上传、图片规格和 SKU 边界回归用例，发布前用真实商品校验。';
    }
    if (/导出|文件|生成/i.test(text)) {
        return '为导出和异步文件生成链路增加失败重试、空结果和权限场景验证。';
    }
    if (/接口|超时|同步|状态/i.test(text)) {
        return '增加接口超时、状态同步和幂等性监控，异常时触发告警和回归检查。';
    }
    if (/显示|展示|加载|按钮|前端/i.test(text)) {
        return '补充关键页面视觉回归和数据映射用例，覆盖加载、空态和权限差异。';
    }
    return '建立发布前专项回归清单，结合问题复盘补充自动化和监控校验。';
}

async function analyzeWithHermes(
    rows: PreventionMeasureInput[],
): Promise<Record<string, string> | null> {
    const payload = rows.map((r) => ({
        id: r.id,
        title: r.title,
        platform: r.platform,
        introductionReason: r.introductionReason,
    }));
    const message = `你是电商/SaaS 系统质量管理专家。请根据缺陷标题、平台和引入原因，为每条缺陷给出防范未然措施。

要求：
1. 每条 preventionMeasure 控制在 30-60 字。
2. 措施必须具体可执行，优先覆盖测试、监控、发布前校验。
3. 严格只输出 JSON 数组，不要 Markdown，不要解释。
4. 格式：[{"id":"工单ID","preventionMeasure":"..."}]

输入数据：
${JSON.stringify(payload, null, 2)}`;

    try {
        const result = await invokeHermesAgent({
            message,
            timeoutSec: Number(process.env.QUALITY_LLM_HERMES_TIMEOUT_SEC) || 120,
        });
        const parsed = parsePreventionJson(result.text);
        const map: Record<string, string> = {};
        for (const row of rows) {
            const hit = parsed.find((p) => p.id === row.id);
            map[row.id] = hit?.preventionMeasure || buildRuleBasedMeasure(row);
        }
        return map;
    } catch (error) {
        console.error('[llm-prevention-measure] Hermes fallback failed:', error);
        return null;
    }
}

async function fallbackAnalyze(rows: PreventionMeasureInput[]): Promise<Record<string, string>> {
    const hermes = await analyzeWithHermes(rows);
    if (hermes) {
        return hermes;
    }
    return Object.fromEntries(rows.map((r) => [r.id, buildRuleBasedMeasure(r)]));
}

/**
 * 批量推断防范未然措施；未配置密钥时返回占位文案
 */
export async function analyzePreventionMeasures(
    rows: PreventionMeasureInput[],
): Promise<Record<string, string>> {
    if (rows.length === 0) {
        return {};
    }
    if (!OPENAI_API_KEY) {
        return fallbackAnalyze(rows);
    }

    const system = `你是电商/SaaS 系统的质量管理专家。根据每个缺陷的标题、平台、引入原因，给出**可落地的防范未然措施**。

要求：
1. 措施要具体可执行，避免空话套话
2. 从技术、流程、测试、监控等维度给出建议
3. 每条措施控制在 30-50 字，简洁明了
4. 信息不足时写「需结合具体代码和场景进一步分析」

输出格式：严格只输出 JSON 数组，不要 Markdown、不要解释。
格式：[{"id":"工单 ID","preventionMeasure":"具体措施..."}]`;

    const payload = rows.map((r) => ({
        id: r.id,
        title: r.title,
        platform: r.platform,
        introductionReason: r.introductionReason,
    }));

    const user = `请为以下每个新引入缺陷给出防范未然措施（preventionMeasure）。

输入数据：
${JSON.stringify(payload, null, 2)}

请只输出 JSON 数组，不要其他内容。`;

    try {
        const res = await fetch(resolveApiUrl(), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${OPENAI_API_KEY}`,
            },
            body: JSON.stringify({
                model: resolveTextModel(),
                messages: [
                    { role: 'system', content: system },
                    { role: 'user', content: user },
                ],
                max_tokens: 4096,
                temperature: 0.3,
            }),
        });

        const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
            error?: { message?: string };
        };

        if (!res.ok || data.error) {
            console.error('[llm-prevention-measure] API error:', data.error || res.statusText);
            return fallbackAnalyze(rows);
        }

        const content = data.choices?.[0]?.message?.content?.trim() ?? '';
        if (!content) {
            return fallbackAnalyze(rows);
        }

        let parsed: PreventionMeasureOutput[];
        try {
            parsed = parsePreventionJson(content);
        } catch (e) {
            console.error('[llm-prevention-measure] JSON parse error:', e);
            return fallbackAnalyze(rows);
        }

        const map: Record<string, string> = {};
        for (const r of rows) {
            const hit = parsed.find((p) => p.id === r.id);
            map[r.id] = hit?.preventionMeasure || buildRuleBasedMeasure(r);
        }
        return map;
    } catch (e) {
        console.error('[llm-prevention-measure] Exception:', e);
        return fallbackAnalyze(rows);
    }
}
