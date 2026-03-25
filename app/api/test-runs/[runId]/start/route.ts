import { NextRequest, NextResponse } from 'next/server';
import { PrismaClient } from '@/generated/prisma';
import { executePlaywrightTests, updateTestRunSummary, TestExecutionConfig } from '@/lib/playwright-runner';

const prisma = new PrismaClient();

// POST /api/test-runs/:runId/start - 开始执行测试
export async function POST(
  request: NextRequest,
  { params }: { params: { runId: string } }
) {
  try {
    const { runId } = params;
    const body = await request.json();
    const { platform, taskName, environment, testType } = body;

    // 更新测试状态为 running
    await prisma.testRun.update({
      where: { runId },
      data: {
        status: 'running',
        startTime: new Date(),
        taskName: taskName || null,
      },
    });

    // 异步执行 Playwright 测试
    // 不等待完成，立即返回
    runTestsAsync(runId, platform, taskName, environment, testType).catch(console.error);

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
  environment: string = 'dev',
  testType: string = 'ui'
) {
  console.log(`\n🚀 Starting async test execution for ${runId}`);
  
  const config: TestExecutionConfig = {
    runId,
    platform,
    taskName,
    environment,
    testType,
  };

  try {
    // 执行 Playwright 测试
    const results = await executePlaywrightTests(config);
    
    // 更新测试汇总
    await updateTestRunSummary(runId, results);
    
    console.log(`✅ Test execution completed for ${runId}`);
  } catch (error) {
    console.error(`❌ Test execution failed for ${runId}:`, error);
    
    // 更新状态为失败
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
  }
}
