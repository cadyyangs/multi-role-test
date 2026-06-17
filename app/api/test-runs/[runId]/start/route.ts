import { NextRequest, NextResponse } from 'next/server';
import { PrismaClient } from '@/generated/prisma';
import { executePlaywrightTests, updateTestRunSummary, TestExecutionConfig } from '@/lib/playwright-runner';
import { executeHermesBrowserTests, updateHermesTestRunSummary, HermesBrowserConfig, resolveHermesBrowserIntent } from '@/lib/hermes-browser-runner';
import { normalizeRunIdFromRouteParam } from '@/lib/test-run-id';
import { inferPlatformFromTaskName } from '@/lib/platform-extract';
import { taskDescriptionForInference } from '@/lib/task-description';
import { parseCaseSourceFromSummary } from '@/lib/test-run-classify';
import { isMultiRoleTestType } from '@/lib/test-run-options';
import { executeQualityContractsForRun } from '@/lib/quality-contract-executor';
import { planContractDrivenTestRun } from '@/lib/contract-test-planner';

const prisma = new PrismaClient();

function optionalString(input: unknown): string | null {
  if (input === undefined || input === null) return null;
  const value = String(input).trim();
  return value ? value : null;
}

async function resolveRequirementId(input: unknown): Promise<string | null> {
  const value = optionalString(input);
  if (!value) return null;
  const item = await prisma.requirement.findFirst({
    where: {
      OR: [
        { id: value },
        { key: value },
      ],
    },
    select: { id: true },
  });
  return item?.id ?? null;
}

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
      hermesScope,
      hermesTestMode,
      requirementId,
      requirementKey,
    } = body as {
      platform?: string | null;
      taskName?: string | null;
      taskDescription?: string | null;
      environment?: string;
      testType?: string;
      selectedCaseIds?: string[];
      /** 本地页面临时传入的 JWT，不落库 */
      authToken?: string | null;
      /** multi_role_test / hermes-browser 时可选，写入 summary 与执行器配置 */
      multiRoleTargetUrl?: string | null;
      /** hermes-browser 的干净结构化测试范围 */
      hermesScope?: string | null;
      /** hermes-browser 子模式：smoke / focused / exploratory */
      hermesTestMode?: string | null;
      requirementId?: string | null;
      requirementKey?: string | null;
    };

    const existing = await prisma.testRun.findUnique({
      where: { runId },
      select: { platform: true, taskName: true, taskDescription: true, testType: true, requirementId: true },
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
    const resolvedRequirementId =
      await resolveRequirementId(requirementId || requirementKey) ||
      existing?.requirementId ||
      null;

    const contractPlan = await planContractDrivenTestRun({
      requirementId: resolvedRequirementId,
      platform: resolvedPlatform,
      taskName: mergedTaskName,
      taskDescription: mergedTaskDescription,
      testType: mergedTestType,
      explicitCaseIds: Array.isArray(selectedCaseIds) ? selectedCaseIds : undefined,
    });
    const effectiveSelectedCaseIds = contractPlan.selectedCaseIds;
    const caseSource = contractPlan.caseSource;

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
    const isHermesBrowser = mergedTestType === 'hermes-browser';
    const shouldPersistTargetUrl = (isMultiRoleTestType(mergedTestType) || isHermesBrowser) && multiRoleUrlTrim;

    // 更新测试状态为 running，并写入 caseSource 供趋势「库内任务」聚合（与仅内置 ID 的勾选区分）
    await prisma.testRun.update({
      where: { runId },
      data: {
        status: 'running',
        startTime: new Date(),
        taskName: mergedTaskName,
        taskDescription: mergedTaskDescription,
        requirementId: resolvedRequirementId,
        testMode: mergedTestType === 'hermes-browser' ? 'hermes-browser' : 'playwright',
        ...(resolvedPlatform ? { platform: resolvedPlatform } : {}),
        summary: JSON.stringify({
          ...prevSummary,
          requirementId: resolvedRequirementId,
          caseSource,
          contractPlanner: contractPlan.summary,
          ...(mergedTestType === 'all' && caseSource === 'builtin'
            ? { builtinFullSuite: true }
            : {}),
          ...(shouldPersistTargetUrl
            ? { multiRoleTargetUrl: multiRoleUrlTrim }
            : {}),
        }),
      },
    });

    // 异步执行 Playwright 测试
    // 不等待完成，立即返回
    setTimeout(() => {
      runTestsAsync(
        runId,
        resolvedPlatform,
        mergedTaskName,
        mergedTaskDescription,
        environment,
        mergedTestType,
        effectiveSelectedCaseIds,
        caseSource,
        typeof authToken === 'string' ? authToken : undefined,
        shouldPersistTargetUrl ? multiRoleUrlTrim : undefined,
        typeof hermesScope === 'string' ? hermesScope : undefined,
        typeof hermesTestMode === 'string' ? hermesTestMode : undefined,
      ).catch(console.error);
    }, 0);

    return NextResponse.json({ 
      success: true, 
      message: '测试已开始执行',
      runId,
      contractPlanner: contractPlan.summary,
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
  hermesScope?: string,
  hermesTestMode?: string,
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
    // 根据 testMode 选择不同的测试执行器
    if (testType === 'hermes-browser') {
      const hermesIntent = resolveHermesBrowserIntent({
        taskName,
        taskDescription,
        explicitScope: hermesScope,
        testMode: hermesTestMode,
      });
      const hermesConfig: HermesBrowserConfig = {
        runId,
        targetUrl: multiRoleTargetUrl || process.env.PLAYWRIGHT_JD_BASE_URL || 'http://10.1.66.192:5173/batch-update-category',
        cookie: authTokenOverride,
        scope: hermesIntent.scope,
        testType: hermesIntent.mode,
        maxIterations: hermesIntent.maxIterations,
      };
      const results = await executeHermesBrowserTests(hermesConfig);
      await updateHermesTestRunSummary(runId, results, { caseSource });
    } else {
      const results = await executePlaywrightTests(config);
      await updateTestRunSummary(runId, results, { caseSource });
    }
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
