/**
 * 测试趋势统计 API：含「用例库勾选」任务与内置用例任务拆分（按 TestResult.caseId 推断）
 */
import { NextRequest, NextResponse } from 'next/server';
import { PrismaClient } from '@/generated/prisma';
import { resolveRunCaseSource } from '@/lib/test-run-classify';

export const dynamic = 'force-dynamic';

const prisma = new PrismaClient();

// GET /api/test-stats - 获取测试统计数据
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const days = parseInt(searchParams.get('days') || '30');
    const environment = searchParams.get('environment');
    
    // 计算日期范围
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    
    // 基础查询条件
    const where: any = {
      startTime: {
        gte: startDate
      }
    };
    
    // 环境名称映射（兼容旧的环境名称）
    if (environment) {
      const envMap: any = {
        'dev': 'dev',
        'development': 'dev',
        'test': 'dev',
        'stage': 'stage',
        'staging': 'stage',
        'pre': 'stage',
        'pro': 'pro',
        'prod': 'pro',
        'production': 'pro'
      };
      where.environment = envMap[environment] || environment;
    }
    
    const runs = await prisma.testRun.findMany({
      where,
      orderBy: { startTime: 'asc' },
      include: {
        results: { select: { caseId: true } },
      },
    });
    
    const totalRuns = runs.length;
    const successRuns = runs.filter((r) => r.status === 'success').length;
    const failureRuns = runs.filter((r) => r.status === 'failure').length;
    const runningRuns = runs.filter((r) => r.status === 'running').length;

    let libraryRuns = 0;
    let builtinRuns = 0;
    let emptyRuns = 0;

    for (const run of runs) {
      const caseIds = run.results.map((x) => x.caseId);
      const src = resolveRunCaseSource(run.summary, caseIds);
      if (src === 'library') {
        libraryRuns++;
      } else if (src === 'builtin') {
        builtinRuns++;
      } else {
        emptyRuns++;
      }
    }

    const avgPassRate = runs.length > 0
      ? runs.reduce((sum, r) => sum + (r.passRate || 0), 0) / runs.length
      : 0;
    const avgDuration = runs.length > 0
      ? runs.reduce((sum, r) => sum + (r.durationMs || 0), 0) / runs.length
      : 0;
    
    const dailyStats: Record<string, {
      date: string;
      total: number;
      success: number;
      failure: number;
      library: number;
      builtin: number;
      empty: number;
      passRates: number[];
      durations: number[];
    }> = {};

    runs.forEach((run) => {
      const date = new Date(run.startTime).toISOString().split('T')[0];
      if (!dailyStats[date]) {
        dailyStats[date] = {
          date,
          total: 0,
          success: 0,
          failure: 0,
          library: 0,
          builtin: 0,
          empty: 0,
          passRates: [],
          durations: [],
        };
      }
      const d = dailyStats[date];
      d.total++;
      if (run.status === 'success') {
        d.success++;
      } else if (run.status === 'failure') {
        d.failure++;
      }
      const caseIds = run.results.map((x) => x.caseId);
      const src = resolveRunCaseSource(run.summary, caseIds);
      if (src === 'library') {
        d.library++;
      } else if (src === 'builtin') {
        d.builtin++;
      } else {
        d.empty++;
      }
      d.passRates.push(run.passRate ?? 0);
      if (run.durationMs) {
        d.durations.push(run.durationMs);
      }
    });
    
    const dailyData = Object.values(dailyStats)
      .map((stat) => ({
        date: stat.date,
        total: stat.total,
        success: stat.success,
        failure: stat.failure,
        library: stat.library,
        builtin: stat.builtin,
        empty: stat.empty,
        avgPassRate: stat.passRates.length > 0
          ? stat.passRates.reduce((a, b) => a + b, 0) / stat.passRates.length
          : 0,
        avgDuration: stat.durations.length > 0
          ? stat.durations.reduce((a, b) => a + b, 0) / stat.durations.length
          : 0,
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
    
    const last7Days = dailyData.slice(-7);
    const passRateTrend = last7Days.length >= 2
      ? last7Days[last7Days.length - 1].avgPassRate - last7Days[0].avgPassRate
      : 0;
    
    return NextResponse.json({
      summary: {
        totalRuns,
        successRuns,
        failureRuns,
        runningRuns,
        libraryRuns,
        builtinRuns,
        emptyRuns,
        avgPassRate,
        avgDuration,
        passRateTrend,
        successRate: totalRuns > 0 ? (successRuns / totalRuns) * 100 : 0
      },
      dailyData,
      recentRuns: runs.slice(-10).reverse().map((r) => ({
        runId: r.runId,
        startTime: r.startTime,
        status: r.status,
        passRate: r.passRate,
        totalCases: r.totalCases,
        failedCases: r.failedCases,
        caseSource: resolveRunCaseSource(r.summary, r.results.map((x) => x.caseId)),
      })),
    });
  } catch (error) {
    console.error('Failed to fetch test stats:', error);
    return NextResponse.json(
      { error: 'Failed to fetch test statistics' },
      { status: 500 }
    );
  }
}
