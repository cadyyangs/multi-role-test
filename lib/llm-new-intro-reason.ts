/**
 * 新引入缺陷「引入原因」LLM 推断模块
 *
 * 职责：在质量报告接口中批量调用大模型，根据缺陷 ID、标题、平台推断可能的引入原因（短句）。
 * 使用场景：/api/quality-report 聚合新引入 Bug 列表后填充 introductionReason 字段。
 * 环境变量：OPENAI_API_KEY、OPENAI_API_BASE、OPENAI_MODEL（与 app/api/test-cases/generate 一致，默认走阿里云百炼）。
 */
import { invokeHermesAgent } from '@/lib/hermes-agent';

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

function buildRuleBasedReason(row: NewIntroRowInput): string {
    const problemReason = row.problemReason?.trim();
    if (problemReason) {
        return `结合问题原因判断，可能是${problemReason}相关逻辑在发布前校验不足导致。`;
    }
    const fixDescription = row.fixDescription?.trim();
    if (fixDescription) {
        return `从修复描述看，可能是${fixDescription}对应场景在变更时未覆盖完整验证。`;
    }
    const title = row.title || '';
    if (/上传|图片|素材|主图|底图|sku/i.test(title)) {
        return '可能是素材、图片或 SKU 相关校验/上传链路在边界场景下覆盖不足。';
    }
    if (/导出|文件|生成/i.test(title)) {
        return '可能是导出任务、文件生成或异步处理链路在异常分支下校验不足。';
    }
    if (/提示|报错|失败|异常/i.test(title)) {
        return '可能是接口返回、前端提示或异常处理逻辑在新场景下兼容不足。';
    }
    if (/显示|展示|加载|按钮/i.test(title)) {
        return '可能是前端展示状态、组件渲染或数据映射在变更后未充分回归。';
    }
    return '信息不足，需结合代码变更、发布记录和复盘进一步确认。';
}

async function analyzeWithHermes(rows: NewIntroRowInput[]): Promise<Record<string, string> | null> {
    const payload = rows.map((r) => ({
        id: r.id,
        title: r.title,
        platform: r.platform,
        problemReason: r.problemReason || '',
        fixDescription: r.fixDescription || '',
    }));
    const message = `你是电商/SaaS 系统质量分析专家。请根据缺陷标题、平台、问题原因、修复描述推断每条新引入缺陷的引入原因。

要求：
1. 每条 introductionReason 用 1 句中文，客观、可落地。
2. 信息不足时写“信息不足，需结合代码或复盘确认”。
3. 严格只输出 JSON 数组，不要 Markdown，不要解释。
4. 格式：[{"id":"工单ID","introductionReason":"..."}]

输入数据：
${JSON.stringify(payload, null, 2)}`;

    try {
        const result = await invokeHermesAgent({
            message,
            timeoutSec: Number(process.env.QUALITY_LLM_HERMES_TIMEOUT_SEC) || 120,
        });
        const parsed = parseReasonsJson(result.text);
        const map: Record<string, string> = {};
        for (const row of rows) {
            const hit = parsed.find((p) => p.id === row.id);
            map[row.id] = hit?.introductionReason || buildRuleBasedReason(row);
        }
        return map;
    } catch (error) {
        console.error('[llm-new-intro-reason] Hermes 兜底失败:', error);
        return null;
    }
}

async function fallbackAnalyze(rows: NewIntroRowInput[]): Promise<Record<string, string>> {
    const hermes = await analyzeWithHermes(rows);
    if (hermes) {
        return hermes;
    }
    return Object.fromEntries(rows.map((r) => [r.id, buildRuleBasedReason(r)]));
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
    if (rows.length === 0) {
        return {};
    }
    if (!OPENAI_API_KEY) {
        return fallbackAnalyze(rows);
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
            return fallbackAnalyze(rows);
        }
        
        const content = data.choices?.[0]?.message?.content?.trim() ?? '';
        
        if (!content) {
            return fallbackAnalyze(rows);
        }
        
        let parsed: Array<{ id: string; introductionReason: string }>;
        try {
            parsed = parseReasonsJson(content);
        } catch (e) {
            console.error('[llm-new-intro-reason] JSON 解析错误:', e);
            return fallbackAnalyze(rows);
        }
        
        const map: Record<string, string> = {};
        for (const r of rows) {
            const hit = parsed.find((p) => p.id === r.id);
            map[r.id] = hit?.introductionReason || '分析失败';
        }
        
        return map;
    } catch (e) {
        console.error('[llm-new-intro-reason] 异常:', e);
        return fallbackAnalyze(rows);
    }
}
