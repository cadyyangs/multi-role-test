import { NextRequest, NextResponse } from 'next/server';
import { PrismaClient } from '@/generated/prisma';
import { executePlaywrightTests, updateTestRunSummary, TestExecutionConfig } from '@/lib/playwright-runner';
import { normalizeRunIdFromRouteParam } from '@/lib/test-run-id';
import { inferPlatformFromTaskName } from '@/lib/platform-extract';
import { taskDescriptionForInference } from '@/lib/task-description';
import { parseCaseSourceFromSummary } from '@/lib/test-run-classify';
import { isMultiRoleTestType } from '@/lib/test-run-options';
import { executeQualityContractsForRun } from '@/lib/quality-contract-executor';

const prisma = new PrismaClient();

// POST /api/test-runs/:runId/start - 开始执行测试
export async function POST(
  request: NextRequest,
  { params }: { params: { runId: string } }
) {
  try {
    const runId =
      normalizeRunIdFromRouteParam(params.runId) || params.runId;
    const body = await request.json();
    const {
      platform,
      taskName,
      taskDescription,
      environment,
      testType,
      selectedCaseIds,
      authToken,
      multiRoleTargetUrl,
    } = body as {
      platform?: string | null;
      taskName?: string | null;
      taskDescription?: string | null;
      environment?: string;
      testType?: string;
      selectedCaseIds?: string[];
      /** 本地页面临时传入的 JWT，不落库 */
      authToken?: string | null;
      /** multi_role_test 时可选，写入 summary 与编排需求文件 */
      multiRoleTargetUrl?: string | null;
    };

    const existing = await prisma.testRun.findUnique({
      where: { runId },
      select: { platform: true, taskName: true, taskDescription: true, testType: true },
    });
    const mergedTestType =
      typeof testType === 'string' && testType.trim()
        ? testType.trim()
        : existing?.testType ?? 'ui';

    const mergedTaskName = taskName ?? existing?.taskName ?? null;
    const mergedTaskDescription =
      typeof taskDescription === 'string'
        ? taskDescription.trim() || null
        : existing?.taskDescription ?? null;
    const explicitPlatform = typeof platform === 'string' && platform.trim() ? platform.trim() : null;
    const resolvedPlatform =
      explicitPlatform ||
      (mergedTaskName ? inferPlatformFromTaskName(mergedTaskName) : null) ||
      (mergedTaskDescription
        ? inferPlatformFromTaskName(taskDescriptionForInference(mergedTaskDescription))
        : null) ||
      (existing?.platform?.trim() || null) ||
      null;

    const caseSource: 'library' | 'builtin' =
      Array.isArray(selectedCaseIds) && selectedCaseIds.length > 0 ? 'library' : 'builtin';

    const existingSummaryRow = await prisma.testRun.findUnique({
      where: { runId },
      select: { summary: true },
    });
    let prevSummary: Record<string, unknown> = {};
    try {
      if (existingSummaryRow?.summary) {
        prevSummary = JSON.parse(existingSummaryRow.summary) as Record<string, unknown>;
      }
    } catch {
      prevSummary = {};
    }
    const multiRoleUrlTrim =
      typeof multiRoleTargetUrl === 'string' ? multiRoleTargetUrl.trim() : '';

    // 更新测试状态为 running，并写入 caseSource 供趋势「库内任务」聚合（与仅内置 ID 的勾选区分）
    await prisma.testRun.update({
      where: { runId },
      data: {
        status: 'running',
        startTime: new Date(),
        taskName: mergedTaskName,
        taskDescription: mergedTaskDescription,
        ...(resolvedPlatform ? { platform: resolvedPlatform } : {}),
        summary: JSON.stringify({
          ...prevSummary,
          caseSource,
          ...(mergedTestType === 'all' && caseSource === 'builtin'
            ? { builtinFullSuite: true }
            : {}),
          ...(isMultiRoleTestType(mergedTestType) && multiRoleUrlTrim
            ? { multiRoleTargetUrl: multiRoleUrlTrim }
            : {}),
        }),
      },
    });

    // 异步执行 Playwright 测试
    // 不等待完成，立即返回
    runTestsAsync(
      runId,
      resolvedPlatform,
      mergedTaskName,
      mergedTaskDescription,
      environment,
      mergedTestType,
      Array.isArray(selectedCaseIds) ? selectedCaseIds : undefined,
      caseSource,
      typeof authToken === 'string' ? authToken : undefined,
      isMultiRoleTestType(mergedTestType) && multiRoleUrlTrim ? multiRoleUrlTrim : undefined,
    ).catch(console.error);

    return NextResponse.json({ 
      success: true, 
      message: '测试已开始执行',
      runId 
    });
  } catch (error) {
    console.error('Failed to start test run:', error);
    return NextResponse.json(
      { error: 'Failed to start test run' },
      { status: 500 }
    );
  }
}

// 异步执行测试（不阻塞响应）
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
  console.log(`\n🚀 Starting async test execution for ${runId}`);
  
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
    console.log(`✅ Test execution completed for ${runId}`);
  } catch (error) {
    console.error(`❌ Test execution failed for ${runId}:`, error);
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
      console.error(`Failed to mark run ${runId} as failure:`, e);
    }
  } finally {
    // 汇总未写回或异常路径遗漏时，避免长期处于「执行中」；若有结果行但汇总失败则从 DB 重算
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
        console.warn(`[test-run] Finalized running→failure (0 results) for ${runId}`);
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
        console.warn(`[test-run] Finalized running from DB counts for ${runId}`);
      }
    } catch (e) {
      console.error(`[test-run] finally finalize failed for ${runId}:`, e);
    }
  }
}
