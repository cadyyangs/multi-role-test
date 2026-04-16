import { NextRequest, NextResponse } from 'next/server';
import { PrismaClient } from '@/generated/prisma';
import {
    tryFinalizeStuckRun,
    STALE_FAST_ZERO_MS,
    STUCK_RUNNING_MS,
} from '@/lib/test-run-stale';
import { inferPlatformFromTaskName } from '@/lib/platform-extract';
import { taskDescriptionForInference } from '@/lib/task-description';
import { isLegacyMultiRolePromptOnlyStub } from '@/lib/legacy-multi-role-stub';
import { isMultiRoleTestType, MULTI_ROLE_TEST_TYPE_VALUE } from '@/lib/test-run-options';

const prisma = new PrismaClient();

// GET /api/test-runs - 获取测试执行历史
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const limit = parseInt(searchParams.get('limit') || '50');
    const environment = searchParams.get('environment');
    const status = searchParams.get('status');
    const platform = searchParams.get('platform');
    
    const testType = searchParams.get('testType');

    const where: any = {};
    if (environment) {
      where.environment = environment;
    }
    if (status) {
      where.status = status;
    }
    if (platform) {
      where.platform = platform;
    }
    if (testType) {
      where.testType = testType;
    }
    
    const stuckCandidates = await prisma.testRun.findMany({
      where: {
        status: 'running',
        endTime: null,
        OR: [
          { startTime: { lt: new Date(Date.now() - STUCK_RUNNING_MS) } },
          {
            AND: [
              { startTime: { lt: new Date(Date.now() - STALE_FAST_ZERO_MS) } },
              { totalCases: 0 },
              { passedCases: 0 },
              { failedCases: 0 },
            ],
          },
        ],
      },
      select: { runId: true },
    });
    if (stuckCandidates.length > 0) {
      await Promise.all(
        stuckCandidates.map((r) => tryFinalizeStuckRun(prisma, r.runId)),
      );
    }

    const runsFresh = await prisma.testRun.findMany({
      where,
      orderBy: { startTime: 'desc' },
      take: limit,
      include: {
        contractExecutions: {
          select: {
            id: true,
            conclusion: true,
            reviewStatus: true,
            reviewNote: true,
            defectDraftTitle: true,
            defectPriority: true,
            defectDraftCreatedAt: true,
            externalDefectKey: true,
            defectStatus: true,
            defectStatusNote: true,
            defectStatusUpdatedAt: true,
            pingcodePreparedAt: true,
            pingcodeDraftPayload: true,
            verificationMethod: true,
            contract: {
              select: {
                code: true,
                title: true,
              },
            },
          },
        },
        _count: {
          select: { results: true, contractExecutions: true },
        },
      },
    });

    return NextResponse.json({
      runs: runsFresh.map((run) => {
        const passRate = run.passRate || 0;
        const isMultiRoleStub = isLegacyMultiRolePromptOnlyStub(run.summary);
        const rowStatus =
          run.status === 'success' && run.totalCases === 0 && !isMultiRoleStub
            ? 'failure'
            : run.status;
        return {
          ...run,
          passRate,
          status: rowStatus,
        };
      }),
    });
  } catch (error) {
    console.error('Failed to fetch test runs:', error);
    return NextResponse.json(
      { error: 'Failed to fetch test runs' },
      { status: 500 }
    );
  }
}

// POST /api/test-runs - 创建新的测试执行记录
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      runId,
      platform,
      taskName,
      taskDescription,
      environment,
      testType,
      triggerType,
    } = body;

    const explicitPlatform = typeof platform === 'string' && platform.trim() ? platform.trim() : null;
    const resolvedPlatform =
      explicitPlatform ||
      (taskName ? inferPlatformFromTaskName(String(taskName)) : null) ||
      (taskDescription
        ? inferPlatformFromTaskName(taskDescriptionForInference(String(taskDescription)))
        : null);
    
    if (!runId) {
      return NextResponse.json(
        { error: 'runId is required' },
        { status: 400 }
      );
    }

    const taskDescStr =
      typeof taskDescription === 'string' && taskDescription.trim()
        ? taskDescription.trim()
        : null;

    const resolvedTestType =
      typeof testType === 'string' && testType.trim() ? testType.trim() : 'ui';

    const legacyMultiRolePipeline =
      (body as { executionPipeline?: string }).executionPipeline === 'multi_role_test';
    const isMultiRole =
      isMultiRoleTestType(resolvedTestType) || legacyMultiRolePipeline;
    /** 兼容仅传 executionPipeline 的旧客户端，落库统一为 multi_role_test */
    const testTypeStored = isMultiRole
      ? isMultiRoleTestType(resolvedTestType)
        ? resolvedTestType
        : MULTI_ROLE_TEST_TYPE_VALUE
      : resolvedTestType;

    const testRun = await prisma.testRun.create({
      data: {
        runId,
        platform: resolvedPlatform,
        taskName: taskName || null,
        taskDescription: taskDescStr,
        environment: environment || 'test',
        testType: testTypeStored,
        triggerType: triggerType || 'manual',
        status: 'running',
        startTime: new Date(),
      },
    });

    return NextResponse.json({ testRun });
  } catch (error) {
    console.error('Failed to create test run:', error);
    return NextResponse.json(
      { error: 'Failed to create test run' },
      { status: 500 }
    );
  }
}
