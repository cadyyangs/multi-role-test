/**
 * 规则知识库 API：单条更新、删除
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { buildRuleTableStorageFields } from '@/lib/rule-table-fields';

export async function PUT(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const body = await request.json();
        const { code, title, platform, ruleType, content, scenarios } = body;

        const data: Record<string, unknown> = {};
        if (code !== undefined) data.code = code;
        if (title !== undefined) data.title = title;
        if (platform !== undefined) data.platform = platform;
        if (ruleType !== undefined) data.ruleType = ruleType;
        if (content !== undefined) data.content = content;
        if (scenarios !== undefined) data.scenarios = scenarios;
        if (title !== undefined || platform !== undefined || ruleType !== undefined || content !== undefined || scenarios !== undefined) {
            const existing = await prisma.rule.findUnique({ where: { id } });
            if (!existing) {
                return NextResponse.json({ error: '规则不存在' }, { status: 404 });
            }

            Object.assign(
                data,
                buildRuleTableStorageFields({
                    code: typeof data.code === 'string' ? data.code : existing.code,
                    title: typeof data.title === 'string' ? data.title : existing.title,
                    platform: typeof data.platform === 'string' ? data.platform : existing.platform,
                    ruleType: typeof data.ruleType === 'string' ? data.ruleType : existing.ruleType,
                    content: typeof data.content === 'string' ? data.content : existing.content,
                    scenarios: (data.scenarios as string | null | undefined) ?? existing.scenarios,
                })
            );
        }

        const updated = await prisma.rule.update({
            where: { id },
            data,
        });
        return NextResponse.json(updated);
    } catch (e) {
        console.error('rules PUT error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}

export async function DELETE(
    _request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        await prisma.rule.delete({ where: { id } });
        return NextResponse.json({ success: true });
    } catch (e) {
        console.error('rules DELETE error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
