/**
 * 规则知识库 API：单条更新、删除
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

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
