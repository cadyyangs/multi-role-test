/**
 * 问题场景与 SOP API：单条更新、删除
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
        const { code, title, platform, module: moduleVal, sopContent, commands, links, inAgent } =
            body;

        const data: Record<string, unknown> = {};
        if (code !== undefined) data.code = code;
        if (title !== undefined) data.title = title;
        if (platform !== undefined) data.platform = platform;
        if (moduleVal !== undefined) data.module = moduleVal;
        if (sopContent !== undefined) data.sopContent = sopContent;
        if (commands !== undefined) data.commands = commands;
        if (links !== undefined) data.links = links;
        if (inAgent !== undefined) data.inAgent = inAgent;

        const updated = await prisma.problemScenario.update({
            where: { id },
            data,
        });
        return NextResponse.json(updated);
    } catch (e) {
        console.error('problem-scenarios PUT error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}

export async function DELETE(
    _request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        await prisma.problemScenario.delete({ where: { id } });
        return NextResponse.json({ success: true });
    } catch (e) {
        console.error('problem-scenarios DELETE error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
