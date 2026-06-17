/**
 * Hermes 浏览器测试执行器
 * 通过启动 Hermes 子进程，利用其 browser 工具做探索式测试
 * 与 Playwright 脚本化测试不同，Hermes 模式是 AI 驱动的智能探索：
 * - 自动导航、点击、填写表单
 * - 自动检测控制台错误、网络请求失败
 * - 自动生成测试报告和问题清单
 */
import { PrismaClient } from '@/generated/prisma';
import { sanitizeRunIdForFilePath } from '@/lib/test-run-id';
import { spawn } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
const prisma = new PrismaClient();

export interface HermesBrowserConfig {
  runId: string;
  targetUrl: string;
  cookie?: string;
  scope: string;          // 测试范围：全站 / 指定模块
  testType: HermesBrowserTestMode; // smoke / focused / exploratory
  maxIterations?: number; // 最大探索轮数
  reportDir?: string;     // 报告输出目录
  authToken?: string;     // 认证 token
}

export type HermesBrowserTestMode = 'smoke' | 'focused' | 'exploratory';

export interface HermesBrowserIntentInput {
  taskName?: string | null;
  taskDescription?: string | null;
  explicitScope?: string | null;
  testMode?: string | null;
}

export interface HermesBrowserIntent {
  mode: HermesBrowserTestMode;
  scope: string;
  maxIterations: number;
}

export interface HermesPromptInput {
  targetUrl: string;
  cookie?: string;
  scope: string;
  testMode: HermesBrowserTestMode | string;
  reportDir: string;
}

export interface HermesTestResult {
  caseId: string;
  caseName: string;
  module: string;
  status: 'passed' | 'failed' | 'skipped';
  durationMs: number;
  errorMessage?: string;
  screenshotPath?: string;
}

/**
 * 获取 Hermes 命令路径
 * 优先使用环境变量 HERMES_CMD，否则用全局 hermes
 */
function getHermesCmd(): string {
  return process.env.HERMES_CMD || process.env.GUANGDADA_HERMES_CMD || 'hermes';
}

/**
 * 执行 Hermes 浏览器测试
 * 通过 hermes chat -q 单次查询模式，传入测试指令
 */
export async function executeHermesBrowserTests(config: HermesBrowserConfig): Promise<HermesTestResult[]> {
  const {
    runId,
    targetUrl,
    cookie,
    scope,
    testType,
    // Hermes 浏览器测试由页面触发时必须快速闭环；否则用户会长时间停留在“执行中”。
    // 默认限制 4 轮探索，单轮按 30s 估算，外加 60s 缓冲，足够完成冒烟导航/控制台检查。
    maxIterations = 4,
    reportDir = path.join(process.cwd(), 'tools_result', 'hermes-test', sanitizeRunIdForFilePath(runId)),
  } = config;

  console.log(`\n🚀 Starting Hermes browser test execution for ${runId}`);
  console.log(`   Target: ${targetUrl}`);
  console.log(`   Scope: ${scope}`);
  console.log(`   Type: ${testType}`);

  // 创建报告目录
  fs.mkdirSync(reportDir, { recursive: true });

  const hermesCmd = getHermesCmd();
  const prompt = buildHermesBrowserTestPrompt({
    targetUrl,
    cookie,
    scope,
    testMode: testType,
    reportDir,
  });

  // 将 prompt 写入临时文件
  const promptFile = path.join(reportDir, 'prompt.txt');
  fs.writeFileSync(promptFile, prompt, 'utf-8');

  console.log(`📝 Hermes test prompt written to ${promptFile}`);

  const results: HermesTestResult[] = [];
  let reportPath = '';
  const startTime = Date.now();

  try {
    // 读取 prompt 文件内容作为参数，避免 shell 转义问题
    const promptContent = fs.readFileSync(promptFile, 'utf-8');

    // 获取 hermes 命令和参数
    const cmd = hermesCmd;
    // -Q: Quiet mode (suppress banner/spinner)
    // -q: Query (the prompt content)
    // 使用 -Q 避免在非 TTY 环境下因打印 Banner 而挂起
    const args = ['chat', '--toolsets', 'browser', '-Q', '-q', promptContent];

    console.log(`📝 Executing: ${cmd} chat --toolsets browser -Q -q (prompt length: ${promptContent.length} chars)`);

    const child = spawn(cmd, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        // 补充 PATH 确保能找到 hermes 命令
        PATH: `${process.env.PATH}:/usr/local/bin:/Users/yanghuangmei/.local/bin`,
        HERMES_TEST_REPORT_DIR: reportDir,
      },
    });

    let stdout = '';
    let stderr = '';

    child.stdout?.on('data', (data) => { stdout += data.toString(); });
    child.stderr?.on('data', (data) => { stderr += data.toString(); });

    // 手动处理超时，因为 spawn 不支持 timeout 选项
    const timeoutMs = (maxIterations * 30 + 300) * 1000;
    const timeoutTimer = setTimeout(() => {
      child.kill();
    }, timeoutMs);

    const exitCode = await new Promise<number>((resolve, reject) => {
      child.on('close', (code) => {
        clearTimeout(timeoutTimer);
        resolve(code ?? 1);
      });
      child.on('error', (err) => {
        clearTimeout(timeoutTimer);
        reject(err);
      });
    });

    const duration = Date.now() - startTime;
    console.log(`✅ Hermes browser test completed for ${runId} (${duration}ms, exit code: ${exitCode})`);
    if (stderr) {
      console.warn(`   Stderr: ${stderr.substring(0, 500)}`);
    }

    // 解析输出
    const reportMatch = stdout.match(/报告路径[:：]?\s*([^\n]+)/);
    if (reportMatch) {
      reportPath = reportMatch[1].trim();
    }

    const parsedResults = parseHermesOutput(stdout);
    results.push(...parsedResults);

  } catch (error) {
    const duration = Date.now() - startTime;
    console.error(`❌ Hermes browser test failed for ${runId} after ${duration}ms:`, error);

    // 即使失败，也尝试读取已生成的报告
    const reportFile = path.join(reportDir, 'report.md');
    if (fs.existsSync(reportFile)) {
      const content = fs.readFileSync(reportFile, 'utf-8');
      const parsedResults = parseHermesOutput(content);
      results.push(...parsedResults);
    }

    // 添加错误结果
    results.push({
      caseId: 'HERMES-ERROR',
      caseName: 'Hermes 浏览器测试执行失败',
      module: 'Hermes 测试',
      status: 'failed',
      durationMs: duration,
      errorMessage: error instanceof Error ? error.message : 'Unknown error',
    });
  }

  // 写入报告路径到 summary
  if (reportPath || reportDir) {
    try {
      const existing = await prisma.testRun.findUnique({
        where: { runId },
        select: { summary: true },
      });
      let prevSummary: Record<string, unknown> = {};
      try {
        if (existing?.summary) {
          prevSummary = JSON.parse(existing.summary) as Record<string, unknown>;
        }
      } catch { /* ignore */ }

      await prisma.testRun.update({
        where: { runId },
        data: {
          summary: JSON.stringify({
            ...prevSummary,
            testMode: 'hermes-browser',
            reportPath: reportPath || reportDir,
            targetUrl,
            scope,
          }),
        },
      });
    } catch (e) {
      console.error(`Failed to update summary for ${runId}:`, e);
    }
  }

  return results;
}

/**
 * 从任务描述中提取“测试范围：xxx”，避免把正文或字符串 null 混进 Hermes 专项范围。
 */
function extractScopeFromTaskDescription(taskDescription?: string | null): string | null {
  const text = String(taskDescription || '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && line.toLowerCase() !== 'null')
    .join('\n');

  const scopeMatch = text.match(/(?:测试范围|测试模块|范围|scope)\s*[：:]\s*([^\n]+)/i);
  if (!scopeMatch) {
    return null;
  }

  const scope = scopeMatch[1]
    .replace(/[。；;]+$/g, '')
    .trim();
  return scope && scope.toLowerCase() !== 'null' ? scope : null;
}

function normalizeHermesBrowserMode(input?: string | null): HermesBrowserTestMode | null {
  const value = String(input || '').trim().toLowerCase();
  if (value === 'smoke' || value === 'focused' || value === 'exploratory') {
    return value;
  }
  return null;
}

/**
 * 根据页面输入解析 Hermes 测试意图：有干净测试范围时默认 focused，否则默认 smoke。
 */
export function resolveHermesBrowserIntent(input: HermesBrowserIntentInput): HermesBrowserIntent {
  const explicitScope = String(input.explicitScope || '').trim();
  const extractedScope = extractScopeFromTaskDescription(input.taskDescription);
  const fallbackScope = String(input.taskName || '').trim();
  const scope = explicitScope || extractedScope || fallbackScope || '全站';
  const mode = normalizeHermesBrowserMode(input.testMode) || (explicitScope || extractedScope ? 'focused' : 'smoke');
  const maxIterationsByMode: Record<HermesBrowserTestMode, number> = {
    smoke: 4,
    focused: 12,
    exploratory: 24,
  };

  return {
    mode,
    scope,
    maxIterations: maxIterationsByMode[mode],
  };
}

/**
 * 构建测试指令 prompt
 */
export function buildHermesBrowserTestPrompt(input: HermesPromptInput): string {
  const mode = normalizeHermesBrowserMode(input.testMode) || 'smoke';
  const scope = input.scope.trim() || '全站';
  const commonHeader = `测试目标：${input.targetUrl}\n测试范围：${scope}\n测试类型：${mode}`;
  const outputFormat = `输出格式：\n请在测试完成后，输出以下格式的结果：\n\n=== 测试结果开始 ===\n[每个问题一行；没有问题时也必须输出一条通过结果]\n模块|功能|问题描述|严重程度(Critical/High/Medium/Low)|类型(Functional/Visual/UX/Console)\n=== 测试结果结束 ===\n\n报告文件保存到：${input.reportDir}/report.md`;
  const cookieHint = input.cookie
    ? `\n\n认证 Cookie：${input.cookie.substring(0, 50)}...（请在测试中使用 browser_console 设置 cookie）`
    : '';

  if (mode === 'focused') {
    return `你是一名资深 QA 工程师，请对以下 Web 应用进行${scope}专项验证。\n\n${commonHeader}\n\n测试要求：\n1. 使用 browser_navigate 导航到目标页面\n2. 使用 browser_console 检查 JavaScript 错误和接口异常\n3. 使用 browser_snapshot 分析页面结构，优先定位“${scope}”相关入口、表单、按钮和状态\n4. 围绕“${scope}”覆盖关键交互：入口可见性、字段校验、上传、预览、删除、修改记录/执行记录入口、错误提示与禁用态\n5. 禁止执行新增、删除真实数据、最终提交、支付、授权、发布等破坏性操作；如需验证提交链路，只检查按钮状态和二次确认，不确认最终提交\n6. 记录发现的问题；如果未发现问题，输出：${scope}|${scope}专项检查|${scope}关键入口、校验、上传/预览/删除/记录入口与控制台检查通过|Low|UX\n\n约束：\n- 本次为页面端触发的 focused 专项验证，最多执行 12 个工具步骤，完成后立即给出最终答案\n- 必须按下方格式输出结构化结果，不能停留在继续探索\n\n${outputFormat}${cookieHint}`;
  }

  if (mode === 'exploratory') {
    return `你是一名资深 QA 工程师，请对以下 Web 应用进行探索式测试。\n\n${commonHeader}\n\n测试要求：\n1. 使用 browser_navigate 导航到目标页面\n2. 使用 browser_console 检查 JavaScript 错误和接口异常\n3. 使用 browser_snapshot 分析页面结构\n4. 在不执行支付、授权、发布等高风险操作的前提下，测试主要可见交互元素\n5. 测试异常输入和边界值，记录所有发现的问题\n6. 如果未发现问题，输出：页面|探索式检查|主要页面结构、控制台和可见交互检查通过|Low|UX\n\n约束：\n- 本次为探索式验证，最多执行 24 个工具步骤\n- 必须按下方格式输出结构化结果\n\n${outputFormat}${cookieHint}`;
  }

  return `你是一名资深 QA 工程师，请对以下 Web 应用进行冒烟检查。\n\n${commonHeader}\n\n测试要求：\n1. 使用 browser_navigate 导航到目标页面\n2. 使用 browser_console 检查 JavaScript 错误\n3. 使用 browser_snapshot 分析页面结构\n4. 仅抽查首页导航、首屏加载和 1-2 个明显入口；不要执行新增、删除、提交、支付、授权、发布等破坏性操作\n5. 记录发现的问题；如果未发现问题，也必须输出一条通过结果\n\n约束：\n- 本次为页面端触发的冒烟验证，最多执行 4 个工具步骤，完成后立即给出最终答案\n- 必须按下方格式输出结构化结果，不能停留在继续探索\n\n=== 测试结果开始 ===\n[每个问题一行；没有问题时输出：页面|冒烟检查|首页导航与页面加载正常|Low|UX]\n模块|功能|问题描述|严重程度(Critical/High/Medium/Low)|类型(Functional/Visual/UX/Console)\n=== 测试结果结束 ===\n\n报告文件保存到：${input.reportDir}/report.md${cookieHint}`;
}

/**
 * 解析 Hermes 输出，提取测试结果
 */
function parseHermesOutput(output: string): HermesTestResult[] {
  const results: HermesTestResult[] = [];
  const lines = output.split('\n');

  let inResults = false;
  for (const line of lines) {
    if (line.includes('=== 测试结果开始 ===')) {
      inResults = true;
      continue;
    }
    if (line.includes('=== 测试结果结束 ===')) {
      inResults = false;
      continue;
    }

    if (inResults && line.includes('|')) {
      const parts = line.split('|').map(s => s.trim());
      if (parts.length >= 5) {
        const [module, func, description, severity, type] = parts;
        const isFailed = severity === 'Critical' || severity === 'High' || severity === 'Medium';

        results.push({
          caseId: `HERMES-${results.length + 1}`,
          caseName: `${func} - ${description}`,
          module: module || 'Hermes 测试',
          status: isFailed ? 'failed' : 'passed',
          durationMs: 0,
          errorMessage: isFailed ? `[${severity}] ${description}` : undefined,
        });
      }
    }
  }

  // 如果没有解析到结构化结果，尝试从问题描述中提取
  if (results.length === 0) {
    const issuePatterns = [
      /问题\s*#?\d*[：:]\s*(.+)/gi,
      /发现\s*(\d+)\s*个?\s*问题/gi,
      /\*\*优先级\*\*[：:]\s*(Critical|High|Medium|Low)/gi,
    ];

    for (const pattern of issuePatterns) {
      const matches = output.match(pattern);
      if (matches) {
        matches.forEach((match, idx) => {
          results.push({
            caseId: `HERMES-${idx + 1}`,
            caseName: match.substring(0, 100),
            module: 'Hermes 测试',
            status: 'failed',
            durationMs: 0,
            errorMessage: match,
          });
        });
        break;
      }
    }
  }

  return results;
}

/**
 * 更新测试运行汇总（与 playwright-runner 保持一致的接口）
 */
export async function updateHermesTestRunSummary(
  runId: string,
  results: HermesTestResult[],
  options?: { caseSource?: 'library' | 'builtin' },
) {
  const total = results.length;
  const passed = results.filter(r => r.status === 'passed').length;
  const failed = results.filter(r => r.status === 'failed').length;
  const skipped = results.filter(r => r.status === 'skipped').length;
  const passRate = total > 0 ? (passed / total) * 100 : 0;
  const totalDuration = results.reduce((sum, r) => sum + (r.durationMs || 0), 0);

  // Hermes 会根据本次页面探索动态生成 caseId；这些 ID 不一定预先存在于用例库。
  // TestResult.caseId 有外键约束，所以写入结果前需要先补齐轻量级 TestCase，避免 SQLite 外键失败导致页面端无结果。
  for (const result of results) {
    try {
      await prisma.testCase.upsert({
        where: { caseId: result.caseId },
        update: {
          module: result.module,
          title: result.caseName,
          priority: result.status === 'failed' ? 'P1' : 'P3',
          caseType: 'Hermes 浏览器测试',
          expectedResult: result.errorMessage || 'Hermes 页面端冒烟检查通过',
          source: 'Hermes 浏览器（AI 探索式）',
        },
        create: {
          caseId: result.caseId,
          module: result.module,
          title: result.caseName,
          priority: result.status === 'failed' ? 'P1' : 'P3',
          caseType: 'Hermes 浏览器测试',
          expectedResult: result.errorMessage || 'Hermes 页面端冒烟检查通过',
          source: 'Hermes 浏览器（AI 探索式）',
        },
      });
    } catch (e) {
      console.error(`Failed to upsert Hermes test case ${result.caseId}:`, e);
    }
  }

  // 写入 TestResult 到数据库
  for (const result of results) {
    try {
      // 检查是否已存在（避免重复写入）
      const existing = await prisma.testResult.findFirst({
        where: { runId, caseId: result.caseId },
      });
      if (!existing) {
        await prisma.testResult.create({
          data: {
            runId,
            caseId: result.caseId,
            caseName: result.caseName,
            module: result.module,
            status: result.status,
            durationMs: result.durationMs,
            errorMessage: result.errorMessage,
            screenshotPath: result.screenshotPath,
          },
        });
      }
    } catch (e) {
      console.error(`Failed to write test result ${result.caseId}:`, e);
    }
  }

  // 更新 TestRun 汇总
  await prisma.testRun.update({
    where: { runId },
    data: {
      status: failed > 0 ? 'failure' : 'success',
      endTime: new Date(),
      durationMs: totalDuration,
      totalCases: total,
      passedCases: passed,
      failedCases: failed,
      passRate,
    },
  });

  console.log(`📊 Test run ${runId} summary: ${total} total, ${passed} passed, ${failed} failed, ${skipped} skipped, ${passRate.toFixed(1)}% pass rate`);
}
