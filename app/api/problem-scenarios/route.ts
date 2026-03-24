/**
 * 问题场景与 SOP API：列表、创建
 * 场景编号自动累加
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

export async function GET() {
    try {
        const list = await prisma.problemScenario.findMany({
            orderBy: { updatedAt: 'desc' },
            take: 500,
        });
        return NextResponse.json(list);
    } catch (e) {
        console.error('problem-scenarios GET error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}

/** 计算下一个场景编号（3 位数字，如 001、002） */
async function nextSceneCode(): Promise<string> {
    const max = await prisma.problemScenario.findFirst({
        orderBy: { code: 'desc' },
        select: { code: true },
    });
    if (!max) return '001';
    const n = parseInt(max.code, 10);
    return String(Math.min((isNaN(n) ? 0 : n) + 1, 999)).padStart(3, '0');
}

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const { code, title, platform, module: moduleVal, sopContent, commands, links, inAgent } =
            body;

        if (!title || !sopContent) {
            return NextResponse.json(
                { error: '缺少必填字段：title, sopContent' },
                { status: 400 }
            );
        }

        const finalCode = code && String(code).trim() ? String(code).trim() : await nextSceneCode();

        const created = await prisma.problemScenario.create({
            data: {
                code: finalCode,
                title,
                platform: platform ?? '多平台',
                module: moduleVal ?? '其他',
                sopContent,
                commands: commands ?? null,
                links: links ?? null,
                inAgent: inAgent ?? true,
            },
        });
        return NextResponse.json(created);
    } catch (e) {
        console.error('problem-scenarios POST error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
