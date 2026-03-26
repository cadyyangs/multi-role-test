#!/usr/bin/env node
/**
 * 测试 PingCode API 查询
 */

const { PrismaClient } = require('../generated/prisma');
const prisma = new PrismaClient();

async function test() {
  console.log('🔍 测试 PingCode 数据查询\n');
  
  // 1. 检查数据库中的测试执行记录
  console.log('1️⃣  检查 TestRun 表:');
  const runs = await prisma.testRun.findMany({
    select: {
      runId: true,
      startTime: true,
      status: true,
      totalCases: true,
      platform: true,
    },
    orderBy: { startTime: 'desc' },
    take: 10
  });
  
  console.log(`   找到 ${runs.length} 条记录`);
  runs.forEach(run => {
    console.log(`   - ${run.runId} (${run.startTime.toISOString().split('T')[0]}) - ${run.totalCases} cases - ${run.platform}`);
  });
  
  // 2. 检查测试结果
  console.log('\n2️⃣  检查 TestResult 表:');
  const results = await prisma.testResult.findMany({
    select: {
      caseId: true,
      caseName: true,
      status: true,
      module: true,
      runId: true,
    },
    take: 10
  });
  
  console.log(`   找到 ${results.length} 条记录`);
  results.forEach(r => {
    console.log(`   - ${r.caseId}: ${r.caseName} (${r.status})`);
  });
  
  // 3. 统计
  console.log('\n3️⃣  统计数据:');
  const totalRuns = await prisma.testRun.count();
  const totalResults = await prisma.testResult.count();
  const successRuns = await prisma.testRun.count({ where: { status: 'success' } });
  const failureRuns = await prisma.testRun.count({ where: { status: 'failure' } });
  
  console.log(`   TestRun 总数：${totalRuns}`);
  console.log(`   TestResult 总数：${totalResults}`);
  console.log(`   成功：${successRuns}, 失败：${failureRuns}`);
}

test().catch(console.error).finally(() => prisma.$disconnect());
