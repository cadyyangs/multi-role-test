import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { buildDefectDraft } from '@/lib/quality-contract-defect-draft';

export async function POST(
    _request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const execution = await prisma.qualityContractExecution.findUnique({
            where: { id },
            include: {
                contract: true,
                testRun: true,
            },
        });

        if (!execution) {
            return NextResponse.json({ error: '执行记录不存在' }, { status: 404 });
        }

        if (execution.reviewStatus !== 'bug_confirmed') {
            return NextResponse.json(
                { error: '只有已确认 Bug 的执行记录才能生成缺陷草稿' },
                { status: 400 }
            );
        }

        const { defectPriority, defectDraftTitle, defectDraftBody } = buildDefectDraft(execution);

        const updated = await prisma.qualityContractExecution.update({
            where: { id },
            data: {
                defectDraftTitle,
                defectDraftBody,
                defectPriority,
                defectDraftCreatedAt: new Date(),
            },
            include: {
                contract: {
                    select: {
                        id: true,
                        code: true,
                        title: true,
                        module: true,
                        level: true,
                    },
                },
            },
        });

        return NextResponse.json(updated);
    } catch (error) {
        console.error('draft bug generation failed', error);
        return NextResponse.json({ error: String(error) }, { status: 500 });
    }
}
