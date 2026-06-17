/**
 * 测试任务「陈旧执行中」判定与自动收尾
 */

import type { PrismaClient } from '@/generated/prisma';

/** 全 0 且无结果行时，较快标记失败（秒级） */
export const STALE_FAST_ZERO_MS = 90 * 1000;

/** 仍为 running 且无 endTime 时，超过该时间则强制收尾（Playwright 通常几分钟内完成） */
export const STUCK_RUNNING_MS = 5 * 60 * 1000;

/** Hermes 浏览器测试耗时较长，给予更长的超时时间 */
export const STUCK_RUNNING_HERMES_MS = 30 * 60 * 1000;

type RunLike = {
    status: string;
    endTime: Date | null;
    startTime: Date | string;
    totalCases: number;
    passedCases: number;
    failedCases: number;
};

export function isStaleRunningWithNoCases(
    run: RunLike,
    resultsCount: number,
): boolean {
    if (run.status !== 'running') {
        return false;
    }
    if (run.endTime) {
        return false;
    }
    if (run.totalCases !== 0 || run.passedCases !== 0 || run.failedCases !== 0) {
        return false;
    }
    if (resultsCount > 0) {
        return false;
    }
    const start = new Date(run.startTime).getTime();
    return Date.now() - start > STALE_FAST_ZERO_MS;
}

/** 落库为失败（陈旧「执行中」且无结果） */
export function staleFailureUpdateData() {
    return {
        status: 'failure' as const,
        endTime: new Date(),
        durationMs: 0,
        totalCases: 0,
        passedCases: 0,
        failedCases: 0,
        passRate: 0,
        summary: JSON.stringify({ reason: 'stale-running-no-results' }),
    };
}

/**
 * 尝试将挂起的 running 任务收尾；命中任一口径即更新并返回 true
 * - 90s+ 且汇总与结果均为 0：标失败
 * - 5min+（Playwright）或 30min+（Hermes）仍 running 且无 endTime：按 TestResult 重算；无结果则失败
 */
export async function tryFinalizeStuckRun(
    prisma: PrismaClient,
    runId: string,
): Promise<boolean> {
    const run = await prisma.testRun.findUnique({
        where: { runId },
        include: { _count: { select: { results: true } } },
    });
    if (!run || run.status !== 'running' || run.endTime) {
        return false;
    }
    const age = Date.now() - new Date(run.startTime).getTime();
    const rc = run._count.results;

    // Hermes 浏览器测试启动后较长时间没有结构化结果是正常现象，统一给予更长超时（30 分钟）
    const isHermes = run.testMode === 'hermes-browser';
    const stuckThreshold = isHermes ? STUCK_RUNNING_HERMES_MS : STUCK_RUNNING_MS;

    const fastZero =
        !isHermes &&
        age >= STALE_FAST_ZERO_MS &&
        run.totalCases === 0 &&
        run.passedCases === 0 &&
        run.failedCases === 0 &&
        rc === 0;

    const stuckLong = age >= stuckThreshold;

    if (!fastZero && !stuckLong) {
        return false;
    }

    if (rc === 0) {
        await prisma.testRun.update({
            where: { runId },
            data: {
                ...staleFailureUpdateData(),
                summary: JSON.stringify({
                    reason: stuckLong ? 'stuck-running-no-endtime' : 'stale-running-no-results',
                    ageMs: age,
                }),
            },
        });
        return true;
    }

    const passed = await prisma.testResult.count({
        where: { runId, status: 'passed' },
    });
    const failed = await prisma.testResult.count({
        where: { runId, status: 'failed' },
    });
    const total = rc;
    const passRate = total > 0 ? (passed / total) * 100 : 0;
    const durationAgg = await prisma.testResult.aggregate({
        where: { runId },
        _sum: { durationMs: true },
    });
    const durationMs = durationAgg._sum.durationMs ?? 0;

    await prisma.testRun.update({
        where: { runId },
        data: {
            status: failed > 0 ? 'failure' : 'success',
            endTime: new Date(),
            durationMs,
            totalCases: total,
            passedCases: passed,
            failedCases: failed,
            passRate,
            summary: JSON.stringify({
                reason: 'stuck-running-finalized-from-results',
                ageMs: age,
                total,
                passed,
                failed,
            }),
        },
    });
    return true;
}
