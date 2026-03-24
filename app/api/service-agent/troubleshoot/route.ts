/**
 * 智能排查：基于问题SOP，关键词检索 + LLM 给出排查结论
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_API_BASE =
    process.env.OPENAI_API_BASE || 'https://api.openai.com/v1';

async function callLLM(
    query: string,
    sops: { title: string; sopContent: string; commands: string | null }[]
): Promise<string> {
    if (!OPENAI_API_KEY) {
        return '未配置 LLM（OPENAI_API_KEY），仅展示匹配的 SOP。';
    }
    const sopText = sops
        .map(
            (s, i) =>
                `【${i + 1}】${s.title}\n${s.sopContent}${s.commands ? `\n命令/脚本：\n${s.commands}` : ''}`
        )
        .join('\n\n---\n\n');
    const system = `你是电商店铺管理软件的质量排查助手。根据用户问题描述和已有的问题 SOP（标准化排查步骤），给出简明扼要的排查结论与建议。
只基于提供的 SOP 内容回答，不要编造。若无相关 SOP，如实说明。`;
    const user = `## 用户问题
${query}

## 参考 SOP
${sopText || '（无匹配 SOP）'}

请给出：1) 是否与已知 SOP 相关；2) 建议排查步骤或结论；3) 若无关，建议补充的方向。`;
    try {
        const res = await fetch(`${OPENAI_API_BASE.replace(/\/$/, '')}/chat/completions`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${OPENAI_API_KEY}`,
            },
            body: JSON.stringify({
                model: 'qwen-turbo',
                messages: [
                    { role: 'system', content: system },
                    { role: 'user', content: user },
                ],
                max_tokens: 1024,
                temperature: 0.3,
            }),
        });
        const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
            error?: { message?: string };
        };
        if (!res.ok || data.error) {
            console.error('LLM error', data.error || res.statusText);
            return `LLM 调用失败：${data.error?.message || res.statusText}`;
        }
        const content = data.choices?.[0]?.message?.content?.trim();
        return content || 'LLM 未返回内容';
    } catch (e) {
        console.error('LLM call error', e);
        return `LLM 调用异常：${String(e)}`;
    }
}

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const { query } = body as { query?: string };

        if (!query || typeof query !== 'string') {
            return NextResponse.json(
                { success: false, error: '请提供 query 字段（问题描述）' },
                { status: 400 }
            );
        }

        const keywords = query
            .trim()
            .split(/\s+/)
            .filter((w) => w.length > 1);

        const scenarios = await prisma.problemScenario.findMany({
            where: { inAgent: true },
            orderBy: { updatedAt: 'desc' },
        });

        const matched = scenarios.filter((s) => {
            const text = `${s.title} ${s.platform} ${s.module} ${s.sopContent}`.toLowerCase();
            return keywords.some((kw) => text.includes(kw.toLowerCase()));
        });

        const inAgentCount = scenarios.length;

        const llmConclusion = await callLLM(
            query.trim(),
            matched.map((s) => ({
                title: s.title,
                sopContent: s.sopContent,
                commands: s.commands,
            }))
        );

        return NextResponse.json({
            success: true,
            data: {
                matchedScenarios: matched.map((s) => ({
                    id: s.id,
                    code: s.code,
                    title: s.title,
                    platform: s.platform,
                    module: s.module,
                    sopContent: s.sopContent,
                    commands: s.commands,
                    links: s.links,
                })),
                inAgentCoverage: inAgentCount,
                summary:
                    matched.length > 0
                        ? `匹配到 ${matched.length} 个相关排查 SOP`
                        : inAgentCount > 0
                          ? '未匹配到相关 SOP，请尝试其他关键词或前往问题场景库补充'
                          : '暂无纳入 Agent 的场景，请先在问题场景库中标记「是否纳入 Agent」',
                llmConclusion,
            },
        });
    } catch (e) {
        console.error('troubleshoot error', e);
        return NextResponse.json(
            { success: false, error: String(e) },
            { status: 500 }
        );
    }
}
