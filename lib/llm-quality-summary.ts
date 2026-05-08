/**
 * 质量分析 LLM 总结模块
 *
 * 职责：根据质量指标数据，调用大模型生成综合分析总结
 * 输出包含：核心发现问题、风险识别、改进建议、行动计划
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

export type QualityIndicator = {
    name: string;
    currentValue: string;
    previousValue: string;
    compareNote: string;
    status: 'GREEN' | 'RED' | 'YELLOW';
};

export type QualitySummaryInput = {
    periodLabel: string;
    indicators: QualityIndicator[];
    charts: {
        repairRate: number;
        newIntroPercent: number;
        priorityPie: Array<{ label: string; count: number; percent: number }>;
        platformRadar: Array<{ label: string; value: number }>;
        problemCategoryPie: Array<{ label: string; count: number; percent: number }>;
        defectTypePie: Array<{ label: string; count: number; percent: number }>;
        monthlyTrend: Array<{ month: string; count: number }>;
    };
    p1PlusBugs: { title: string; rows: any[] };
    rollbacks: { summary: string; rows: any[] };
    financialLosses: { summary: string; rows: any[] };
    newIntroBugs: { summary: string; rows: any[] };
};

export type QualityAnalysisSummary = {
    /** 核心发现问题（3-5 条） */
    keyFindings: string[];
    /** 风险识别（按高/中/低分级） */
    risks: Array<{ level: '高' | '中' | '低'; description: string }>;
    /** 改进建议（3-5 条可执行建议） */
    recommendations: string[];
    /** 行动计划（具体的下一步行动） */
    actionPlan: Array<{ priority: 'P0' | 'P1' | 'P2'; action: string; owner?: string }>;
    /** 综合评分（0-100） */
    overallScore: number;
    /** 综合评级 */
    overallRating: '优秀' | '良好' | '一般' | '需改进';
};

function parseSummaryJson(content: string): QualityAnalysisSummary | null {
    const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
    const jsonStr = jsonMatch ? jsonMatch[1].trim() : content.trim();
    try {
        const parsed = JSON.parse(jsonStr) as QualityAnalysisSummary;
        if (
            Array.isArray(parsed.keyFindings) &&
            Array.isArray(parsed.risks) &&
            Array.isArray(parsed.recommendations) &&
            Array.isArray(parsed.actionPlan) &&
            typeof parsed.overallScore === 'number'
        ) {
            return parsed;
        }
    } catch {
        return null;
    }
    return null;
}

async function generateHermesSummary(
    input: QualitySummaryInput,
): Promise<QualityAnalysisSummary | null> {
    const message = `你是资深质量管理专家。请根据以下质量指标生成质量分析总结。

要求：
1. 只输出 JSON，不要 Markdown，不要解释。
2. JSON 字段必须包含 keyFindings、risks、recommendations、actionPlan、overallScore、overallRating。
3. risks.level 只能是 高/中/低；actionPlan.priority 只能是 P0/P1/P2；overallRating 只能是 优秀/良好/一般/需改进。

输入数据：
${JSON.stringify({
    periodLabel: input.periodLabel,
    indicators: input.indicators,
    charts: input.charts,
    p1PlusBugs: input.p1PlusBugs,
    rollbacks: input.rollbacks,
    financialLosses: input.financialLosses,
    newIntroBugs: input.newIntroBugs,
}, null, 2)}`;

    try {
        const result = await invokeHermesAgent({
            message,
            timeoutSec: Number(process.env.QUALITY_LLM_HERMES_TIMEOUT_SEC) || 120,
        });
        return parseSummaryJson(result.text);
    } catch (error) {
        console.error('[llm-quality-summary] Hermes fallback failed:', error);
        return null;
    }
}

/**
 * 生成质量分析 LLM 总结；未配置密钥时返回基于规则的总结
 */
export async function generateQualitySummary(
    input: QualitySummaryInput,
): Promise<QualityAnalysisSummary> {
    const fallback = generateRuleBasedSummary(input);

    if (!OPENAI_API_KEY) {
        const hermes = await generateHermesSummary(input);
        if (hermes) {
            return hermes;
        }
        console.log('[llm-quality-summary] 未配置 OPENAI_API_KEY，使用规则生成');
        return fallback;
    }
    
    console.log('[llm-quality-summary] 开始调用 LLM API...');

    const system = `你是资深的质量管理专家，擅长电商/SaaS 系统的质量分析与改进。
请根据提供的质量指标数据，生成一份专业的质量分析总结报告。

报告必须包含以下四个部分：
1. **核心发现问题**：3-5 条最关键的质量现状发现，基于数据事实
2. **风险识别**：按高/中/低三级识别潜在风险，说明风险来源和影响
3. **改进建议**：3-5 条具体可执行的改进建议，针对性强
4. **行动计划**：按 P0/P1/P2 优先级排序的具体行动项

输出格式（严格 JSON）：
{
  "keyFindings": ["发现 1", "发现 2", ...],
  "risks": [{"level": "高", "description": "..."}, ...],
  "recommendations": ["建议 1", "建议 2", ...],
  "actionPlan": [{"priority": "P0", "action": "..."}, ...],
  "overallScore": 75,
  "overallRating": "良好"
}

评分标准：
- 优秀 (90-100): 修复率≥95%，无 P1 问题，无回滚/资损
- 良好 (75-89): 修复率≥85%，P1 问题≤2 个，无回滚/资损
- 一般 (60-74): 修复率≥70%，P1 问题≤5 个，或有 1 次回滚
- 需改进 (<60): 修复率<70%，或 P1 问题>5 个，或有资损

保持客观专业，用数据支撑结论，建议要具体可落地。`;

    const user = `请分析以下质量数据并生成总结报告：

**统计周期**: ${input.periodLabel}

**核心指标**:
${input.indicators.map(i => `- ${i.name}: ${i.currentValue}（${i.status}）- ${i.compareNote}`).join('\n')}

**图表数据摘要**:
- 修复率：${input.charts.repairRate}%
- 新引入占比：${input.charts.newIntroPercent}%
- 优先级分布：${JSON.stringify(input.charts.priorityPie)}
- 平台分布：${JSON.stringify(input.charts.platformRadar)}
- 问题分类：${JSON.stringify(input.charts.problemCategoryPie)}
- 缺陷类别：${JSON.stringify(input.charts.defectTypePie)}
- 月度趋势：${JSON.stringify(input.charts.monthlyTrend)}

**重点问题**:
- P1+ Bug: ${input.p1PlusBugs.title}
- 回滚：${input.rollbacks.summary}
- 资损：${input.financialLosses.summary}
- 新引入：${input.newIntroBugs.summary}

请只输出 JSON，不要 Markdown 格式，不要额外解释。`;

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

        console.log('[llm-quality-summary] API 响应状态:', res.status, '有 choices:', !!data.choices?.length);

        if (!res.ok || data.error) {
            console.error('[llm-quality-summary] API error:', data.error || res.statusText);
            const hermes = await generateHermesSummary(input);
            if (hermes) {
                return hermes;
            }
            return fallback;
        }

        const content = data.choices?.[0]?.message?.content?.trim() ?? '';
        console.log('[llm-quality-summary] LLM 返回内容长度:', content.length);
        
        if (!content) {
            console.warn('[llm-quality-summary] LLM 返回空内容');
            const hermes = await generateHermesSummary(input);
            if (hermes) {
                return hermes;
            }
            return fallback;
        }

        const parsed = parseSummaryJson(content);
        if (parsed) {
            return parsed;
        }

        console.error('[llm-quality-summary] JSON parse error');
        const hermes = await generateHermesSummary(input);
        if (hermes) {
            return hermes;
        }
        return fallback;
    } catch (e) {
        console.error('[llm-quality-summary] Exception:', e);
        const hermes = await generateHermesSummary(input);
        if (hermes) {
            return hermes;
        }
            return fallback;
    }
}

/**
 * 基于规则的兜底总结（LLM 不可用时使用）
 */
function generateRuleBasedSummary(input: QualitySummaryInput): QualityAnalysisSummary {
    const keyFindings: string[] = [];
    const risks: Array<{ level: '高' | '中' | '低'; description: string }> = [];
    const recommendations: string[] = [];
    const actionPlan: Array<{ priority: 'P0' | 'P1' | 'P2'; action: string }> = [];

    // 分析指标
    const repairRate = input.charts.repairRate;
    const newIntroPercent = input.charts.newIntroPercent;
    const p1Count = input.p1PlusBugs.rows.length;
    const rollbackCount = input.rollbacks.rows.length;
    const financialCount = input.financialLosses.rows.length;

    // 核心发现
    if (repairRate >= 90) {
        keyFindings.push(`修复率 ${repairRate}% 达到优秀水平，团队响应效率高`);
    } else if (repairRate >= 70) {
        keyFindings.push(`修复率 ${repairRate}% 处于良好水平，仍有提升空间`);
    } else {
        keyFindings.push(`修复率 ${repairRate}% 偏低，需重点关注问题跟进效率`);
    }

    if (newIntroPercent > 30) {
        keyFindings.push(`新引入问题占比 ${newIntroPercent}% 较高，代码质量需加强`);
    } else if (newIntroPercent > 15) {
        keyFindings.push(`新引入问题占比 ${newIntroPercent}% 处于中等水平`);
    } else {
        keyFindings.push(`新引入问题占比 ${newIntroPercent}% 控制在较好水平`);
    }

    if (p1Count > 0) {
        keyFindings.push(`发现 ${p1Count} 个 P1 级高优先级问题，需优先处理`);
    }

    if (rollbackCount > 0) {
        keyFindings.push(`发生 ${rollbackCount} 次紧急回滚，发布流程需优化`);
    }

    if (financialCount > 0) {
        keyFindings.push(`发生 ${financialCount} 起资损问题，需立即复盘改进`);
    }

    // 风险识别
    if (financialCount > 0) {
        risks.push({ level: '高', description: '资损问题直接影响用户信任和业务收入' });
    }
    if (rollbackCount > 0) {
        risks.push({ level: '高', description: '紧急回滚反映发布前测试覆盖不足' });
    }
    if (p1Count > 3) {
        risks.push({ level: '中', description: '多个高优先级问题累积可能影响核心功能' });
    }
    if (newIntroPercent > 25) {
        risks.push({ level: '中', description: '新引入问题占比高，代码审查和测试需加强' });
    }
    if (repairRate < 70) {
        risks.push({ level: '中', description: '修复率低可能导致问题堆积和用户不满' });
    }

    // 改进建议
    if (p1Count > 0) {
        recommendations.push('建立 P1 问题快速响应机制，确保 24 小时内修复');
    }
    if (rollbackCount > 0) {
        recommendations.push('完善发布前检查清单，增加回归测试覆盖率');
    }
    if (newIntroPercent > 20) {
        recommendations.push('加强代码审查流程，引入自动化代码质量检查');
    }
    recommendations.push('建立问题复盘机制，每周分析 Top3 问题根因');
    recommendations.push('完善监控告警体系，提前发现潜在问题');

    // 行动计划
    if (financialCount > 0) {
        actionPlan.push({ priority: 'P0', action: '立即组织资损问题复盘，制定防范措施' });
    }
    if (p1Count > 0) {
        actionPlan.push({ priority: 'P0', action: '优先修复所有 P1 级问题' });
    }
    if (rollbackCount > 0) {
        actionPlan.push({ priority: 'P1', action: '优化发布流程，增加灰度发布环节' });
    }
    actionPlan.push({ priority: 'P1', action: '建立质量周报机制，持续跟踪核心指标' });
    actionPlan.push({ priority: 'P2', action: '完善测试用例库，提升自动化测试覆盖率' });

    // 综合评分
    let score = 100;
    score -= Math.max(0, (90 - repairRate) * 0.5); // 修复率影响
    score -= Math.min(30, newIntroPercent * 0.5); // 新引入占比影响
    score -= p1Count * 5; // P1 问题影响
    score -= rollbackCount * 10; // 回滚影响
    score -= financialCount * 20; // 资损影响
    score = Math.max(0, Math.min(100, Math.round(score)));

    let rating: '优秀' | '良好' | '一般' | '需改进';
    if (score >= 90) rating = '优秀';
    else if (score >= 75) rating = '良好';
    else if (score >= 60) rating = '一般';
    else rating = '需改进';

    return {
        keyFindings,
        risks,
        recommendations,
        actionPlan,
        overallScore: score,
        overallRating: rating,
    };
}
