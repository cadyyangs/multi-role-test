/**
 * 质量契约草稿生成：根据需求文本提取业务规则、推荐验证方案与边界提示
 */
import { NextRequest, NextResponse } from 'next/server';

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_API_BASE =
    process.env.OPENAI_API_BASE || 'https://dashscope.aliyuncs.com/compatible-mode/v1';
const OPENAI_MODEL = process.env.OPENAI_MODEL;

type GeneratedContractDraft = {
    title: string;
    module: string;
    level: string;
    rule: string;
    verificationMethods: string[];
    verificationReason: string;
    boundaryHints: string;
    source?: string;
};

function resolveApiUrl(): string {
    const base = OPENAI_API_BASE.replace(/\/$/, '');
    if (base.endsWith('/chat/completions')) return base;
    if (base.includes('/v1')) return `${base}/chat/completions`;
    return `${base}/v1/chat/completions`;
}

function resolveTextModel(): string {
    return OPENAI_MODEL || (OPENAI_API_BASE.includes('dashscope') ? 'qwen-turbo' : 'gpt-4o-mini');
}

function buildSystemPrompt() {
    return `你是资深 QA 架构师，负责把需求文本提炼成“质量契约”草稿。

质量契约描述的是“系统必须满足什么规则”，不是测试步骤。

你的任务：
1. 从需求中提取清晰、可验证的业务规则
2. 为每条规则推荐验证方式：
   - code_review
   - api_test
   - ui_test
3. 给出推荐理由与边界提示
4. 规则要尽量去实现细节化，避免写成点击步骤

输出要求：
- 严格输出 JSON 数组，不要输出解释
- 每个元素格式如下：
{
  "title": "契约标题",
  "module": "模块路径，如 订单 > 优惠券叠加",
  "level": "P0|P1|P2",
  "rule": "系统应该满足什么",
  "verificationMethods": ["code_review","api_test"],
  "verificationReason": "为什么推荐这些方式",
  "boundaryHints": "边界情况，多个点可写成多行",
  "source": "可选，来源标识"
}

推荐规则：
- 纯逻辑/阈值/权限/幂等：优先 code_review
- 数值计算/状态变更/精度：优先 code_review + api_test
- 前后端联动/交互/展示一致性：优先 ui_test，必要时配合 api_test/code_review
- P0 资金、安全、核心交易链路：倾向组合验证

数量要求：
- 尽量输出 5-12 条高质量契约
- 宁可少一些，也不要泛泛而谈`;
}

function parseDrafts(text: string): GeneratedContractDraft[] {
    const match = text.match(/\[[\s\S]*\]/);
    if (!match) return [];
    try {
        const arr = JSON.parse(match[0]) as unknown[];
        if (!Array.isArray(arr)) return [];
        return arr
            .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
            .map((item) => ({
                title: String(item.title ?? '').trim(),
                module: String(item.module ?? '').trim(),
                level: String(item.level ?? 'P1').trim() || 'P1',
                rule: String(item.rule ?? '').trim(),
                verificationMethods: Array.isArray(item.verificationMethods)
                    ? item.verificationMethods
                          .map((v) => String(v).trim())
                          .filter((v) =>
                              ['code_review', 'api_test', 'ui_test'].includes(v)
                          )
                    : [],
                verificationReason: String(item.verificationReason ?? '').trim(),
                boundaryHints: String(item.boundaryHints ?? '').trim(),
                source:
                    item.source === undefined || item.source === null
                        ? undefined
                        : String(item.source).trim(),
            }))
            .filter((item) => item.title && item.module && item.rule)
            .map((item) => ({
                ...item,
                verificationMethods:
                    item.verificationMethods.length > 0 ? item.verificationMethods : ['code_review'],
            }));
    } catch {
        return [];
    }
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const requirement = String(body.requirement || '').trim();
        const source = String(body.source || '').trim();

        if (!requirement) {
            return NextResponse.json({ error: '缺少 requirement' }, { status: 400 });
        }

        if (!OPENAI_API_KEY) {
            return NextResponse.json(
                { error: '未配置 OPENAI_API_KEY，请先在 .env.local 中配置 LLM 环境' },
                { status: 503 }
            );
        }

        const response = await fetch(resolveApiUrl(), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${OPENAI_API_KEY}`,
            },
            body: JSON.stringify({
                model: resolveTextModel(),
                messages: [
                    { role: 'system', content: buildSystemPrompt() },
                    {
                        role: 'user',
                        content: `请基于以下需求提取质量契约草稿，严格输出 JSON 数组。\n\n来源：${
                            source || '未填写'
                        }\n\n需求内容：\n${requirement}`,
                    },
                ],
                temperature: 0.2,
            }),
        });

        const data = (await response.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
            error?: { message?: string };
        };

        if (!response.ok || data.error) {
            return NextResponse.json(
                { error: data.error?.message || 'LLM 生成失败' },
                { status: 502 }
            );
        }

        const content = data.choices?.[0]?.message?.content?.trim() ?? '';
        const drafts = parseDrafts(content).map((item) => ({
            ...item,
            source: item.source || source || undefined,
        }));

        if (drafts.length === 0) {
            return NextResponse.json(
                { error: '未能从模型输出中解析出质量契约草稿' },
                { status: 422 }
            );
        }

        return NextResponse.json({ drafts });
    } catch (e) {
        console.error('quality-contracts generate error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
