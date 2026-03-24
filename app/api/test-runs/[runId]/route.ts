import { NextRequest, NextResponse } from 'next/server';
import { PrismaClient } from '@/generated/prisma';

const prisma = new PrismaClient();

// GET /api/test-runs/[runId] - 获取单次执行详情
export async function GET(
  request: NextRequest,
  { params }: { params: { runId: string } }
) {
  try {
    const testRun = await prisma.testRun.findUnique({
      where: { runId: params.runId },
      include: {
        results: {
          orderBy: { createdAt: 'asc' },
          include: {
            testCase: true
          }
        },
      },
    });
    
    if (!testRun) {
      return NextResponse.json(
        { error: 'Test run not found' },
        { status: 404 }
      );
    }
    
    return NextResponse.json({ testRun });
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
    
    // 可选更新平台和任务名称
    if (platform !== undefined) {
      updateData.platform = platform;
    }
    if (taskName !== undefined) {
      updateData.taskName = taskName;
    }
    
    const testRun = await prisma.testRun.update({
      where: { runId: params.runId },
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
    await prisma.testRun.delete({
      where: { runId: params.runId },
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
