import { NextRequest, NextResponse } from 'next/server';
import { PrismaClient } from '@/generated/prisma';
import { tryFinalizeStuckRun } from '@/lib/test-run-stale';
import { normalizeRunIdFromRouteParam } from '@/lib/test-run-id';
import { isLegacyMultiRolePromptOnlyStub } from '@/lib/legacy-multi-role-stub';

const prisma = new PrismaClient();

function resolveRunId(params: { runId: string }): string {
    const raw = params.runId;
    const normalized = normalizeRunIdFromRouteParam(raw);
    return normalized || raw;
}

// GET /api/test-runs/[runId] - 获取单次执行详情
export async function GET(
  request: NextRequest,
  { params }: { params: { runId: string } }
) {
  try {
    const runId = resolveRunId(params);
    let testRun = await prisma.testRun.findUnique({
      where: { runId },
      include: {
        contractExecutions: {
          orderBy: { createdAt: 'desc' },
          include: {
            contract: true,
          },
        },
        results: {
          orderBy: { createdAt: 'asc' },
          include: {
            testCase: true
          }
        },
      },
    });

    if (!testRun && params.runId !== runId) {
      testRun = await prisma.testRun.findUnique({
        where: { runId: params.runId },
        include: {
          contractExecutions: {
            orderBy: { createdAt: 'desc' },
            include: {
              contract: true,
            },
          },
          results: {
            orderBy: { createdAt: 'asc' },
            include: {
              testCase: true,
            },
          },
        },
      });
    }

    if (!testRun) {
      return NextResponse.json(
        { error: 'Test run not found' },
        { status: 404 }
      );
    }

    const effectiveRunId = testRun.runId;

    const fixed = await tryFinalizeStuckRun(prisma, effectiveRunId);
    const current = fixed
      ? await prisma.testRun.findUnique({
            where: { runId: effectiveRunId },
            include: {
                contractExecutions: {
                    orderBy: { createdAt: 'desc' },
                    include: {
                        contract: true,
                    },
                },
                results: {
                    orderBy: { createdAt: 'asc' },
                    include: {
                        testCase: true,
                    },
                },
            },
        })
      : testRun;
    if (!current) {
      return NextResponse.json(
        { error: 'Test run not found' },
        { status: 404 }
      );
    }

    const isMultiRoleStub = isLegacyMultiRolePromptOnlyStub(current.summary);
    const status =
      current.status === 'success' && current.totalCases === 0 && !isMultiRoleStub
        ? 'failure'
        : current.status;

    return NextResponse.json({ testRun: { ...current, status } });
  } catch (error) {
    console.error('Failed to fetch test run:', error);
    return NextResponse.json(
      { error: 'Failed to fetch test run' },
      { status: 500 }
    );
  }
}

// PATCH /api/test-runs/[runId] - 更新执行结果
export async function PATCH(
  request: NextRequest,
  { params }: { params: { runId: string } }
) {
  try {
    const runId = resolveRunId(params);
    const body = await request.json();
    const { 
      status, 
      endTime, 
      durationMs, 
      totalCases, 
      passedCases, 
      failedCases, 
      passRate,
      summary,
      platform,
      taskName
    } = body;
    
    const updateData: any = {
      status,
      endTime: endTime ? new Date(endTime) : undefined,
      durationMs,
      totalCases,
      passedCases,
      failedCases,
      passRate,
      summary,
    };

    // 测试结果为 0 条时状态应为失败
    if (totalCases !== undefined && totalCases === 0) {
      updateData.status = 'failure';
    }

    // 可选更新平台和任务名称
    if (platform !== undefined) {
      updateData.platform = platform;
    }
    if (taskName !== undefined) {
      updateData.taskName = taskName;
    }

    const testRun = await prisma.testRun.update({
      where: { runId },
      data: updateData,
    });

    return NextResponse.json({ testRun });
  } catch (error) {
    console.error('Failed to update test run:', error);
    return NextResponse.json(
      { error: 'Failed to update test run' },
      { status: 500 }
    );
  }
}

// DELETE /api/test-runs/[runId] - 删除执行记录
export async function DELETE(
  request: NextRequest,
  { params }: { params: { runId: string } }
) {
  try {
    const runId = resolveRunId(params);
    await prisma.testRun.delete({
      where: { runId },
    });
    
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Failed to delete test run:', error);
    return NextResponse.json(
      { error: 'Failed to delete test run' },
      { status: 500 }
    );
  }
}
