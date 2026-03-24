import { NextRequest, NextResponse } from 'next/server';
import { PrismaClient } from '@/generated/prisma';

const prisma = new PrismaClient();

// POST /api/test-results - 批量创建测试结果
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { runId, results } = body;
    
    if (!runId || !results || !Array.isArray(results)) {
      return NextResponse.json(
        { error: 'Invalid request body' },
        { status: 400 }
      );
    }
    
    // 验证 runId 是否存在
    const testRun = await prisma.testRun.findUnique({
      where: { runId }
    });
    
    if (!testRun) {
      return NextResponse.json(
        { error: 'Test run not found' },
        { status: 404 }
      );
    }
    
    // 批量创建测试结果（如果 TestCase 不存在则先创建）
    const created = await Promise.all(
      results.map(async (r: any) => {
        // 检查 TestCase 是否存在
        let testCase = await prisma.testCase.findUnique({
          where: { caseId: r.caseId }
        });
        
        // 如果不存在，创建一个临时的
        if (!testCase) {
          testCase = await prisma.testCase.create({
            data: {
              caseId: r.caseId,
              module: r.module,
              title: r.caseName,
              priority: 'P1',
              caseType: 'API',
              source: 'auto-generated'
            }
          });
        }
        
        // 创建 TestResult
        return prisma.testResult.create({
          data: {
            runId,
            caseId: r.caseId,
            caseName: r.caseName,
            module: r.module,
            status: r.status,
            durationMs: r.durationMs,
            errorMessage: r.errorMessage,
            screenshotPath: r.screenshotPath,
          },
        });
      })
    );
    
    return NextResponse.json({ 
      success: true, 
      count: created.length 
    });
  } catch (error) {
    console.error('Failed to create test results:', error);
    return NextResponse.json(
      { error: 'Failed to create test results' },
      { status: 500 }
    );
  }
}
