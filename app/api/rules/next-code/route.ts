/**
 * 规则知识库：下一个可用数字编号（纯数字 `code` 递增）
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getNextRuleCode } from '@/lib/rule-code';

export async function GET() {
    try {
        const nextCode = await getNextRuleCode(prisma);
        return NextResponse.json({ nextCode });
    } catch (e) {
        console.error('rules next-code GET error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
