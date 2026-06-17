/**
 * multi-role-test 本机编排：调用 ~/.openclaw/workspace/multi-role-test/scripts/orchestrate.js
 * 与 scripts/run-qa-regression.js 一致，将任务名称/描述写入临时需求文件后执行编排，并解析 results 目录产物写入 TestResult
 * 子进程继承 process.env；OpenClaw 2026+ 无 openclaw run 时可在 .env.local 设置 OPENCLAW_RUN_CMD 供 orchestrate 使用。
 * 配置 GUANGDADA_OPENCLAW_REMOTE_* 时，scripts/openclaw-invoke-role.js 只走远程 HTTP，不执行本机 npx openclaw。
 */

import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PrismaClient } from '@/generated/prisma';
import { taskDescriptionForInference } from '@/lib/task-description';
import { sanitizeRunIdForFilePath } from '@/lib/test-run-id';
import type { TestExecutionConfig, TestResult } from '@/lib/playwright-runner';

const prisma = new PrismaClient();

async function persistOneResult(runId: string, result: TestResult): Promise<void> {
    const existed = await prisma.testCase.findUnique({
        where: { caseId: result.caseId },
    });
    if (!existed) {
        await prisma.testCase.create({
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
    await prisma.testResult.create({
        data: {
            runId,
            caseId: result.caseId,
            caseName: result.caseName,
            module: result.module,
            status: result.status,
            durationMs: result.durationMs,
            errorMessage: result.errorMessage || null,
            screenshotPath: result.screenshotPath || null,
        },
    });
}

/**
 * OpenClaw multi-role-test 工作区根目录（含 scripts/orchestrate.js）
 */
export function getMultiRoleTestWorkspaceDir(): string {
    return (
        process.env.MULTI_ROLE_TEST_DIR?.trim() ||
        path.join(os.homedir(), '.openclaw/workspace/multi-role-test')
    );
}

/**
 * 从 summary JSON 读取 multiRoleTargetUrl（供重试等场景）
 */
export function extractMultiRoleTargetUrlFromSummary(
    summaryJson: string | null | undefined,
): string | null {
    if (!summaryJson?.trim()) {
        return null;
    }
    try {
        const s = JSON.parse(summaryJson) as { multiRoleTargetUrl?: unknown };
        if (typeof s.multiRoleTargetUrl === 'string' && s.multiRoleTargetUrl.trim()) {
            return s.multiRoleTargetUrl.trim();
        }
    } catch {
        /* ignore */
    }
    return null;
}

function parseResultsFromDir(resultsDir: string): TestResult[] {
    const out: TestResult[] = [];
    try {
        const uiFile = path.join(resultsDir, 'test-results.json');
        if (fs.existsSync(uiFile)) {
            const raw = JSON.parse(fs.readFileSync(uiFile, 'utf-8')) as {
                tests?: Array<{
                    testId?: string;
                    title?: string;
                    status?: string;
                    duration?: number;
                    error?: { message?: string };
                }>;
            };
            if (raw.tests && Array.isArray(raw.tests)) {
                raw.tests.forEach((test) => {
                    out.push({
                        caseId: test.testId || `UI-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                        caseName: test.title || 'UI test',
                        module: 'UI',
                        status: test.status === 'passed' ? 'passed' : 'failed',
                        durationMs: test.duration ?? 0,
                        errorMessage: test.error?.message,
                    });
                });
            }
        }
        const apiFile = path.join(resultsDir, 'api-test-results.json');
        if (fs.existsSync(apiFile)) {
            const raw = JSON.parse(fs.readFileSync(apiFile, 'utf-8')) as {
                tests?: Array<{
                    testId?: string;
                    title?: string;
                    status?: string;
                    duration?: number;
                    error?: { message?: string };
                }>;
            };
            if (raw.tests && Array.isArray(raw.tests)) {
                raw.tests.forEach((test) => {
                    out.push({
                        caseId: test.testId || `API-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                        caseName: test.title || 'API test',
                        module: 'API',
                        status: test.status === 'passed' ? 'passed' : 'failed',
                        durationMs: test.duration ?? 0,
                        errorMessage: test.error?.message,
                    });
                });
            }
        }
    } catch (e) {
        console.error('[multi-role-test] 解析 results 失败:', e);
    }
    return out;
}

async function persistParsedResults(runId: string, resultsDir: string): Promise<TestResult[]> {
    const parsed = parseResultsFromDir(resultsDir);
    const results: TestResult[] = [];
    for (const r of parsed) {
        results.push(r);
        await persistOneResult(runId, r);
    }
    return results;
}

function tailText(value: unknown, maxLength = 4000): string {
    if (!value) return '';
    const text = Buffer.isBuffer(value) ? value.toString('utf8') : String(value);
    return text.length > maxLength ? text.slice(-maxLength) : text;
}

function prepareOrchestrateScriptForNode(orchestrateScript: string, reqDir: string): string {
    let raw = fs.readFileSync(orchestrateScript, 'utf8');
    if (raw.charCodeAt(0) === 0xfeff) {
        raw = raw.slice(1);
    }
    const firstLineEnd = raw.indexOf('\n');
    const firstLine = firstLineEnd >= 0 ? raw.slice(0, firstLineEnd) : raw;
    if (firstLine.startsWith('#!') || !firstLine.includes('#!')) {
        return orchestrateScript;
    }

    const shebangIndex = firstLine.indexOf('#!');
    const fixed = raw.slice(shebangIndex);
    const sanitizedScript = path.join(reqDir, 'orchestrate.sanitized.js');
    fs.writeFileSync(sanitizedScript, fixed, 'utf8');
    console.warn(
        `[multi-role-test] 检测到编排脚本首行被污染，已使用临时修正版：${sanitizedScript}`,
    );
    return sanitizedScript;
}

function clearPreviousResultFiles(workDir: string): void {
    [
        path.join(workDir, 'test-results.json'),
        path.join(workDir, 'api-test-results.json'),
        path.join(workDir, 'results', 'test-results.json'),
        path.join(workDir, 'results', 'api-test-results.json'),
    ].forEach((file) => {
        try {
            if (fs.existsSync(file)) {
                fs.rmSync(file);
            }
        } catch (error) {
            console.warn(`[multi-role-test] 清理旧结果失败：${file}`, error);
        }
    });
}

/**
 * 执行 multi-role-test 编排脚本，落库各条 TestResult 并返回
 */
export async function executeMultiRoleOrchestrator(
    config: TestExecutionConfig,
): Promise<TestResult[]> {
    const workDir = getMultiRoleTestWorkspaceDir();
    const orchestrateScript = path.join(workDir, 'scripts', 'orchestrate.js');
    if (!fs.existsSync(orchestrateScript)) {
        throw new Error(
            `未找到 multi-role-test 编排脚本：${orchestrateScript}。请安装 OpenClaw workspace 或设置环境变量 MULTI_ROLE_TEST_DIR`,
        );
    }

    /** runId 形如「2026-03-31 17:35:28」含空格/冒号，必须用与截图路径相同规则净化，否则临时路径与 shell 传参易失败 */
    const safeRunId = sanitizeRunIdForFilePath(config.runId);
    const reqDir = path.join(os.tmpdir(), 'quality-hub-multi-role', safeRunId);
    fs.mkdirSync(reqDir, { recursive: true });
    const reqPath = path.join(reqDir, 'requirement.md');
    const plain = taskDescriptionForInference(config.taskDescription || '');
    const parts = [
        `# QA 工作室任务 ${config.runId}`,
        '',
        '## 平台',
        config.platform || '未指定',
        '',
        '## 任务名称',
        config.taskName || '（未填）',
        '',
        '## 任务说明',
        plain || '（空）',
        '',
    ];
    if (config.multiRoleTargetUrl?.trim()) {
        parts.push('## 测试目标 URL', config.multiRoleTargetUrl.trim(), '');
    }
    fs.writeFileSync(reqPath, parts.join('\n'), 'utf8');

    const envMap: Record<string, string> = {
        dev: 'dev',
        test: 'dev',
        stage: 'stage',
        staging: 'stage',
        pro: 'pro',
        prod: 'pro',
    };
    const envArg =
        envMap[(config.environment || 'dev').toLowerCase()] || config.environment || 'dev';
    const types = process.env.MULTI_ROLE_ORCHESTRATE_TEST_TYPES?.trim() || 'ui';
    const executableScript = prepareOrchestrateScriptForNode(orchestrateScript, reqDir);
    const argv = [executableScript, '-r', reqPath, '-e', envArg, '-t', types];
    clearPreviousResultFiles(workDir);

    console.log(`🎭 multi-role-test 编排（OpenClaw）`);
    console.log(`   node ${argv.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
    console.log(`   工作目录：${workDir}`);

    try {
        const output = execFileSync(process.execPath, argv, {
            cwd: workDir,
            encoding: 'utf8',
            maxBuffer: Number(process.env.MULTI_ROLE_ORCHESTRATE_MAX_BUFFER) || 20 * 1024 * 1024,
            stdio: ['ignore', 'pipe', 'pipe'],
            timeout: Number(process.env.MULTI_ROLE_ORCHESTRATE_TIMEOUT_MS) || 600000,
            env: {
                ...process.env,
                HOME: process.env.HOME || os.homedir(),
                MULTI_ROLE_STAGE3_RUNNER: process.env.MULTI_ROLE_STAGE3_RUNNER || 'shell',
            },
        });
        if (output?.trim()) {
            console.log(output);
        }
    } catch (e) {
        const base = e instanceof Error ? e.message : String(e);
        const err = e as NodeJS.ErrnoException & {
            stderr?: Buffer | string;
            stdout?: Buffer | string;
            status?: number;
        };
        const stderr = tailText(err.stderr);
        const stdout = tailText(err.stdout);
        const extra = [
            err.status != null ? `exitCode: ${err.status}` : '',
            stdout ? `stdout:\n${stdout}` : '',
            stderr ? `stderr:\n${stderr}` : '',
        ].filter(Boolean).join('\n');

        const recovered = await persistParsedResults(config.runId, path.join(workDir, 'results'));
        if (recovered.length > 0) {
            console.warn(
                `[multi-role-test] 编排退出码非 0，但已解析到 ${recovered.length} 条测试结果，继续按结果落库。`,
            );
            return recovered;
        }

        throw new Error(`multi-role-test 编排进程失败：${base}${extra ? `\n${extra}` : ''}`);
    }

    const resultsDir = path.join(workDir, 'results');
    const results = await persistParsedResults(config.runId, resultsDir);

    if (results.length === 0) {
        const fallback: TestResult = {
            caseId: 'MULTI-ROLE-NO-RESULTS',
            caseName: 'multi-role-test 未在 results 目录解析到测试结果',
            module: 'multi-role-test',
            status: 'failed',
            durationMs: 0,
            errorMessage: `请确认 ${resultsDir} 下存在 orchestrate 输出的 test-results.json 或 api-test-results.json`,
        };
        results.push(fallback);
        await persistOneResult(config.runId, fallback);
    }

    return results;
}
