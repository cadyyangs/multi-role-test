#!/usr/bin/env node
/**
 * 修复测试执行记录的统计数据
 * 从 TestResult 表中重新计算每个 TestRun 的统计数据
 */

const { PrismaClient } = require('../generated/prisma');
const prisma = new PrismaClient();

async function fixTestRunStats() {
  console.log('🔧 开始修复测试记录统计数据...\n');
  
  // 获取所有测试执行记录
  const runs = await prisma.testRun.findMany({
    include: {
      results: true
    }
  });
  
  console.log(`找到 ${runs.length} 条测试记录\n`);
  
  let fixedCount = 0;
  
  for (const run of runs) {
    const results = run.results;
    
    // 从结果中重新计算统计数据
    const totalCases = results.length;
    const passedCases = results.filter(r => r.status === 'passed').length;
    const failedCases = results.filter(r => r.status === 'failed').length;
    const passRate = totalCases > 0 ? (passedCases / totalCases) * 100 : 0;
    const durationMs = results.reduce((sum, r) => sum + (r.durationMs || 0), 0);
    
    // 检查是否需要更新
    const needsUpdate = 
      run.totalCases !== totalCases ||
      run.passedCases !== passedCases ||
      run.failedCases !== failedCases ||
      Math.abs(run.passRate - passRate) > 0.01;
    
    if (needsUpdate) {
      console.log(`📝 更新 ${run.runId}:`);
      console.log(`   前：total=${run.totalCases}, passed=${run.passedCases}, failed=${run.failedCases}, rate=${run.passRate}%`);
      console.log(`   后：total=${totalCases}, passed=${passedCases}, failed=${failedCases}, rate=${passRate.toFixed(1)}%`);
      
      // 确定正确的状态
      let newStatus = run.status;
      if (totalCases > 0) {
        newStatus = failedCases > 0 ? 'failure' : 'success';
      } else if (run.status === 'running') {
        newStatus = 'running'; // 保持运行中状态
      }
      
      await prisma.testRun.update({
        where: { id: run.id },
        data: {
          totalCases,
          passedCases,
          failedCases,
          passRate,
          durationMs: durationMs || run.durationMs,
          status: newStatus,
        }
      });
      
      fixedCount++;
      console.log('   ✅ 已更新\n');
    }
  }
  
  console.log(`\n${'='.repeat(60)}`);
  console.log(`✅ 修复完成！更新了 ${fixedCount}/${runs.length} 条记录`);
  console.log(`${'='.repeat(60)}\n`);
}

fixTestRunStats()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
