/**
 * 测试用例批量删除：按 ID 列表或按模块删除
 */
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const { ids, module: moduleName } = body as { ids?: string[]; module?: string };

        if (ids && Array.isArray(ids) && ids.length > 0) {
            const { count } = await prisma.testCase.deleteMany({
                where: { id: { in: ids } },
            });
            return NextResponse.json({ success: true, count });
        }

        if (moduleName && typeof moduleName === 'string') {
            const { count } = await prisma.testCase.deleteMany({
                where: { module: moduleName.trim() },
            });
            return NextResponse.json({ success: true, count });
        }

        return NextResponse.json(
            { error: '请提供 ids（数组）或 module（模块名）' },
            { status: 400 }
        );
    } catch (e) {
        console.error('batch-delete error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
