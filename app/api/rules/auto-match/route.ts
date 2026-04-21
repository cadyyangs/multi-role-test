import { NextResponse } from 'next/server';

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_API_BASE = process.env.OPENAI_API_BASE || 'https://dashscope.aliyuncs.com/compatible-mode/v1';
const OPENAI_MODEL = process.env.OPENAI_MODEL;
const OPENAI_VISION_MODEL = process.env.OPENAI_VISION_MODEL;

const ALLOWED_FIELDS = [
    'platform',
    'functionName',
    'failureMessage',
    'failureReason',
    'solution',
    'remark',
    'problemForm',
    'affectedInfo',
    'problemDescription',
    'knowledgeType',
    'cause',
    'imageText',
    'sourceUpdatedAt',
] as const;

type AllowedField = (typeof ALLOWED_FIELDS)[number];

function resolveApiUrl() {
    const base = OPENAI_API_BASE.replace(/\/$/, '');
    if (base.endsWith('/chat/completions')) {
        return base;
    }
    if (base.includes('/v1')) {
        return `${base}/chat/completions`;
    }
    return `${base}/v1/chat/completions`;
}

function resolveVisionModel() {
    if (OPENAI_VISION_MODEL) {
        return OPENAI_VISION_MODEL;
    }
    return OPENAI_API_BASE.includes('dashscope') ? 'qwen-vl-plus' : 'gpt-4o';
}

function resolveTextModel() {
    if (OPENAI_MODEL) {
        return OPENAI_MODEL;
    }
    return OPENAI_API_BASE.includes('dashscope') ? 'qwen-turbo' : 'gpt-4o-mini';
}

function extractJsonObject(raw: string) {
    const trimmed = raw.trim();
    const codeBlock = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = codeBlock ? codeBlock[1].trim() : trimmed;
    const objectMatch = candidate.match(/\{[\s\S]*\}/);
    if (!objectMatch) {
        throw new Error('模型未返回 JSON 对象');
    }
    return JSON.parse(objectMatch[0]) as Record<string, unknown>;
}

function sanitizeFields(payload: Record<string, unknown>) {
    const fields: Partial<Record<AllowedField, string | string[]>> = {};

    ALLOWED_FIELDS.forEach((field) => {
        const value = payload[field];
        if (typeof value === 'string') {
            const trimmed = value.trim();
            if (trimmed) {
                fields[field] = trimmed;
            }
            return;
        }

        if (Array.isArray(value)) {
            const normalized = value.map((item) => String(item).trim()).filter(Boolean);
            if (normalized.length > 0) {
                fields[field] = normalized;
            }
        }
    });

    return fields;
}

function buildSystemPrompt(ruleType: string) {
    return `你是规则知识库的字段提取助手。请从用户提供的文本和截图中，提取“新增规则”表单可直接回填的字段。

当前分类：${ruleType || '未指定'}

提取要求：
1. 只能提取内容中明确出现的字段，不要编造。
2. 若同一字段未出现，直接忽略，不要输出空字符串。
3. 若截图里有文字，请优先做 OCR 后提取。
4. knowledgeType 可返回字符串数组；其他字段返回字符串。
5. 不要总结，不要改写字段名，只能使用以下 JSON key：
   - platform: 平台 / 所属平台 / 适用平台
   - functionName: 功能 / 功能点 / 模块
   - failureMessage: 报错信息 / 失败报错 / 常见问题
   - failureReason: 问题原因 / 失败原因
   - solution: 处理方式 / 解决方式
   - remark: 备注 / 相关Jira工单
   - problemForm: 问题状态 / 问题表现形式
   - affectedInfo: 淘宝工单编号 / 工单编号 / 被影响信息
   - problemDescription: 补充信息 / 问题描述
   - knowledgeType: 知识点类型
   - cause: 原因
   - imageText: 仅当原文里明确给出了图片 URL 或“贴图”文本时再返回
   - sourceUpdatedAt: 更新时间

严格只输出一个 JSON 对象，不要输出 Markdown 或解释。`;
}

export async function POST(request: Request) {
    try {
        const body = (await request.json()) as {
            text?: string;
            images?: string[];
            ruleType?: string;
        };

        const text = typeof body.text === 'string' ? body.text.trim() : '';
        const images = Array.isArray(body.images) ? body.images.filter((item) => typeof item === 'string' && item.trim()) : [];
        const ruleType = typeof body.ruleType === 'string' ? body.ruleType.trim() : '';

        if (!text && images.length === 0) {
            return NextResponse.json({ error: '请提供 text 或 images' }, { status: 400 });
        }

        if (!OPENAI_API_KEY) {
            return NextResponse.json({ error: '未配置 OPENAI_API_KEY，暂不支持图文识别' }, { status: 503 });
        }

        const parts: Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }> = [];
        parts.push({
            type: 'text',
            text: [
                '请提取规则表单字段。',
                text ? `原始文本如下：\n${text}` : '原始文本为空，请重点识别截图中的字段。',
            ].join('\n\n'),
        });
        images.forEach((image) => {
            parts.push({
                type: 'image_url',
                image_url: { url: image },
            });
        });

        const hasImages = images.length > 0;
        const userContent = hasImages ? parts : parts[0]?.type === 'text' ? parts[0].text : '';
        const response = await fetch(resolveApiUrl(), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${OPENAI_API_KEY}`,
            },
            body: JSON.stringify({
                model: hasImages ? resolveVisionModel() : resolveTextModel(),
                messages: [
                    { role: 'system', content: buildSystemPrompt(ruleType) },
                    { role: 'user', content: userContent },
                ],
                temperature: 0.1,
                max_tokens: 2048,
            }),
        });

        const data = (await response.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
            error?: { message?: string };
        };

        if (!response.ok || data.error) {
            return NextResponse.json(
                { error: data.error?.message || '图文识别失败' },
                { status: response.status || 500 },
            );
        }

        const content = data.choices?.[0]?.message?.content?.trim() || '';
        if (!content) {
            return NextResponse.json({ fields: {} });
        }

        const parsed = extractJsonObject(content);
        return NextResponse.json({
            fields: sanitizeFields(parsed),
        });
    } catch (error) {
        console.error('rules auto-match error', error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : '图文识别失败' },
            { status: 500 },
        );
    }
}
