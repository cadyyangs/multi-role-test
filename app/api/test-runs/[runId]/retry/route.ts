/**
 * 失败任务重试接口
 * 基于原始运行记录的配置（平台、环境、测试类型、用例列表）创建新的运行并立即执行
 */

import { NextRequest, NextResponse } from 'next/server';
import { PrismaClient } from '@/generated/prisma';
import { executePlaywrightTests, updateTestRunSummary, TestExecutionConfig } from '@/lib/playwright-runner';
import { formatNewTestRunId, normalizeRunIdFromRouteParam } from '@/lib/test-run-id';
import { inferPlatformFromTaskName } from '@/lib/platform-extract';
import { taskDescriptionForInference } from '@/lib/task-description';
import { parseCaseSourceFromSummary, classifyRunByResults } from '@/lib/test-run-classify';
import { extractMultiRoleTargetUrlFromSummary } from '@/lib/multi-role-orchestrator';
import { MULTI_ROLE_TEST_TYPE_VALUE } from '@/lib/test-run-options';
import { executeQualityContractsForRun } from '@/lib/quality-contract-executor';

const prisma = new PrismaClient();

export async function POST(
    request: NextRequest,
    { params }: { params: { runId: string } }
) {
    try {
        let authToken: string | undefined;
        try {
            const body = await request.json().catch(() => ({}));
            if (body && typeof (body as { authToken?: unknown }).authToken === 'string') {
                authToken = (body as { authToken: string }).authToken;
            }
        } catch {
            authToken = undefined;
        }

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

        const caseIds = Array.from(new Set(originalRun.results.map((r) => r.caseId)));

        const inferred = classifyRunByResults(caseIds);
        const caseSource: 'library' | 'builtin' =
            parseCaseSourceFromSummary(originalRun.summary) ??
            (inferred === 'library' ? 'library' : 'builtin');

        const newRunId = formatNewTestRunId();

        const resolvedPlatform =
            originalRun.platform?.trim() ||
            inferPlatformFromTaskName(originalRun.taskName || '') ||
            inferPlatformFromTaskName(
                taskDescriptionForInference(originalRun.taskDescription || ''),
            ) ||
            null;

        const prevMultiUrl =
            originalRun.testType === MULTI_ROLE_TEST_TYPE_VALUE
                ? extractMultiRoleTargetUrlFromSummary(originalRun.summary)
                : null;

        await prisma.testRun.create({
            data: {
                runId: newRunId,
                requirementId: originalRun.requirementId,
                platform: resolvedPlatform,
                taskName: originalRun.taskName,
                taskDescription: originalRun.taskDescription,
                environment: originalRun.environment,
                testType: originalRun.testType,
                triggerType: 'manual',
                status: 'running',
                startTime: new Date(),
                summary: JSON.stringify({
                    caseSource,
                    requirementId: originalRun.requirementId,
                    ...(originalRun.testType === 'all' && caseSource === 'builtin'
                        ? { builtinFullSuite: true }
                        : {}),
                    ...(prevMultiUrl ? { multiRoleTargetUrl: prevMultiUrl } : {}),
                }),
            },
        });

        setTimeout(() => {
            runTestsAsync(
                newRunId,
                resolvedPlatform,
                originalRun.taskName,
                originalRun.taskDescription ?? null,
                originalRun.environment,
                originalRun.testType,
                caseIds.length > 0 ? caseIds : undefined,
                caseSource,
                authToken,
                prevMultiUrl ?? undefined,
            ).catch(console.error);
        }, 0);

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
    taskDescription: string | null,
    environment: string = 'dev',
    testType: string = 'ui',
    selectedCaseIds?: string[],
    caseSource: 'library' | 'builtin' = 'builtin',
    authTokenOverride?: string,
    multiRoleTargetUrl?: string,
) {
    console.log(`\n🔄 Starting retry test execution for ${runId}`);

    const config: TestExecutionConfig = {
        runId,
        platform,
        taskName,
        taskDescription,
        environment: environment ?? 'dev',
        testType: testType ?? 'ui',
        selectedCaseIds,
        caseSource,
        ...(authTokenOverride?.trim() ? { authTokenOverride: authTokenOverride.trim() } : {}),
        ...(multiRoleTargetUrl?.trim() ? { multiRoleTargetUrl: multiRoleTargetUrl.trim() } : {}),
    };

    try {
        const results = await executePlaywrightTests(config);
        await updateTestRunSummary(runId, results, { caseSource });
        await executeQualityContractsForRun(runId);
        console.log(`✅ Retry test execution completed for ${runId}`);
    } catch (error) {
        console.error(`❌ Retry test execution failed for ${runId}:`, error);
        try {
            const existing = await prisma.testRun.findUnique({
                where: { runId },
                select: { summary: true },
            });
            let prev: Record<string, unknown> = {};
            try {
                if (existing?.summary) {
                    prev = JSON.parse(existing.summary) as Record<string, unknown>;
                }
            } catch {
                prev = {};
            }
            const cs = parseCaseSourceFromSummary(existing?.summary ?? null) ?? caseSource;
            await prisma.testRun.update({
                where: { runId },
                data: {
                    status: 'failure',
                    endTime: new Date(),
                    summary: JSON.stringify({
                        ...prev,
                        error: error instanceof Error ? error.message : 'Unknown error',
                        caseSource: cs,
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
            const preservedCs = parseCaseSourceFromSummary(run.summary ?? null);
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
                            ...(preservedCs ? { caseSource: preservedCs } : {}),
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
                            ...(preservedCs ? { caseSource: preservedCs } : {}),
                        }),
                    },
                });
            }
        } catch (e) {
            console.error(`[test-run] finally finalize failed for ${runId}:`, e);
        }
    }
}
