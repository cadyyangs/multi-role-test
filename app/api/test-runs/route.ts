import { NextRequest, NextResponse } from 'next/server';
import { PrismaClient } from '@/generated/prisma';

const prisma = new PrismaClient();

// GET /api/test-runs - 获取测试执行历史
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const limit = parseInt(searchParams.get('limit') || '50');
    const environment = searchParams.get('environment');
    const status = searchParams.get('status');
    const platform = searchParams.get('platform');
    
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
    
    const runs = await prisma.testRun.findMany({
      where,
      orderBy: { startTime: 'desc' },
      take: limit,
      include: {
        _count: {
          select: { results: true }
        }
      }
    });
    
    return NextResponse.json({ 
      runs: runs.map(run => ({
        ...run,
        passRate: run.passRate || 0,
      }))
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
    const { runId, platform, taskName, environment, testType, triggerType } = body;
    
    if (!runId) {
      return NextResponse.json(
        { error: 'runId is required' },
        { status: 400 }
      );
    }
    
    const testRun = await prisma.testRun.create({
      data: {
        runId,
        platform: platform || null,
        taskName: taskName || null,
        environment: environment || 'test',
        testType: testType || 'ui',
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
