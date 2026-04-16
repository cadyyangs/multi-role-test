import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

type StatusKey = 'open' | 'in_progress' | 'fixed' | 'closed' | 'rejected' | 'unknown';

function normalizeStatus(status: string | null): StatusKey {
    if (status === 'open') return 'open';
    if (status === 'in_progress') return 'in_progress';
    if (status === 'fixed') return 'fixed';
    if (status === 'closed') return 'closed';
    if (status === 'rejected') return 'rejected';
    return 'unknown';
}

function dayKey(date: Date) {
    return date.toISOString().slice(0, 10);
}

export async function GET(request: NextRequest) {
    try {
        const { searchParams } = new URL(request.url);
        const daysRaw = Number(searchParams.get('days') || '30');
        const days = Number.isFinite(daysRaw) ? Math.max(7, Math.min(180, daysRaw)) : 30;
        const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

        const executions = await prisma.qualityContractExecution.findMany({
            where: {
                OR: [
                    { reviewStatus: 'bug_confirmed' },
                    { externalDefectKey: { not: null } },
                    { defectDraftTitle: { not: null } },
                ],
                createdAt: { gte: since },
            },
            orderBy: { createdAt: 'desc' },
            include: {
                contract: {
                    select: {
                        code: true,
                        title: true,
                        module: true,
                        level: true,
                    },
                },
                testRun: {
                    select: {
                        runId: true,
                        environment: true,
                        platform: true,
                        taskName: true,
                        startTime: true,
                    },
                },
            },
        });

        const total = executions.length;
        const linked = executions.filter((item) => !!item.externalDefectKey).length;
        const prepared = executions.filter((item) => !!item.pingcodePreparedAt).length;
        const resolved = executions.filter((item) =>
            ['fixed', 'closed'].includes(item.defectStatus || '')
        );
        const active = executions.filter(
            (item) =>
                item.reviewStatus === 'bug_confirmed' &&
                !['fixed', 'closed', 'rejected'].includes(item.defectStatus || '')
        );

        const closureDurations = resolved
            .map((item) => {
                if (!item.defectStatusUpdatedAt) return null;
                return item.defectStatusUpdatedAt.getTime() - item.createdAt.getTime();
            })
            .filter((item): item is number => typeof item === 'number' && item >= 0);

        const avgClosureHours =
            closureDurations.length > 0
                ? closureDurations.reduce((sum, item) => sum + item, 0) / closureDurations.length / 36e5
                : 0;

        const statusCount: Record<StatusKey, number> = {
            open: 0,
            in_progress: 0,
            fixed: 0,
            closed: 0,
            rejected: 0,
            unknown: 0,
        };

        for (const item of executions) {
            statusCount[normalizeStatus(item.defectStatus)] += 1;
        }

        const moduleCount = new Map<string, number>();
        for (const item of executions) {
            const key = item.contract?.module || '未分类';
            moduleCount.set(key, (moduleCount.get(key) || 0) + 1);
        }

        const trendMap = new Map<
            string,
            { date: string; created: number; resolved: number; linked: number; active: number }
        >();

        for (let i = 0; i < days; i += 1) {
            const d = new Date();
            d.setDate(d.getDate() - (days - 1 - i));
            const key = dayKey(d);
            trendMap.set(key, { date: key, created: 0, resolved: 0, linked: 0, active: 0 });
        }

        for (const item of executions) {
            const createdKey = dayKey(item.createdAt);
            const createdBucket = trendMap.get(createdKey);
            if (createdBucket) {
                createdBucket.created += 1;
                if (item.externalDefectKey) createdBucket.linked += 1;
                if (
                    item.reviewStatus === 'bug_confirmed' &&
                    !['fixed', 'closed', 'rejected'].includes(item.defectStatus || '')
                ) {
                    createdBucket.active += 1;
                }
            }

            if (item.defectStatusUpdatedAt && ['fixed', 'closed'].includes(item.defectStatus || '')) {
                const resolvedKey = dayKey(item.defectStatusUpdatedAt);
                const resolvedBucket = trendMap.get(resolvedKey);
                if (resolvedBucket) {
                    resolvedBucket.resolved += 1;
                }
            }
        }

        const recentDefects = executions.slice(0, 20).map((item) => ({
            id: item.id,
            contractCode: item.contract?.code || '-',
            contractTitle: item.contract?.title || '-',
            module: item.contract?.module || '-',
            level: item.contract?.level || '-',
            runId: item.testRun?.runId || item.runId,
            taskName: item.testRun?.taskName || '-',
            environment: item.testRun?.environment || '-',
            platform: item.testRun?.platform || '-',
            createdAt: item.createdAt.toISOString(),
            reviewStatus: item.reviewStatus,
            pingcodePreparedAt: item.pingcodePreparedAt?.toISOString() || null,
            externalDefectKey: item.externalDefectKey,
            defectStatus: item.defectStatus,
            defectStatusUpdatedAt: item.defectStatusUpdatedAt?.toISOString() || null,
            closureHours:
                item.defectStatusUpdatedAt &&
                ['fixed', 'closed'].includes(item.defectStatus || '')
                    ? Number(
                          (
                              (item.defectStatusUpdatedAt.getTime() - item.createdAt.getTime()) /
                              36e5
                          ).toFixed(1)
                      )
                    : null,
        }));

        const staleSyncThreshold = Date.now() - 3 * 24 * 60 * 60 * 1000;
        const missingPayload = executions.filter(
            (item) => item.reviewStatus === 'bug_confirmed' && !item.pingcodePreparedAt
        );
        const preparedNotLinked = executions.filter(
            (item) => item.reviewStatus === 'bug_confirmed' && item.pingcodePreparedAt && !item.externalDefectKey
        );
        const linkedNotSynced = executions.filter(
            (item) => item.reviewStatus === 'bug_confirmed' && item.externalDefectKey && !item.defectStatusUpdatedAt
        );
        const staleSynced = executions.filter(
            (item) =>
                item.reviewStatus === 'bug_confirmed' &&
                item.externalDefectKey &&
                item.defectStatusUpdatedAt &&
                item.defectStatusUpdatedAt.getTime() < staleSyncThreshold &&
                !['fixed', 'closed', 'rejected'].includes(item.defectStatus || '')
        );

        return NextResponse.json({
            summary: {
                totalDefects: total,
                linkedDefects: linked,
                preparedDefects: prepared,
                activeDefects: active.length,
                resolvedDefects: resolved.length,
                avgClosureHours: Number(avgClosureHours.toFixed(1)),
                linkedRate: total > 0 ? Number(((linked / total) * 100).toFixed(1)) : 0,
            },
            health: {
                missingPayloadCount: missingPayload.length,
                preparedNotLinkedCount: preparedNotLinked.length,
                linkedNotSyncedCount: linkedNotSynced.length,
                staleSyncCount: staleSynced.length,
                examples: {
                    missingPayload: missingPayload.slice(0, 5).map((item) => ({
                        id: item.id,
                        contractCode: item.contract?.code || '-',
                        externalDefectKey: item.externalDefectKey,
                    })),
                    preparedNotLinked: preparedNotLinked.slice(0, 5).map((item) => ({
                        id: item.id,
                        contractCode: item.contract?.code || '-',
                    })),
                    linkedNotSynced: linkedNotSynced.slice(0, 5).map((item) => ({
                        id: item.id,
                        contractCode: item.contract?.code || '-',
                        externalDefectKey: item.externalDefectKey,
                    })),
                    staleSync: staleSynced.slice(0, 5).map((item) => ({
                        id: item.id,
                        contractCode: item.contract?.code || '-',
                        externalDefectKey: item.externalDefectKey,
                        defectStatusUpdatedAt: item.defectStatusUpdatedAt?.toISOString() || null,
                    })),
                },
            },
            statusDistribution: [
                { status: 'open', label: '已打开', count: statusCount.open },
                { status: 'in_progress', label: '处理中', count: statusCount.in_progress },
                { status: 'fixed', label: '已修复', count: statusCount.fixed },
                { status: 'closed', label: '已关闭', count: statusCount.closed },
                { status: 'rejected', label: '已拒绝', count: statusCount.rejected },
                { status: 'unknown', label: '未回流', count: statusCount.unknown },
            ],
            moduleDistribution: Array.from(moduleCount.entries())
                .map(([module, count]) => ({ module, count }))
                .sort((a, b) => b.count - a.count)
                .slice(0, 8),
            dailyTrend: Array.from(trendMap.values()),
            recentDefects,
        });
    } catch (error) {
        console.error('defect-analysis GET error', error);
        return NextResponse.json({ error: 'Failed to fetch defect analysis' }, { status: 500 });
    }
}
