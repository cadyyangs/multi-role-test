import { chromium, Browser, Page, BrowserContext } from 'playwright';
import { PrismaClient } from '@/generated/prisma';
import * as path from 'path';
import * as fs from 'fs';

const prisma = new PrismaClient();

export interface TestExecutionConfig {
  runId: string;
  platform: string | null;
  taskName: string | null;
  environment: string;
  testType: string;
}

export interface TestResult {
  caseId: string;
  caseName: string;
  module: string;
  status: 'passed' | 'failed' | 'skipped';
  durationMs: number;
  errorMessage?: string;
  screenshotPath?: string;
}

// 平台配置映射
const PLATFORM_CONFIGS: Record<string, { baseUrl: string; loginUrl: string }> = {
  douyin: {
    baseUrl: 'https://fx.huanleguang.com',
    loginUrl: 'https://fx.huanleguang.com/account/login',
  },
  jd: {
    baseUrl: 'https://gsp.huanleguang.com',
    loginUrl: 'https://gsp.huanleguang.com/account/login',
  },
  'jd-micro': {
    baseUrl: 'https://gsp.huanleguang.com',
    loginUrl: 'https://gsp.huanleguang.com/account/login',
  },
  wechat: {
    baseUrl: 'https://xg.huanleguang.com',
    loginUrl: 'https://xg.huanleguang.com/account/login',
  },
  kuaishou: {
    baseUrl: 'https://ks.huanleguang.com',
    loginUrl: 'https://ks.huanleguang.com/account/login',
  },
  pinduoduo: {
    baseUrl: 'https://pdd.huanleguang.com',
    loginUrl: 'https://pdd.huanleguang.com/account/login',
  },
};

// 默认 Bearer Token（应从环境变量读取）
const DEFAULT_BEARER_TOKEN = process.env.PLAYWRIGHT_AUTH_TOKEN || 'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJhaSI6IjEiLCJhdWQiOiJkb3VkaWFuIiwiaXNzIjoiZG91ZGlhbiIsImlpIjoiMSIsInN1YiI6InVuaW9uIiwiaWF0IjoxNzcyNDQ1Mzk5LCJuYmYiOjE3NzI0NDUzOTksImV4dHJhIjp7ImxvZ2luX2Zyb20iOiJhZG1pbiIsIm9yZ19pZCI6IiIsIm9yZ19jb2RlIjoiIiwibWFpbl91c2VyX2lkIjoiIiwiYWRtaW4iOiJcdTZjOTBcdTZjNTAifSwiZXhwIjoxNzc2ODIyNzMwLCJqdGkiOiI2OWE1NWVkNzBjYzgxIn0.xgjUiktpjYJayIOPCr8ClcgN0lYtm3pTVzzQXctP6E8';

// 测试用例定义
const TEST_CASES = {
  // 首页相关
  'HOME-001': {
    caseId: 'HOME-001',
    caseName: '首页加载测试',
    module: '首页',
    test: async (page: Page, baseUrl: string) => {
      await page.goto(baseUrl, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForSelector('body', { timeout: 5000 });
    },
  },
  // 商品相关
  'PRODUCT-001': {
    caseId: 'PRODUCT-001',
    caseName: '商品列表页加载',
    module: '商品管理',
    test: async (page: Page, baseUrl: string) => {
      await page.goto(`${baseUrl}/product/list`, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(2000);
    },
  },
  // 批量操作相关
  'BATCH-001': {
    caseId: 'BATCH-001',
    caseName: '批量修改页面访问',
    module: '批量操作',
    test: async (page: Page, baseUrl: string) => {
      await page.goto(`${baseUrl}/product/batch-edit`, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(2000);
    },
  },
  // 订单相关
  'ORDER-001': {
    caseId: 'ORDER-001',
    caseName: '订单列表页加载',
    module: '订单管理',
    test: async (page: Page, baseUrl: string) => {
      await page.goto(`${baseUrl}/order/list`, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(2000);
    },
  },
  // 素材相关
  'MATERIAL-001': {
    caseId: 'MATERIAL-001',
    caseName: '素材管理页加载',
    module: '素材管理',
    test: async (page: Page, baseUrl: string) => {
      await page.goto(`${baseUrl}/material/list`, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(2000);
    },
  },
};

export async function executePlaywrightTests(config: TestExecutionConfig): Promise<TestResult[]> {
  const results: TestResult[] = [];
  const platform = config.platform || 'douyin';
  const platformConfig = PLATFORM_CONFIGS[platform] || PLATFORM_CONFIGS.douyin;
  
  console.log(`🎭 Starting Playwright tests for ${platform} (${config.environment})`);
  console.log(`   Base URL: ${platformConfig.baseUrl}`);
  console.log(`   Run ID: ${config.runId}`);
  
  let browser: Browser | null = null;
  let context: BrowserContext | null = null;
  let page: Page | null = null;
  
  try {
    // 启动浏览器
    browser = await chromium.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--disable-gpu',
      ],
    });
    
    // 创建浏览器上下文
    context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      storageState: {
        cookies: [{
          name: 'authorization',
          value: `Bearer ${DEFAULT_BEARER_TOKEN}`,
          domain: new URL(platformConfig.baseUrl).hostname,
          path: '/',
          expires: Math.floor(Date.now() / 1000) + 86400 * 365,
          httpOnly: true,
          secure: platformConfig.baseUrl.startsWith('https'),
          sameSite: 'Lax' as const,
        }],
        origins: [],
      },
    });
    
    page = await context.newPage();
    
    // 根据测试类型选择要执行的测试用例
    const casesToRun = selectTestCases(config.testType);
    
    // 执行每个测试用例
    for (const testCaseKey of casesToRun) {
      const key = testCaseKey as keyof typeof TEST_CASES;
      if (!TEST_CASES[key]) {
        continue;
      }
      const result = await runSingleTest(page, key, platformConfig.baseUrl, config.runId);
      results.push(result);
      
      // 先创建或查找测试用例（满足外键约束）
      let dbTestCase = await prisma.testCase.findUnique({
        where: { caseId: result.caseId },
      });
      
      if (!dbTestCase) {
        dbTestCase = await prisma.testCase.create({
          data: {
            caseId: result.caseId,
            title: result.caseName,
            module: result.module,
            priority: 'P1',
            caseType: '功能',
            source: 'AI-test auto-generated',
          },
        });
      }
      
      // 创建测试结果
      await prisma.testResult.create({
        data: {
          runId: config.runId,
          caseId: result.caseId,
          caseName: result.caseName,
          module: result.module,
          status: result.status,
          durationMs: result.durationMs,
          errorMessage: result.errorMessage || null,
          screenshotPath: result.screenshotPath || null,
        },
      });
      
      console.log(`   ${result.status === 'passed' ? '✅' : '❌'} ${result.caseName} (${result.durationMs}ms)`);
    }
    
  } catch (error: any) {
    console.error('❌ Playwright execution failed:', error.message);
    
    // 记录全局错误
    results.push({
      caseId: 'SYSTEM-ERROR',
      caseName: '系统错误',
      module: '系统',
      status: 'failed',
      durationMs: 0,
      errorMessage: error.message,
    });
  } finally {
    // 关闭浏览器
    if (page) await page.close().catch(() => {});
    if (context) await context.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
  }
  
  return results;
}

function selectTestCases(testType: string): Array<keyof typeof TEST_CASES> {
  const allCases = Object.keys(TEST_CASES) as Array<keyof typeof TEST_CASES>;
  
  switch (testType) {
    case 'api':
      // API 测试可以返回空或者特定的 API 测试用例
      return ['HOME-001'];
    case 'all':
      return allCases;
    case 'ui':
    default:
      return allCases;
  }
}

async function runSingleTest(
  page: Page,
  testCaseKey: keyof typeof TEST_CASES,
  baseUrl: string,
  runId: string
): Promise<TestResult> {
  const testCase = TEST_CASES[testCaseKey];
  const startTime = Date.now();
  
  try {
    await testCase.test(page, baseUrl);
    const durationMs = Date.now() - startTime;
    
    return {
      caseId: testCase.caseId,
      caseName: testCase.caseName,
      module: testCase.module,
      status: 'passed',
      durationMs,
    };
  } catch (error: any) {
    const durationMs = Date.now() - startTime;
    const screenshotPath = await captureScreenshot(page, runId, testCase.caseId);
    
    return {
      caseId: testCase.caseId,
      caseName: testCase.caseName,
      module: testCase.module,
      status: 'failed',
      durationMs,
      errorMessage: error.message,
      screenshotPath,
    };
  }
}

async function captureScreenshot(page: Page, runId: string, caseId: string): Promise<string | undefined> {
  try {
    const screenshotDir = path.join(process.cwd(), 'screenshots', runId);
    if (!fs.existsSync(screenshotDir)) {
      fs.mkdirSync(screenshotDir, { recursive: true });
    }
    
    const screenshotPath = path.join(screenshotDir, `${caseId}-error.png`);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    
    return `/screenshots/${runId}/${caseId}-error.png`;
  } catch (error) {
    console.error('Failed to capture screenshot:', error);
    return undefined;
  }
}

export async function updateTestRunSummary(runId: string, results: TestResult[]) {
  const totalCases = results.length;
  const passedCases = results.filter(r => r.status === 'passed').length;
  const failedCases = results.filter(r => r.status === 'failed').length;
  const passRate = totalCases > 0 ? (passedCases / totalCases) * 100 : 0;
  const durationMs = results.reduce((sum, r) => sum + r.durationMs, 0);
  
  await prisma.testRun.update({
    where: { runId },
    data: {
      status: failedCases > 0 ? 'failure' : 'success',
      endTime: new Date(),
      durationMs,
      totalCases,
      passedCases,
      failedCases,
      passRate,
      summary: JSON.stringify({
        total: totalCases,
        passed: passedCases,
        failed: failedCases,
        skipped: 0,
      }),
    },
  });
  
  console.log(`📊 Test run ${runId} completed: ${passedCases}/${totalCases} passed (${passRate.toFixed(1)}%)`);
}
