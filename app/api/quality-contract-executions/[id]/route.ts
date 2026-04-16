/**
 * 质量契约执行记录 API：审核动作更新
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

export async function PATCH(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const body = await request.json();
        const reviewStatus = String(body.reviewStatus || '').trim();
        const reviewNote =
            body.reviewNote === undefined || body.reviewNote === null
                ? null
                : String(body.reviewNote).trim() || null;
        const externalDefectKey =
            body.externalDefectKey === undefined || body.externalDefectKey === null
                ? undefined
                : String(body.externalDefectKey).trim() || null;
        const defectStatus =
            body.defectStatus === undefined || body.defectStatus === null
                ? undefined
                : String(body.defectStatus).trim() || null;
        const defectStatusNote =
            body.defectStatusNote === undefined || body.defectStatusNote === null
                ? undefined
                : String(body.defectStatusNote).trim() || null;
        const pingcodeDraftPayload =
            body.pingcodeDraftPayload === undefined || body.pingcodeDraftPayload === null
                ? undefined
                : String(body.pingcodeDraftPayload);

        if (
            reviewStatus &&
            !['pending', 'bug_confirmed', 'false_positive', 'ignored'].includes(reviewStatus)
        ) {
            return NextResponse.json({ error: '无效的 reviewStatus' }, { status: 400 });
        }
        if (
            defectStatus &&
            !['open', 'in_progress', 'fixed', 'closed', 'rejected'].includes(defectStatus)
        ) {
            return NextResponse.json({ error: '无效的 defectStatus' }, { status: 400 });
        }

        const updated = await prisma.qualityContractExecution.update({
            where: { id },
            data: {
                ...(reviewStatus
                    ? {
                          reviewStatus,
                          reviewNote,
                          reviewedAt: reviewStatus === 'pending' ? null : new Date(),
                      }
                    : {}),
                ...(externalDefectKey !== undefined ? { externalDefectKey } : {}),
                ...(defectStatus !== undefined
                    ? {
                          defectStatus,
                          defectStatusNote:
                              defectStatus === null ? null : defectStatusNote === undefined ? null : defectStatusNote,
                          defectStatusUpdatedAt: defectStatus ? new Date() : null,
                      }
                    : {}),
                ...(pingcodeDraftPayload !== undefined
                    ? {
                          pingcodeDraftPayload,
                          pingcodePreparedAt: pingcodeDraftPayload ? new Date() : null,
                      }
                    : {}),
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
    } catch (e) {
        console.error('quality-contract-executions PATCH error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
