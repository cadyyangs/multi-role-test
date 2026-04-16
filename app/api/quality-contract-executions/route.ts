/**
 * 质量契约执行记录 API：按 runId 查询、批量写入
 */
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

function normalizeRecords(input: unknown): Array<Record<string, unknown>> {
    if (!Array.isArray(input)) return [];
    return input.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object');
}

export async function GET(request: NextRequest) {
    try {
        const { searchParams } = new URL(request.url);
        const runId = searchParams.get('runId');
        const contractId = searchParams.get('contractId');

        if (!runId && !contractId) {
            return NextResponse.json(
                { error: '缺少查询条件：runId 或 contractId' },
                { status: 400 }
            );
        }

        const list = await prisma.qualityContractExecution.findMany({
            where: {
                ...(runId ? { runId } : {}),
                ...(contractId ? { contractId } : {}),
            },
            orderBy: { createdAt: 'desc' },
            take: 500,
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

        return NextResponse.json(list);
    } catch (e) {
        console.error('quality-contract-executions GET error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const runId = String(body.runId || '').trim();
        const executions = normalizeRecords(body.executions);

        if (!runId || executions.length === 0) {
            return NextResponse.json(
                { error: '缺少必填字段：runId, executions[]' },
                { status: 400 }
            );
        }

        const testRun = await prisma.testRun.findUnique({ where: { runId } });
        if (!testRun) {
            return NextResponse.json({ error: 'Test run not found' }, { status: 404 });
        }

        const contractIds = executions
            .map((item) => String(item.contractId || '').trim())
            .filter(Boolean);

        const contracts = await prisma.qualityContract.findMany({
            where: { id: { in: contractIds } },
            select: { id: true },
        });
        const validIds = new Set(contracts.map((item) => item.id));

        const payload = executions
            .map((item) => {
                const contractId = String(item.contractId || '').trim();
                if (!validIds.has(contractId)) return null;
                return {
                    runId,
                    contractId,
                    verificationMethod: String(item.verificationMethod || 'code_review').trim(),
                    conclusion: String(item.conclusion || 'uncertain').trim(),
                    reviewStatus: String(item.reviewStatus || 'pending').trim(),
                    reviewNote: item.reviewNote ? String(item.reviewNote) : null,
                    reviewedAt: item.reviewedAt ? new Date(String(item.reviewedAt)) : null,
                    confidence:
                        item.confidence === null || item.confidence === undefined
                            ? null
                            : Number(item.confidence),
                    evidence: item.evidence ? String(item.evidence) : null,
                    details: item.details ? JSON.stringify(item.details) : null,
                    durationMs:
                        item.durationMs === null || item.durationMs === undefined
                            ? null
                            : Number(item.durationMs),
                };
            })
            .filter((item): item is NonNullable<typeof item> => Boolean(item));

        if (payload.length === 0) {
            return NextResponse.json({ error: '没有可写入的有效契约执行记录' }, { status: 400 });
        }

        await prisma.qualityContractExecution.createMany({
            data: payload,
        });

        return NextResponse.json({ success: true, count: payload.length });
    } catch (e) {
        console.error('quality-contract-executions POST error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
