/**
 * 新引入缺陷「引入原因」LLM 推断模块
 *
 * 职责：在质量报告接口中批量调用大模型，根据缺陷 ID、标题、平台推断可能的引入原因（短句）。
 * 使用场景：/api/quality-report 聚合新引入 Bug 列表后填充 introductionReason 字段。
 * 环境变量：OPENAI_API_KEY、OPENAI_API_BASE、OPENAI_MODEL（与 app/api/test-cases/generate 一致，默认走阿里云百炼）。
 */

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
/** 未配置时与 .env.example 一致，使用百炼 OpenAI 兼容模式 */
const OPENAI_API_BASE =
    process.env.OPENAI_API_BASE ||
    'https://dashscope.aliyuncs.com/compatible-mode/v1';
/** 百炼文本模型名，如 qwen-turbo、qwen-plus、qwen-max */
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

function parseReasonsJson(raw: string): Array<{ id: string; introductionReason: string }> {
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
            introductionReason: String(o.introductionReason ?? o.reason ?? '').trim(),
        };
    });
}

export type NewIntroRowInput = {
    id: string;
    title: string;
    platform: string;
    problemReason?: string;
    fixDescription?: string;
};

/**
 * 批量推断引入原因；未配置密钥时返回占位文案，不抛错
 */
export async function analyzeIntroductionReasons(
    rows: NewIntroRowInput[],
): Promise<Record<string, string>> {
    const fallbackNoKey = '未配置 OPENAI_API_KEY，无法自动分析';
    const fallbackError = 'LLM 分析失败，请稍后重试';

    if (rows.length === 0) {
        return {};
    }
    if (!OPENAI_API_KEY) {
        return Object.fromEntries(rows.map((r) => [r.id, fallbackNoKey]));
    }

    const system = `你是电商/店铺类 SaaS 的质量分析助手。根据每条缺陷的 ID、标题、平台、问题原因、修复描述，用 1～2 句中文推断该问题**被引入的合理原因**（如：校验规则变更、前端布局/样式、接口超时、状态同步遗漏等）。

**优先使用问题原因和修复描述进行分析**：
- 如果 problemReason（问题原因）有值，优先基于此分析
- 如果 fixDescription（修复描述问题）有值，结合修复方式反推引入原因
- 如果两者都为空，再根据标题和平台进行合理推断

要求：只根据描述做合理推断，不要编造工单中不存在的细节；信息不足时写「信息不足，需结合代码或复盘确认」。`;

    const payload = rows.map((r) => ({
        id: r.id,
        title: r.title,
        platform: r.platform,
        problemReason: r.problemReason || '',
        fixDescription: r.fixDescription || '',
    }));

    const user = `请为下列每条缺陷给出 introductionReason（引入原因）。

严格只输出一个 JSON 数组，不要 Markdown、不要解释。数组元素形如：
[{"id":"工单ID","introductionReason":"..."}]

输入数据：
${JSON.stringify(payload, null, 2)}`;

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
                temperature: 0.2,
            }),
        });
        
        const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
            error?: { message?: string };
        };
        
        if (!res.ok || data.error) {
            console.error('[llm-new-intro-reason] API 错误:', data.error || res.statusText);
            return Object.fromEntries(rows.map((r) => [r.id, fallbackError]));
        }
        
        const content = data.choices?.[0]?.message?.content?.trim() ?? '';
        
        if (!content) {
            return Object.fromEntries(rows.map((r) => [r.id, fallbackError]));
        }
        
        let parsed: Array<{ id: string; introductionReason: string }>;
        try {
            parsed = parseReasonsJson(content);
        } catch (e) {
            console.error('[llm-new-intro-reason] JSON 解析错误:', e);
            return Object.fromEntries(rows.map((r) => [r.id, fallbackError]));
        }
        
        const map: Record<string, string> = {};
        for (const r of rows) {
            const hit = parsed.find((p) => p.id === r.id);
            map[r.id] = hit?.introductionReason || '分析失败';
        }
        
        return map;
    } catch (e) {
        console.error('[llm-new-intro-reason] 异常:', e);
        return Object.fromEntries(rows.map((r) => [r.id, fallbackError]));
    }
}
