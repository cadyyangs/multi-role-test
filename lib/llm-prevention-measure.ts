/**
 * 新引入缺陷「防范未然措施」LLM 推断模块
 *
 * 职责：根据缺陷的标题、平台、引入原因，推断可落地的防范未然措施
 * 使用场景：/api/quality-report 中填充新引入 Bug 的 preventionMeasure 字段
 * 环境变量：OPENAI_API_KEY、OPENAI_API_BASE、OPENAI_MODEL
 */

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

/**
 * 批量推断防范未然措施；未配置密钥时返回占位文案
 */
export async function analyzePreventionMeasures(
    rows: PreventionMeasureInput[],
): Promise<Record<string, string>> {
    const fallbackNoKey = '未配置 API Key，无法自动分析';
    const fallbackError = '分析失败，请稍后重试';

    if (rows.length === 0) {
        return {};
    }
    if (!OPENAI_API_KEY) {
        return Object.fromEntries(rows.map((r) => [r.id, fallbackNoKey]));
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
            return Object.fromEntries(rows.map((r) => [r.id, fallbackError]));
        }

        const content = data.choices?.[0]?.message?.content?.trim() ?? '';
        if (!content) {
            return Object.fromEntries(rows.map((r) => [r.id, fallbackError]));
        }

        let parsed: PreventionMeasureOutput[];
        try {
            parsed = parsePreventionJson(content);
        } catch (e) {
            console.error('[llm-prevention-measure] JSON parse error:', e);
            return Object.fromEntries(rows.map((r) => [r.id, fallbackError]));
        }

        const map: Record<string, string> = {};
        for (const r of rows) {
            const hit = parsed.find((p) => p.id === r.id);
            map[r.id] = hit?.preventionMeasure || fallbackError;
        }
        return map;
    } catch (e) {
        console.error('[llm-prevention-measure] Exception:', e);
        return Object.fromEntries(rows.map((r) => [r.id, fallbackError]));
    }
}
