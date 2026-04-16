import { PrismaClient } from '@/generated/prisma';
import { taskDescriptionForInference } from '@/lib/task-description';
import * as fs from 'fs';
import * as path from 'path';

const prisma = new PrismaClient();
const CODE_SEARCH_DIRS = ['app', 'lib'];
const MAX_CODE_FILE_SCAN = 80;
const MAX_FILE_BYTES = 200 * 1024;

async function loadRunForExecution(runId: string) {
    return prisma.testRun.findUnique({
        where: { runId },
        include: {
            results: {
                orderBy: { createdAt: 'asc' },
            },
        },
    });
}

type RunWithResults = Awaited<ReturnType<typeof loadRunForExecution>>;

type ActiveContract = Awaited<
    ReturnType<typeof prisma.qualityContract.findMany>
>[number];

type MatchCandidate = {
    contract: ActiveContract;
    score: number;
    reasons: string[];
    matchedTokens: string[];
};

type ExecutionOutcome = {
    conclusion: 'pass' | 'fail' | 'uncertain' | 'error';
    confidence: number;
    evidence: string;
    details: Record<string, unknown>;
};

function tokenize(input: string): string[] {
    return input
        .toLowerCase()
        .split(/[\s,.;:|/\\()[\]{}<>@#$%^&*+='"?!~`\n\r\t-]+/)
        .map((item) => item.trim())
        .filter((item) => item.length >= 2);
}

function uniq(items: string[]): string[] {
    return Array.from(new Set(items));
}

function parseMethods(raw: string): string[] {
    try {
        const arr = JSON.parse(raw) as unknown;
        if (!Array.isArray(arr)) return ['code_review'];
        const methods = arr
            .map((item) => String(item).trim())
            .filter((item) => ['code_review', 'api_test', 'ui_test'].includes(item));
        return methods.length > 0 ? methods : ['code_review'];
    } catch {
        return ['code_review'];
    }
}

function buildRunContext(run: NonNullable<RunWithResults>) {
    const taskText = taskDescriptionForInference(run.taskDescription || '');
    const resultModules = run.results.map((item) => item.module).join(' ');
    const resultNames = run.results.map((item) => item.caseName).join(' ');
    const resultIds = run.results.map((item) => item.caseId).join(' ');

    const fullText = [
        run.platform || '',
        run.taskName || '',
        taskText,
        resultModules,
        resultNames,
        resultIds,
        run.testType || '',
        run.environment || '',
    ].join(' ');

    return {
        fullText,
        keywords: new Set(tokenize(fullText)),
        moduleKeywords: new Set(uniq(tokenize(resultModules))),
        resultTexts: run.results.map((item) =>
            [item.module, item.caseName, item.caseId, item.errorMessage || ''].join(' ')
        ),
    };
}

function scoreContractMatch(
    run: NonNullable<RunWithResults>,
    contract: ActiveContract,
    context: ReturnType<typeof buildRunContext>
): MatchCandidate | null {
    const reasons: string[] = [];
    let score = 0;

    const moduleTokens = uniq(tokenize(contract.module));
    const titleTokens = uniq(tokenize(contract.title));
    const ruleTokens = uniq(tokenize(contract.rule));
    const sourceTokens = uniq(tokenize(contract.source || ''));
    const importantRuleTokens = ruleTokens.filter((item) => item.length >= 3).slice(0, 8);

    const moduleHits = moduleTokens.filter((token) => context.keywords.has(token));
    if (moduleHits.length > 0) {
        score += 4 + Math.min(moduleHits.length, 3) * 2;
        reasons.push(`模块命中 ${moduleHits.join('、')}`);
    }

    const titleHits = titleTokens.filter((token) => context.keywords.has(token));
    if (titleHits.length > 0) {
        score += Math.min(titleHits.length, 3) * 2;
        reasons.push(`标题命中 ${titleHits.join('、')}`);
    }

    const ruleHits = importantRuleTokens.filter((token) => context.keywords.has(token));
    if (ruleHits.length > 0) {
        score += Math.min(ruleHits.length, 2) * 2;
        reasons.push(`规则关键词命中 ${ruleHits.join('、')}`);
    }

    const sourceHits = sourceTokens.filter((token) => context.keywords.has(token));
    if (sourceHits.length > 0) {
        score += 2;
        reasons.push(`来源命中 ${sourceHits.join('、')}`);
    }

    if (run.platform && (contract.module.includes(run.platform) || contract.rule.includes(run.platform))) {
        score += 2;
        reasons.push(`平台 ${run.platform} 命中`);
    }

    if (
        context.resultTexts.some((text) =>
            moduleTokens.some((token) => text.toLowerCase().includes(token))
        )
    ) {
        score += 2;
        reasons.push('测试结果文本命中模块词');
    }

    const matchedTokens = uniq([...moduleHits, ...titleHits, ...ruleHits, ...sourceHits]);
    if (score < 4) return null;

    return { contract, score, reasons, matchedTokens };
}

function findFilesRecursively(dir: string, out: string[]) {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            findFilesRecursively(full, out);
            continue;
        }
        if (!/\.(ts|tsx|js|jsx|md)$/.test(entry.name)) continue;
        out.push(full);
        if (out.length >= MAX_CODE_FILE_SCAN) return;
    }
}

function scanCodeEvidence(tokens: string[]): { files: string[]; hits: string[] } {
    const files: string[] = [];
    for (const dir of CODE_SEARCH_DIRS) {
        findFilesRecursively(path.join(process.cwd(), dir), files);
        if (files.length >= MAX_CODE_FILE_SCAN) break;
    }

    const hitFiles: string[] = [];
    const hitTokens = new Set<string>();
    for (const file of files) {
        try {
            const stat = fs.statSync(file);
            if (stat.size > MAX_FILE_BYTES) continue;
            const text = fs.readFileSync(file, 'utf8').toLowerCase();
            const matched = tokens.filter((token) => token.length >= 3 && text.includes(token));
            if (matched.length > 0) {
                hitFiles.push(path.relative(process.cwd(), file));
                matched.forEach((token) => hitTokens.add(token));
            }
        } catch {
            continue;
        }
    }

    return {
        files: hitFiles.slice(0, 5),
        hits: Array.from(hitTokens).slice(0, 8),
    };
}

function filterRelevantResults(
    run: NonNullable<RunWithResults>,
    candidate: MatchCandidate
) {
    const tokens = candidate.matchedTokens.length > 0
        ? candidate.matchedTokens
        : uniq(tokenize([candidate.contract.module, candidate.contract.title].join(' ')));

    return run.results.filter((result) => {
        const haystack = [result.module, result.caseName, result.caseId, result.errorMessage || '']
            .join(' ')
            .toLowerCase();
        return tokens.some((token) => haystack.includes(token));
    });
}

function runUiExecutor(
    run: NonNullable<RunWithResults>,
    candidate: MatchCandidate
): ExecutionOutcome {
    const relevant = filterRelevantResults(run, candidate).filter(
        (item) => item.module.toLowerCase().includes('ui') || item.module !== 'API'
    );
    const failed = relevant.filter((item) => item.status === 'failed');
    const passed = relevant.filter((item) => item.status === 'passed');

    if (failed.length > 0) {
        return {
            conclusion: 'fail',
            confidence: 90,
            evidence: `UI 相关结果命中 ${relevant.length} 条，其中失败 ${failed.length} 条。`,
            details: {
                executor: 'ui_test_v1',
                matchedResultCount: relevant.length,
                failedCaseIds: failed.slice(0, 5).map((item) => item.caseId),
                matchedBy: candidate.reasons,
            },
        };
    }

    if (passed.length > 0) {
        return {
            conclusion: 'pass',
            confidence: 82,
            evidence: `UI 相关结果命中 ${passed.length} 条且全部通过。`,
            details: {
                executor: 'ui_test_v1',
                matchedResultCount: passed.length,
                passedCaseIds: passed.slice(0, 5).map((item) => item.caseId),
                matchedBy: candidate.reasons,
            },
        };
    }

    return {
        conclusion: 'uncertain',
        confidence: 58,
        evidence: '没有找到足够的 UI 结果证据，需后续接真实页面验证。',
        details: {
            executor: 'ui_test_v1',
            matchedBy: candidate.reasons,
        },
    };
}

function runApiExecutor(
    run: NonNullable<RunWithResults>,
    candidate: MatchCandidate
): ExecutionOutcome {
    const relevant = filterRelevantResults(run, candidate).filter(
        (item) =>
            item.module.toLowerCase().includes('api') ||
            item.caseId.toLowerCase().includes('api')
    );
    const failed = relevant.filter((item) => item.status === 'failed');
    const passed = relevant.filter((item) => item.status === 'passed');

    if (failed.length > 0) {
        return {
            conclusion: 'fail',
            confidence: 86,
            evidence: `API 相关结果命中 ${relevant.length} 条，其中失败 ${failed.length} 条。`,
            details: {
                executor: 'api_test_v1',
                matchedResultCount: relevant.length,
                failedCaseIds: failed.slice(0, 5).map((item) => item.caseId),
                matchedBy: candidate.reasons,
            },
        };
    }

    if (passed.length > 0) {
        return {
            conclusion: 'pass',
            confidence: 80,
            evidence: `API 相关结果命中 ${passed.length} 条且全部通过。`,
            details: {
                executor: 'api_test_v1',
                matchedResultCount: passed.length,
                matchedBy: candidate.reasons,
            },
        };
    }

    return {
        conclusion: run.testType === 'api' || run.testType === 'all' ? 'uncertain' : 'uncertain',
        confidence: 54,
        evidence: '当前运行没有明确的 API 结果证据，需后续接独立接口调用验证。',
        details: {
            executor: 'api_test_v1',
            matchedBy: candidate.reasons,
        },
    };
}

function runCodeReviewExecutor(
    _run: NonNullable<RunWithResults>,
    candidate: MatchCandidate
): ExecutionOutcome {
    const tokens = uniq(
        tokenize([candidate.contract.module, candidate.contract.title, candidate.contract.rule].join(' '))
    ).slice(0, 10);
    const codeEvidence = scanCodeEvidence(tokens);

    if (codeEvidence.files.length > 0) {
        return {
            conclusion: 'pass',
            confidence: Math.min(88, 62 + codeEvidence.files.length * 4),
            evidence: `代码扫描命中 ${codeEvidence.files.length} 个文件：${codeEvidence.files.join('、')}`,
            details: {
                executor: 'code_review_v1',
                fileHits: codeEvidence.files,
                tokenHits: codeEvidence.hits,
                matchedBy: candidate.reasons,
            },
        };
    }

    return {
        conclusion: 'uncertain',
        confidence: 45,
        evidence: '未在当前代码目录中定位到明显的规则关键词命中，需后续接更精确的代码走查定位。',
        details: {
            executor: 'code_review_v1',
            tokenHits: tokens,
            matchedBy: candidate.reasons,
        },
    };
}

function executeMethod(
    method: string,
    run: NonNullable<RunWithResults>,
    candidate: MatchCandidate
): ExecutionOutcome {
    if (method === 'ui_test') return runUiExecutor(run, candidate);
    if (method === 'api_test') return runApiExecutor(run, candidate);
    return runCodeReviewExecutor(run, candidate);
}

export async function executeQualityContractsForRun(runId: string): Promise<{
    matchedContracts: number;
    createdExecutions: number;
}> {
    const run = await loadRunForExecution(runId);

    if (!run) {
        return { matchedContracts: 0, createdExecutions: 0 };
    }

    const activeContracts = await prisma.qualityContract.findMany({
        where: {
            isActive: true,
            status: { in: ['active', 'reviewing', 'draft'] },
        },
        orderBy: { updatedAt: 'desc' },
        take: 500,
    });

    const context = buildRunContext(run);
    const matched = activeContracts
        .map((contract) => scoreContractMatch(run, contract, context))
        .filter((item): item is MatchCandidate => Boolean(item))
        .sort((a, b) => b.score - a.score)
        .slice(0, 30);

    await prisma.qualityContractExecution.deleteMany({
        where: { runId },
    });

    const rows = matched.flatMap((candidate) => {
        const methods = parseMethods(candidate.contract.verificationMethods);
        return methods.map((method) => {
            const outcome = executeMethod(method, run, candidate);
            return {
                runId,
                contractId: candidate.contract.id,
                verificationMethod: method,
                conclusion: outcome.conclusion,
                reviewStatus: 'pending',
                reviewNote: null,
                reviewedAt: null,
                confidence: outcome.confidence,
                evidence: outcome.evidence,
                details: JSON.stringify({
                    ...outcome.details,
                    matchScore: candidate.score,
                    matchedTokens: candidate.matchedTokens,
                }),
                durationMs: null,
            };
        });
    });

    if (rows.length > 0) {
        await prisma.qualityContractExecution.createMany({
            data: rows,
        });
    }

    return { matchedContracts: matched.length, createdExecutions: rows.length };
}
