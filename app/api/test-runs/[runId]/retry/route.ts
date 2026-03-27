/**
 * 失败任务重试接口
 * 基于原始运行记录的配置（平台、环境、测试类型、用例列表）创建新的运行并立即执行
 */

import { NextRequest, NextResponse } from 'next/server';
import { PrismaClient } from '@/generated/prisma';
import { executePlaywrightTests, updateTestRunSummary, TestExecutionConfig } from '@/lib/playwright-runner';
import { formatNewTestRunId, normalizeRunIdFromRouteParam } from '@/lib/test-run-id';
import { inferPlatformFromTaskName } from '@/lib/platform-extract';

const prisma = new PrismaClient();

export async function POST(
    request: NextRequest,
    { params }: { params: { runId: string } }
) {
    try {
        const runId = normalizeRunIdFromRouteParam(params.runId) || params.runId;

        const originalRun = await prisma.testRun.findUnique({
            where: { runId },
            include: {
                results: {
                    select: { caseId: true },
                },
            },
        });

        if (!originalRun) {
            return NextResponse.json(
                { error: '原始测试运行记录不存在' },
                { status: 404 }
            );
        }

        if (originalRun.status === 'running') {
            return NextResponse.json(
                { error: '该任务正在执行中，无法重试' },
                { status: 400 }
            );
        }

        const caseIds = [...new Set(originalRun.results.map(r => r.caseId))];

        const newRunId = formatNewTestRunId();

        const resolvedPlatform =
            originalRun.platform?.trim() ||
            inferPlatformFromTaskName(originalRun.taskName || '') ||
            null;

        await prisma.testRun.create({
            data: {
                runId: newRunId,
                platform: resolvedPlatform,
                taskName: originalRun.taskName,
                environment: originalRun.environment,
                testType: originalRun.testType,
                triggerType: 'manual',
                status: 'running',
                startTime: new Date(),
            },
        });

        runTestsAsync(
            newRunId,
            resolvedPlatform,
            originalRun.taskName,
            originalRun.environment,
            originalRun.testType,
            caseIds.length > 0 ? caseIds : undefined,
        ).catch(console.error);

        return NextResponse.json({
            success: true,
            message: '重试任务已创建并开始执行',
            newRunId,
            originalRunId: runId,
        });
    } catch (error) {
        console.error('Failed to retry test run:', error);
        return NextResponse.json(
            { error: '重试失败' },
            { status: 500 }
        );
    }
}

async function runTestsAsync(
    runId: string,
    platform: string | null,
    taskName: string | null,
    environment: string = 'dev',
    testType: string = 'ui',
    selectedCaseIds?: string[],
) {
    console.log(`\n🔄 Starting retry test execution for ${runId}`);

    const config: TestExecutionConfig = {
        runId,
        platform,
        taskName,
        environment: environment ?? 'dev',
        testType: testType ?? 'ui',
        selectedCaseIds,
    };

    try {
        const results = await executePlaywrightTests(config);
        await updateTestRunSummary(runId, results);
        console.log(`✅ Retry test execution completed for ${runId}`);
    } catch (error) {
        console.error(`❌ Retry test execution failed for ${runId}:`, error);
        try {
            await prisma.testRun.update({
                where: { runId },
                data: {
                    status: 'failure',
                    endTime: new Date(),
                    summary: JSON.stringify({
                        error: error instanceof Error ? error.message : 'Unknown error',
                    }),
                },
            });
        } catch (e) {
            console.error(`Failed to mark retry run ${runId} as failure:`, e);
        }
    } finally {
        try {
            const run = await prisma.testRun.findUnique({
                where: { runId },
                include: { _count: { select: { results: true } } },
            });
            if (!run || run.status !== 'running') {
                return;
            }
            const rc = run._count.results;
            if (rc === 0) {
                await prisma.testRun.update({
                    where: { runId },
                    data: {
                        status: 'failure',
                        endTime: new Date(),
                        durationMs: 0,
                        totalCases: 0,
                        passedCases: 0,
                        failedCases: 0,
                        passRate: 0,
                        summary: JSON.stringify({
                            reason: 'run-finalized-no-results',
                            note: '执行结束但无有效用例结果，已标记为失败',
                        }),
                    },
                });
            } else {
                const passed = await prisma.testResult.count({
                    where: { runId, status: 'passed' },
                });
                const failed = await prisma.testResult.count({
                    where: { runId, status: 'failed' },
                });
                const total = rc;
                const passRate = total > 0 ? (passed / total) * 100 : 0;
                await prisma.testRun.update({
                    where: { runId },
                    data: {
                        status: failed > 0 ? 'failure' : 'success',
                        endTime: new Date(),
                        totalCases: total,
                        passedCases: passed,
                        failedCases: failed,
                        passRate,
                        summary: JSON.stringify({
                            total,
                            passed,
                            failed,
                            reason: 'run-finalized-from-db-results',
                        }),
                    },
                });
            }
        } catch (e) {
            console.error(`[test-run] finally finalize failed for ${runId}:`, e);
        }
    }
}
