# 自动化回归集成方案

## 架构设计

```
┌─────────────────────────────────────────────────────────────────┐
│                    quality-hub (Next.js)                         │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐          │
│  │ 测试用例管理  │  │ 自动化回归    │  │ 结果展示      │          │
│  │ (TestCase)   │  │ (Cron + API) │  │ (Dashboard)  │          │
│  └──────────────┘  └──────────────┘  └──────────────┘          │
│         │                  │                  │                  │
│         └──────────────────┼──────────────────┘                  │
│                            │                                      │
└────────────────────────────┼──────────────────────────────────────┘
                             │
         ┌───────────────────┼───────────────────┐
         ▼                   ▼                   ▼
┌─────────────────┐ ┌─────────────────┐ ┌─────────────────┐
│ multi-role-test │ │   SQLite DB     │ │   飞书通知       │
│ (测试执行引擎)   │ │  (结果存储)     │ │  (实时通知)     │
└─────────────────┘ └─────────────────┘ └─────────────────┘
```

---

## 集成步骤

### 步骤 1: 扩展数据库 Schema

在 `prisma/schema.prisma` 中添加：

```prisma
// 自动化回归测试
model TestRun {
    id          String   @id @default(cuid())
    runId       String   @unique  // 运行 ID (时间戳)
    environment String   @default("test")
    testType    String   @default("ui")  // ui/api/all
    triggerType String   @default("manual")  // manual/cron/webhook
    status      String   @default("running")  // running/success/failure
    startTime   DateTime
    endTime     DateTime?
    durationMs  Int?
    totalCases  Int      @default(0)
    passedCases Int      @default(0)
    failedCases Int      @default(0)
    passRate    Float    @default(0)
    summary     String?  // JSON string
    createdAt   DateTime @default(now())
}

model TestResult {
    id          String   @id @default(cuid())
    runId       String   // 关联 TestRun
    caseId      String   // 关联 TestCase
    caseName    String
    module      String
    status      String   // passed/failed/skipped
    durationMs  Int?
    errorMessage String? @db.Text
    screenshotPath String?
    createdAt   DateTime @default(now())
    
    @@index([runId])
    @@index([caseId])
}
```

---

### 步骤 2: 创建 API 接口

#### `app/api/test-runs/route.ts`
```typescript
import { NextRequest, NextResponse } from 'next/server';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// GET /api/test-runs - 获取测试执行历史
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const limit = parseInt(searchParams.get('limit') || '50');
    const environment = searchParams.get('environment');
    
    const where: any = {};
    if (environment) {
      where.environment = environment;
    }
    
    const runs = await prisma.testRun.findMany({
      where,
      orderBy: { startTime: 'desc' },
      take: limit,
    });
    
    return NextResponse.json({ runs });
  } catch (error) {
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
    const { runId, environment, testType, triggerType } = body;
    
    const testRun = await prisma.testRun.create({
      data: {
        runId,
        environment: environment || 'test',
        testType: testType || 'ui',
        triggerType: triggerType || 'manual',
        status: 'running',
        startTime: new Date(),
      },
    });
    
    return NextResponse.json({ testRun });
  } catch (error) {
    return NextResponse.json(
      { error: 'Failed to create test run' },
      { status: 500 }
    );
  }
}
```

#### `app/api/test-runs/[runId]/route.ts`
```typescript
import { NextRequest, NextResponse } from 'next/server';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// GET /api/test-runs/:runId - 获取单次执行详情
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
    return NextResponse.json(
      { error: 'Failed to fetch test run' },
      { status: 500 }
    );
  }
}

// PATCH /api/test-runs/:runId - 更新执行结果
export async function PATCH(
  request: NextRequest,
  { params }: { params: { runId: string } }
) {
  try {
    const body = await request.json();
    const { status, endTime, durationMs, totalCases, passedCases, failedCases, passRate, summary } = body;
    
    const testRun = await prisma.testRun.update({
      where: { runId: params.runId },
      data: {
        status,
        endTime: endTime ? new Date(endTime) : undefined,
        durationMs,
        totalCases,
        passedCases,
        failedCases,
        passRate,
        summary,
      },
    });
    
    return NextResponse.json({ testRun });
  } catch (error) {
    return NextResponse.json(
      { error: 'Failed to update test run' },
      { status: 500 }
    );
  }
}
```

#### `app/api/test-results/route.ts`
```typescript
import { NextRequest, NextResponse } from 'next/server';
import { PrismaClient } from '@prisma/client';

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
    
    const created = await Promise.all(
      results.map((r: any) =>
        prisma.testResult.create({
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
        })
      )
    );
    
    return NextResponse.json({ 
      success: true, 
      count: created.length 
    });
  } catch (error) {
    return NextResponse.json(
      { error: 'Failed to create test results' },
      { status: 500 }
    );
  }
}
```

---

### 步骤 3: 创建 Web UI 页面

#### `app/test-runs/page.tsx`
```typescript
'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

interface TestRun {
  id: string;
  runId: string;
  environment: string;
  testType: string;
  status: string;
  passRate: number;
  startTime: string;
  durationMs: number | null;
}

export default function TestRunsPage() {
  const [runs, setRuns] = useState<TestRun[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/test-runs?limit=50')
      .then((res) => res.json())
      .then((data) => {
        setRuns(data.runs);
        setLoading(false);
      });
  }, []);

  if (loading) {
    return <div className="p-8">加载中...</div>;
  }

  return (
    <div className="p-8">
      <h1 className="text-2xl font-bold mb-6">🧪 自动化回归测试</h1>
      
      <div className="mb-6">
        <Link 
          href="/test-runs/new"
          className="bg-blue-500 text-white px-4 py-2 rounded hover:bg-blue-600"
        >
          新建测试
        </Link>
      </div>

      <table className="w-full bg-white rounded-lg shadow">
        <thead>
          <tr className="border-b">
            <th className="p-3 text-left">运行 ID</th>
            <th className="p-3 text-left">时间</th>
            <th className="p-3 text-left">环境</th>
            <th className="p-3 text-left">类型</th>
            <th className="p-3 text-left">状态</th>
            <th className="p-3 text-left">通过率</th>
            <th className="p-3 text-left">耗时</th>
            <th className="p-3 text-left">操作</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr key={run.id} className="border-b hover:bg-gray-50">
              <td className="p-3 font-mono text-sm">{run.runId}</td>
              <td className="p-3">
                {new Date(run.startTime).toLocaleString('zh-CN')}
              </td>
              <td className="p-3">{run.environment}</td>
              <td className="p-3">
                <span className="text-xs px-2 py-1 rounded bg-gray-100">
                  {run.testType}
                </span>
              </td>
              <td className="p-3">
                <span className={`text-xs px-2 py-1 rounded ${
                  run.status === 'success' 
                    ? 'bg-green-100 text-green-800' 
                    : run.status === 'failure'
                    ? 'bg-red-100 text-red-800'
                    : 'bg-yellow-100 text-yellow-800'
                }`}>
                  {run.status === 'success' ? '✅ 通过' : 
                   run.status === 'failure' ? '❌ 失败' : '⏳ 执行中'}
                </span>
              </td>
              <td className="p-3">
                <span className={run.passRate >= 90 ? 'text-green-600 font-bold' : 'text-red-600 font-bold'}>
                  {run.passRate.toFixed(1)}%
                </span>
              </td>
              <td className="p-3">
                {run.durationMs ? `${(run.durationMs / 1000).toFixed(2)}s` : '-'}
              </td>
              <td className="p-3">
                <Link
                  href={`/test-runs/${run.runId}`}
                  className="text-blue-600 hover:underline"
                >
                  详情
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
```

#### `app/test-runs/[runId]/page.tsx`
```typescript
'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';

export default function TestRunDetailPage() {
  const params = useParams();
  const [testRun, setTestRun] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/test-runs/${params.runId}`)
      .then((res) => res.json())
      .then((data) => {
        setTestRun(data.testRun);
        setLoading(false);
      });
  }, [params.runId]);

  if (loading) {
    return <div className="p-8">加载中...</div>;
  }

  if (!testRun) {
    return <div className="p-8">测试记录不存在</div>;
  }

  return (
    <div className="p-8">
      <h1 className="text-2xl font-bold mb-6">测试执行详情</h1>
      
      <div className="bg-white rounded-lg shadow p-6 mb-6">
        <h2 className="text-lg font-semibold mb-4">基本信息</h2>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <span className="text-gray-600">运行 ID:</span>
            <p className="font-mono">{testRun.runId}</p>
          </div>
          <div>
            <span className="text-gray-600">状态:</span>
            <p>{testRun.status}</p>
          </div>
          <div>
            <span className="text-gray-600">环境:</span>
            <p>{testRun.environment}</p>
          </div>
          <div>
            <span className="text-gray-600">类型:</span>
            <p>{testRun.testType}</p>
          </div>
          <div>
            <span className="text-gray-600">通过率:</span>
            <p className={testRun.passRate >= 90 ? 'text-green-600 font-bold' : 'text-red-600 font-bold'}>
              {testRun.passRate.toFixed(1)}%
            </p>
          </div>
          <div>
            <span className="text-gray-600">耗时:</span>
            <p>{testRun.durationMs ? `${(testRun.durationMs / 1000).toFixed(2)}s` : '-'}</p>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow p-6">
        <h2 className="text-lg font-semibold mb-4">测试结果 ({testRun.results?.length || 0})</h2>
        <table className="w-full">
          <thead>
            <tr className="border-b">
              <th className="p-3 text-left">用例 ID</th>
              <th className="p-3 text-left">用例名称</th>
              <th className="p-3 text-left">模块</th>
              <th className="p-3 text-left">状态</th>
              <th className="p-3 text-left">耗时</th>
              <th className="p-3 text-left">错误信息</th>
            </tr>
          </thead>
          <tbody>
            {testRun.results?.map((result: any) => (
              <tr key={result.id} className="border-b hover:bg-gray-50">
                <td className="p-3 font-mono text-sm">{result.caseId}</td>
                <td className="p-3">{result.caseName}</td>
                <td className="p-3">{result.module}</td>
                <td className="p-3">
                  <span className={`text-xs px-2 py-1 rounded ${
                    result.status === 'passed' 
                      ? 'bg-green-100 text-green-800' 
                      : result.status === 'failed'
                      ? 'bg-red-100 text-red-800'
                      : 'bg-gray-100 text-gray-800'
                  }`}>
                    {result.status === 'passed' ? '✅' : 
                     result.status === 'failed' ? '❌' : '⏭️'}
                  </span>
                </td>
                <td className="p-3">
                  {result.durationMs ? `${result.durationMs}ms` : '-'}
                </td>
                <td className="p-3 text-red-600 text-sm">
                  {result.errorMessage || '-'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
```

---

### 步骤 4: 集成脚本

创建 `scripts/run-qa-regression.js` (在 quality-hub 目录):

```javascript
#!/usr/bin/env node

/**
 * 质量回归测试执行脚本
 * 
 * 功能:
 * 1. 调用 multi-role-test 执行测试
 * 2. 将结果写入 quality-hub 数据库
 * 3. 发送飞书通知
 */

const { execSync } = require('child_process');
const fetch = require('node-fetch');
const path = require('path');

const QUALITY_HUB_URL = process.env.QUALITY_HUB_URL || 'http://localhost:3000';
const MULTI_ROLE_TEST_DIR = process.env.HOME + '/.openclaw/workspace/multi-role-test';

// 生成运行 ID
function generateRunId() {
  const now = new Date();
  return now.toISOString().replace(/[:.]/g, '').slice(0, 15);
}

// 创建测试执行记录
async function createTestRun(runId, options) {
  const response = await fetch(`${QUALITY_HUB_URL}/api/test-runs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      runId,
      environment: options.env,
      testType: options.testTypes.join(','),
      triggerType: options.triggerType || 'manual',
    }),
  });
  
  const data = await response.json();
  return data.testRun;
}

// 更新测试执行结果
async function updateTestRun(runId, result) {
  const response = await fetch(`${QUALITY_HUB_URL}/api/test-runs/${runId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(result),
  });
  
  return await response.json();
}

// 保存测试结果
async function saveTestResults(runId, results) {
  const response = await fetch(`${QUALITY_HUB_URL}/api/test-results`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ runId, results }),
  });
  
  return await response.json();
}

// 执行测试
async function runTests(runId, options) {
  const { requirement, env, testTypes } = options;
  
  console.log('🚀 开始执行质量回归测试...');
  
  const startTime = Date.now();
  
  try {
    // 调用 multi-role-test
    const command = `node scripts/orchestrate.js -r "${requirement}" -e "${env}" -t ${testTypes.join(',')}`;
    
    execSync(command, {
      cwd: MULTI_ROLE_TEST_DIR,
      stdio: 'inherit',
      timeout: 600000
    });
    
    const endTime = Date.now();
    const duration = endTime - startTime;
    
    console.log(`✅ 测试执行完成，耗时：${(duration / 1000).toFixed(2)}s`);
    
    return {
      success: true,
      duration,
      startTime: new Date(startTime).toISOString(),
      endTime: new Date(endTime).toISOString()
    };
  } catch (error) {
    const endTime = Date.now();
    const duration = endTime - startTime;
    
    console.error('❌ 测试执行失败');
    
    return {
      success: false,
      duration,
      startTime: new Date(startTime).toISOString(),
      endTime: new Date(endTime).toISOString(),
      error: error.message
    };
  }
}

// 主函数
async function main() {
  const args = process.argv.slice(2);
  const options = {
    requirement: 'requirements/auto-test.md',
    env: 'test',
    testTypes: ['ui', 'api'],
    triggerType: 'manual',
  };
  
  // 解析参数
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--requirement' || args[i] === '-r') {
      options.requirement = args[++i];
    } else if (args[i] === '--env' || args[i] === '-e') {
      options.env = args[++i];
    } else if (args[i] === '--test-types' || args[i] === '-t') {
      options.testTypes = args[++i].split(',');
    }
  }
  
  const runId = generateRunId();
  console.log(`🆔 运行 ID: ${runId}`);
  
  // 创建数据库记录
  await createTestRun(runId, options);
  
  // 执行测试
  const executionResult = await runTests(runId, options);
  
  // TODO: 解析测试结果并保存到数据库
  // const testResults = parseTestResults(runId);
  // await saveTestResults(runId, testResults);
  
  // 更新执行状态
  await updateTestRun(runId, {
    status: executionResult.success ? 'success' : 'failure',
    endTime: executionResult.endTime,
    durationMs: executionResult.duration,
  });
  
  console.log('✅ 质量回归测试完成');
}

main().catch(console.error);
```

---

## 使用方式

### 手动执行
```bash
cd /Users/yanghuangmei/.cursor/quality-hub
node scripts/run-qa-regression.js
```

### 定时任务
```bash
# 在 OpenClaw 中创建 Cron
openclaw cron add \
  --name "质量回归测试" \
  --schedule "0 8 * * *" \
  --command "cd /Users/yanghuangmei/.cursor/quality-hub && node scripts/run-qa-regression.js"
```

### 访问结果
```
http://localhost:3000/test-runs
```

---

## 下一步

1. ✅ 扩展数据库 Schema
2. ✅ 创建 API 接口
3. ✅ 创建 Web UI 页面
4. ✅ 集成执行脚本
5. ⏳ 配置定时任务
6. ⏳ 飞书通知集成

需要我帮你实现哪一步？🚀
