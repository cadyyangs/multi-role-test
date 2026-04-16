/**
 * 规则知识库筛选项 API
 * 按当前 tab 和平台返回功能筛选项，
 * 用于减少主列表接口负担，避免每次列表加载都顺带计算筛选选项。
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { normalizeRuleTypeTab } from '@/lib/rule-type-tabs';

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        const type = normalizeRuleTypeTab(searchParams.get('type') || '');
        const platform = searchParams.get('platform');
        const rows = await prisma.rule.findMany({
            where: {
                ...(type ? { tabType: type } : {}),
                ...(platform ? { platform } : {}),
            },
            select: { functionName: true },
            orderBy: { functionName: 'asc' },
        });

        return NextResponse.json({
            functions: Array.from(new Set(rows.map((item) => item.functionName).filter(Boolean))),
        });
    } catch (e) {
        console.error('rules filter-options GET error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
