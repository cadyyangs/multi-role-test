import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import {
    buildDefectDraft,
    buildPingCodeDraftPayload,
} from '@/lib/quality-contract-defect-draft';
import { buildPingCodeDefectBoardUrl } from '@/lib/pingcode-links';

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
                { error: '只有已确认 Bug 的执行记录才能准备 PingCode 创建载荷' },
                { status: 400 }
            );
        }

        const draft = buildDefectDraft(execution);
        const payload = buildPingCodeDraftPayload({
            defectPriority: draft.defectPriority,
            defectDraftTitle: draft.defectDraftTitle,
            defectDraftBody: draft.defectDraftBody,
            contract: {
                code: execution.contract.code,
                module: execution.contract.module,
                level: execution.contract.level,
            },
            testRun: {
                runId: execution.testRun.runId,
                environment: execution.testRun.environment,
                platform: execution.testRun.platform,
                taskName: execution.testRun.taskName,
            },
        });

        const updated = await prisma.qualityContractExecution.update({
            where: { id },
            data: {
                defectDraftTitle: draft.defectDraftTitle,
                defectDraftBody: draft.defectDraftBody,
                defectPriority: draft.defectPriority,
                defectDraftCreatedAt: execution.defectDraftCreatedAt || new Date(),
                pingcodeDraftPayload: JSON.stringify(payload, null, 2),
                pingcodePreparedAt: new Date(),
            },
        });

        return NextResponse.json({
            success: true,
            executionId: updated.id,
            pingcodePreparedAt: updated.pingcodePreparedAt,
            pingcodeDraftPayload: updated.pingcodeDraftPayload,
            pingcodeCreateUrl: buildPingCodeDefectBoardUrl(),
        });
    } catch (error) {
        console.error('prepare-pingcode POST error', error);
        return NextResponse.json({ error: String(error) }, { status: 500 });
    }
}
