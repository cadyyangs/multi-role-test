/**
 * 规则知识库 API：列表、创建
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        const platform = searchParams.get('platform');

        const where = platform ? { platform } : {};

        const list = await prisma.rule.findMany({
            where,
            orderBy: { updatedAt: 'desc' },
            take: 500,
        });
        return NextResponse.json(list);
    } catch (e) {
        console.error('rules GET error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const { code, title, platform, ruleType, content, scenarios } = body;

        if (!code || !title || !platform || !ruleType || !content) {
            return NextResponse.json(
                { error: '缺少必填字段：code, title, platform, ruleType, content' },
                { status: 400 }
            );
        }

        const created = await prisma.rule.create({
            data: {
                code,
                title,
                platform,
                ruleType,
                content,
                scenarios: scenarios ?? null,
            },
        });
        return NextResponse.json(created);
    } catch (e) {
        console.error('rules POST error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
