import { NextRequest, NextResponse } from 'next/server';
import { PrismaClient } from '@/generated/prisma';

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
    
    // 获取所有测试记录
    const runs = await prisma.testRun.findMany({
      where,
      orderBy: { startTime: 'asc' },
      select: {
        runId: true,
        startTime: true,
        status: true,
        passRate: true,
        totalCases: true,
        passedCases: true,
        failedCases: true,
        durationMs: true,
        environment: true,
        testType: true,
      }
    });
    
    // 计算统计数据
    const totalRuns = runs.length;
    const successRuns = runs.filter(r => r.status === 'success').length;
    const failureRuns = runs.filter(r => r.status === 'failure').length;
    const avgPassRate = runs.length > 0
      ? runs.reduce((sum, r) => sum + r.passRate, 0) / runs.length
      : 0;
    const avgDuration = runs.length > 0 && runs.every(r => r.durationMs)
      ? runs.reduce((sum, r) => sum + (r.durationMs || 0), 0) / runs.length
      : 0;
    
    // 按日期分组统计
    const dailyStats: any = {};
    runs.forEach(run => {
      const date = new Date(run.startTime).toISOString().split('T')[0];
      if (!dailyStats[date]) {
        dailyStats[date] = {
          date,
          total: 0,
          success: 0,
          failure: 0,
          passRates: [],
          durations: []
        };
      }
      dailyStats[date].total++;
      if (run.status === 'success') dailyStats[date].success++;
      else dailyStats[date].failure++;
      dailyStats[date].passRates.push(run.passRate);
      if (run.durationMs) dailyStats[date].durations.push(run.durationMs);
    });
    
    // 计算每日平均通过率
    const dailyData = Object.values(dailyStats).map((stat: any) => ({
      ...stat,
      avgPassRate: stat.passRates.length > 0
        ? stat.passRates.reduce((a: number, b: number) => a + b, 0) / stat.passRates.length
        : 0,
      avgDuration: stat.durations.length > 0
        ? stat.durations.reduce((a: number, b: number) => a + b, 0) / stat.durations.length
        : 0
    }));
    
    // 最近 7 天趋势
    const last7Days = dailyData.slice(-7);
    const passRateTrend = last7Days.length >= 2
      ? last7Days[last7Days.length - 1].avgPassRate - last7Days[0].avgPassRate
      : 0;
    
    return NextResponse.json({
      summary: {
        totalRuns,
        successRuns,
        failureRuns,
        avgPassRate,
        avgDuration,
        passRateTrend,
        successRate: totalRuns > 0 ? (successRuns / totalRuns) * 100 : 0
      },
      dailyData,
      recentRuns: runs.slice(-10).reverse()
    });
  } catch (error) {
    console.error('Failed to fetch test stats:', error);
    return NextResponse.json(
      { error: 'Failed to fetch test statistics' },
      { status: 500 }
    );
  }
}
