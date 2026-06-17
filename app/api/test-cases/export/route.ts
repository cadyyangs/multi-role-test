/**
 * 测试用例导出 Excel
 */
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import * as XLSX from 'xlsx';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
    try {
        const { searchParams } = new URL(request.url);
        const ids = searchParams.get('ids');
        const moduleFilter = searchParams.get('module');
        const platformFilter = searchParams.get('platform');
        const caseTypeFilter = searchParams.get('caseType');
        const qualityContractId = searchParams.get('qualityContractId');

        const where: any = {};
        if (ids) {
            where.id = { in: ids.split(',') };
        } else {
            if (moduleFilter) where.module = moduleFilter;
            if (platformFilter) where.platformNote = platformFilter;
            if (caseTypeFilter) where.caseType = caseTypeFilter;
            if (qualityContractId) where.qualityContractId = qualityContractId;
        }

        const list = await prisma.testCase.findMany({
            where,
            orderBy: [{ module: 'asc' }, { caseId: 'asc' }],
            take: 2000,
            include: {
                qualityContract: {
                    select: {
                        code: true,
                        title: true,
                        level: true,
                    },
                },
            },
        });

        const rows = list.map((c) => ({
            质量契约: c.qualityContract
                ? `${c.qualityContract.code} ${c.qualityContract.title}`
                : '',
            '用例ID': c.caseId,
            模块: c.module,
            标题: c.title,
            优先级: c.priority,
            用例类型: c.caseType,
            前置条件: c.precondition ?? '',
            测试步骤: c.steps ?? '',
            测试数据: c.testData ?? '',
            预期结果: c.expectedResult ?? '',
            平台标注: c.platformNote ?? '',
        }));

        const ws = XLSX.utils.json_to_sheet(rows);
        const colWidths = [
            { wch: 32 },
            { wch: 25 },
            { wch: 12 },
            { wch: 50 },
            { wch: 8 },
            { wch: 12 },
            { wch: 30 },
            { wch: 40 },
            { wch: 20 },
            { wch: 30 },
            { wch: 15 },
        ];
        ws['!cols'] = colWidths;

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, '测试用例');

        const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
        const filename = `测试用例${moduleFilter ? `-${moduleFilter}` : ''}-${Date.now()}.xlsx`;

        return new NextResponse(buf, {
            headers: {
                'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
            },
        });
    } catch (e) {
        console.error('export error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
