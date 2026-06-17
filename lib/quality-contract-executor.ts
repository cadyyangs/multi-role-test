import { PrismaClient } from '@/generated/prisma';
import { taskDescriptionForInference } from '@/lib/task-description';
import * as fs from 'fs';
import * as path from 'path';

const prisma = new PrismaClient();
const CODE_SEARCH_DIRS = ['app', 'lib'];
const MAX_CODE_FILE_SCAN = 240;
const MAX_FILE_BYTES = 200 * 1024;
const MAX_CODE_SNIPPETS = 8;

const CODE_STOP_TERMS = new Set([
    '必须',
    '不得',
    '正确',
    '正常',
    '支持',
    '页面',
    '商家',
    '商品',
    '数据',
    '任务',
    '生成',
    '结果',
    '状态',
    '功能',
    '操作',
    '系统',
    '接口',
    '测试',
    '验证',
]);

async function loadRunForExecution(runId: string) {
    return prisma.testRun.findUnique({
        where: { runId },
        include: {
            results: {
                orderBy: { createdAt: 'asc' },
                include: {
                    testCase: {
                        include: {
                            qualityContract: {
                                select: {
                                    id: true,
                                    code: true,
                                    title: true,
                                    module: true,
                                    level: true,
                                },
                            },
                        },
                    },
                },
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
    const normalized = input.toLowerCase();
    const asciiTerms = normalized
        .split(/[\s,.;:|/\\()[\]{}<>@#$%^&*+='"?!~`\n\r\t-]+/)
        .map((item) => item.trim())
        .filter((item) => item.length >= 2);
    const cjkTerms: string[] = [];
    for (const group of normalized.match(/[\u4e00-\u9fff]+/g) || []) {
        if (group.length >= 2) cjkTerms.push(group);
        for (let size = 2; size <= Math.min(4, group.length); size += 1) {
            for (let index = 0; index <= group.length - size; index += 1) {
                cjkTerms.push(group.slice(index, index + size));
            }
        }
    }
    return uniq([...asciiTerms, ...cjkTerms]).filter(
        (item) => !CODE_STOP_TERMS.has(item) && !/[与和及或的了是为在中下后前可需]/.test(item)
    );
}

function uniq(items: string[]): string[] {
    return Array.from(new Set(items));
}

function isMeaningfulTerm(token: string): boolean {
    return token.length >= 3 || /[\u4e00-\u9fff]/.test(token);
}

function findContextHits(tokens: string[], contextText: string, keywords: Set<string>): string[] {
    const normalizedContext = contextText.toLowerCase();
    return tokens
        .filter(isMeaningfulTerm)
        .filter((token) => {
            if (keywords.has(token)) return true;
            return normalizedContext.includes(token);
        });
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

function plannedContractIdsFromSummary(raw: string | null | undefined): string[] {
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw) as { contractPlanner?: unknown };
        const planner = parsed.contractPlanner;
        if (!planner || typeof planner !== 'object') return [];
        const obj = planner as Record<string, unknown>;
        const mode = String(obj.mode || '');
        if (!['explicit_cases', 'contract_linked_cases'].includes(mode)) {
            return [];
        }
        if (!Array.isArray(obj.plannedContracts)) return [];
        return uniq(
            obj.plannedContracts
                .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
                .map((item) => String(item.id || '').trim())
                .filter(Boolean)
        );
    } catch {
        return [];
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
    const linkedResultCount = run.results.filter(
        (result) => result.testCase?.qualityContractId === contract.id
    ).length;
    if (linkedResultCount > 0) {
        score += 20 + Math.min(linkedResultCount, 5);
        reasons.push(`关联用例命中 ${linkedResultCount} 条`);
    }

    const moduleHits = findContextHits(moduleTokens, context.fullText, context.keywords);
    if (moduleHits.length > 0) {
        score += 4 + Math.min(moduleHits.length, 3) * 2;
        reasons.push(`模块命中 ${moduleHits.join('、')}`);
    }

    const titleHits = findContextHits(titleTokens, context.fullText, context.keywords);
    if (titleHits.length > 0) {
        score += Math.min(titleHits.length, 3) * 2;
        reasons.push(`标题命中 ${titleHits.join('、')}`);
    }

    const ruleHits = findContextHits(importantRuleTokens, context.fullText, context.keywords);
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

function parseSearchRootsFromEnv(): string[] {
    return [
        process.env.QUALITY_CONTRACT_CODE_ROOTS || '',
        process.env.GUANGDADA_CODEBASE_ROOTS || '',
    ]
        .join(',')
        .split(/[,;\n]/)
        .map((item) => item.trim())
        .filter(Boolean);
}

function normalizeSearchRoot(dir: string): string {
    return path.isAbsolute(dir) ? dir : path.join(process.cwd(), dir);
}

function resolveSearchRoots(extraRoots: string[] = []): string[] {
    const roots = [
        ...CODE_SEARCH_DIRS.map((dir) => path.join(process.cwd(), dir)),
        ...parseSearchRootsFromEnv().map(normalizeSearchRoot),
        ...extraRoots.map(normalizeSearchRoot),
    ];
    return uniq(roots).filter((root) => fs.existsSync(root));
}

type CodeSnippet = {
    file: string;
    line: number;
    tokens: string[];
    snippet: string;
};

type CodeReviewSpec = {
    searchRoots: string[];
    requiredSignals: string[];
};

function scanCodeEvidence(tokens: string[], options?: { searchRoots?: string[] }): {
    files: string[];
    hits: string[];
    snippets: CodeSnippet[];
    score: number;
    searchedRoots: string[];
} {
    const files: string[] = [];
    const roots = resolveSearchRoots(options?.searchRoots || []);
    for (const dir of roots) {
        findFilesRecursively(dir, files);
        if (files.length >= MAX_CODE_FILE_SCAN) break;
    }

    const hitFiles: string[] = [];
    const hitTokens = new Set<string>();
    const snippets: CodeSnippet[] = [];
    for (const file of files) {
        try {
            const stat = fs.statSync(file);
            if (stat.size > MAX_FILE_BYTES) continue;
            const rawText = fs.readFileSync(file, 'utf8');
            const text = rawText.toLowerCase();
            const matchedInFile = tokens.filter((token) => token.length >= 2 && text.includes(token));
            if (matchedInFile.length === 0) continue;

            const relativeFile = path.relative(process.cwd(), file);
            hitFiles.push(relativeFile);
            matchedInFile.forEach((token) => hitTokens.add(token));

            if (snippets.length < MAX_CODE_SNIPPETS) {
                const lines = rawText.split(/\r?\n/);
                for (let index = 0; index < lines.length && snippets.length < MAX_CODE_SNIPPETS; index += 1) {
                    const lineText = lines[index];
                    const normalizedLine = lineText.toLowerCase();
                    const matchedInLine = matchedInFile
                        .filter((token) => normalizedLine.includes(token))
                        .sort((a, b) => b.length - a.length)
                        .slice(0, 6);
                    if (matchedInLine.length === 0) continue;
                    snippets.push({
                        file: relativeFile,
                        line: index + 1,
                        tokens: matchedInLine,
                        snippet: lineText.trim().slice(0, 260),
                    });
                }
            }
        } catch {
            continue;
        }
    }

    const uniqueFiles = uniq(hitFiles);
    const uniqueHits = Array.from(hitTokens);
    return {
        files: uniqueFiles.slice(0, 8),
        hits: uniqueHits.slice(0, 16),
        snippets,
        score: uniqueFiles.length * 3 + uniqueHits.length + snippets.length,
        searchedRoots: roots.map((root) => path.relative(process.cwd(), root) || '.'),
    };
}

function isCodeReviewLikeResult(item: NonNullable<RunWithResults>['results'][number]) {
    return (
        item.caseId.toUpperCase().includes('-CODE-') ||
        item.module.toLowerCase().includes('code') ||
        item.testCase?.caseType?.includes('代码')
    );
}

function parseStringList(value: unknown): string[] {
    if (Array.isArray(value)) {
        return value.map((item) => String(item).trim()).filter(Boolean);
    }
    if (typeof value === 'string' && value.trim()) {
        return value
            .split(/[,;\n]/)
            .map((item) => item.trim())
            .filter(Boolean);
    }
    return [];
}

function parseCodeReviewSpecFromSteps(steps: string | null | undefined): CodeReviewSpec | null {
    if (!steps?.trim()) return null;
    try {
        const parsed = JSON.parse(steps) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
        const obj = parsed as Record<string, unknown>;
        const automation =
            obj.automation && typeof obj.automation === 'object' && !Array.isArray(obj.automation)
                ? (obj.automation as Record<string, unknown>)
                : obj;
        const type = typeof automation.type === 'string' ? automation.type.trim().toLowerCase() : '';
        if (type !== 'code_review') return null;
        return {
            searchRoots: parseStringList(automation.searchRoots),
            requiredSignals: parseStringList(automation.requiredSignals),
        };
    } catch {
        return null;
    }
}

function filterRelevantResults(
    run: NonNullable<RunWithResults>,
    candidate: MatchCandidate
) {
    const linkedResults = run.results.filter(
        (result) => result.testCase?.qualityContractId === candidate.contract.id
    );
    if (linkedResults.length > 0) {
        return linkedResults;
    }

    const tokens = candidate.matchedTokens.length > 0
        ? candidate.matchedTokens
        : uniq(tokenize([candidate.contract.module, candidate.contract.title].join(' ')));
    const contractText = [
        candidate.contract.module,
        candidate.contract.title,
        candidate.contract.rule,
    ]
        .join(' ')
        .toLowerCase();

    return run.results.filter((result) => {
        const haystack = [result.module, result.caseName, result.caseId, result.errorMessage || '']
            .join(' ')
            .toLowerCase();
        const resultTerms = tokenize(haystack).filter(isMeaningfulTerm);
        return (
            tokens.some((token) => haystack.includes(token)) ||
            resultTerms.some((token) => contractText.includes(token))
        );
    });
}

function runUiExecutor(
    run: NonNullable<RunWithResults>,
    candidate: MatchCandidate
): ExecutionOutcome {
    const baseRelevant = filterRelevantResults(run, candidate);
    const linkedRelevant = baseRelevant.filter(
        (item) => item.testCase?.qualityContractId === candidate.contract.id
    );
    const relevant = (linkedRelevant.length > 0 ? linkedRelevant : baseRelevant).filter(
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
    const baseRelevant = filterRelevantResults(run, candidate);
    const linkedRelevant = baseRelevant.filter(
        (item) => item.testCase?.qualityContractId === candidate.contract.id
    );
    const isApiLike = (item: (typeof baseRelevant)[number]) =>
        item.module.toLowerCase().includes('api') ||
        item.caseId.toLowerCase().includes('api') ||
        item.testCase?.caseType?.includes('接口');
    const linkedApiRelevant = linkedRelevant.filter(isApiLike);
    const relevant = linkedApiRelevant.length > 0 ? linkedApiRelevant : baseRelevant.filter(isApiLike);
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
    run: NonNullable<RunWithResults>,
    candidate: MatchCandidate
): ExecutionOutcome {
    const relevant = filterRelevantResults(run, candidate);
    const codeReviewResults = relevant.filter(isCodeReviewLikeResult);
    const codeReviewSpecs = codeReviewResults
        .map((item) => parseCodeReviewSpecFromSteps(item.testCase?.steps))
        .filter((item): item is CodeReviewSpec => Boolean(item));
    const specSignals = codeReviewSpecs.flatMap((spec) => spec.requiredSignals);
    const specTokens = specSignals.flatMap((signal) => [
        signal.toLowerCase(),
        ...tokenize(signal),
    ]);
    const tokens = uniq(
        tokenize([
            candidate.contract.module,
            candidate.contract.title,
            candidate.contract.rule,
            candidate.contract.boundaryHints || '',
        ].join(' '))
            .concat(specTokens)
            .filter((token) => token.length >= 2)
            .sort((a, b) => b.length - a.length)
    ).slice(0, 30);
    const specSearchRoots = uniq(codeReviewSpecs.flatMap((spec) => spec.searchRoots));
    const failed = codeReviewResults.filter((item) => item.status === 'failed');
    if (failed.length > 0) {
        return {
            conclusion: 'fail',
            confidence: 84,
            evidence: `代码走查相关用例命中 ${codeReviewResults.length} 条，其中失败 ${failed.length} 条。`,
            details: {
                executor: 'code_review_v2',
                matchedResultCount: codeReviewResults.length,
                codeReviewSpecCount: codeReviewSpecs.length,
                failedCaseIds: failed.slice(0, 5).map((item) => item.caseId),
                matchedBy: candidate.reasons,
            },
        };
    }

    const codeEvidence = scanCodeEvidence(tokens, { searchRoots: specSearchRoots });

    if (codeEvidence.files.length >= 2 && codeEvidence.hits.length >= 3) {
        return {
            conclusion: 'pass',
            confidence: Math.min(88, 64 + codeEvidence.files.length * 4 + Math.min(codeEvidence.hits.length, 8)),
            evidence: `代码证据命中 ${codeEvidence.files.length} 个文件、${codeEvidence.snippets.length} 处片段：${codeEvidence.files.join('、')}`,
            details: {
                executor: 'code_review_v2',
                fileHits: codeEvidence.files,
                tokenHits: codeEvidence.hits,
                codeSnippets: codeEvidence.snippets,
                searchedRoots: codeEvidence.searchedRoots,
                searchTokens: tokens,
                codeEvidenceScore: codeEvidence.score,
                codeReviewSpecCount: codeReviewSpecs.length,
                matchedBy: candidate.reasons,
            },
        };
    }

    const skipped = codeReviewResults.filter((item) => item.status === 'skipped');
    return {
        conclusion: 'uncertain',
        confidence: codeEvidence.files.length > 0 ? 52 : 42,
        evidence:
            codeEvidence.files.length > 0
                ? `仅命中较弱代码线索（${codeEvidence.files.length} 个文件、${codeEvidence.hits.length} 个关键词），需人工复核。`
                : skipped.length > 0
                  ? '代码走查用例尚未接入自动化，且当前代码目录未定位到足够证据，需人工复核。'
                  : '未在当前代码目录中定位到足够的规则关键词命中，需后续接更精确的代码走查定位。',
        details: {
            executor: 'code_review_v2',
            tokenHits: codeEvidence.hits,
            fileHits: codeEvidence.files,
            codeSnippets: codeEvidence.snippets,
            searchedRoots: codeEvidence.searchedRoots,
            searchTokens: tokens,
            codeEvidenceScore: codeEvidence.score,
            codeReviewSpecCount: codeReviewSpecs.length,
            skippedCaseIds: skipped.slice(0, 5).map((item) => item.caseId),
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

    const linkedContractIds = uniq(
        run.results
            .map((result) => result.testCase?.qualityContractId)
            .filter((id): id is string => Boolean(id))
    );
    const plannedContractIds = plannedContractIdsFromSummary(run.summary);

    const activeContracts = await prisma.qualityContract.findMany({
        where:
            plannedContractIds.length > 0
                ? {
                      id: { in: plannedContractIds },
                      status: { in: ['active', 'reviewing', 'draft'] },
                  }
                : run.requirementId
                  ? {
                        requirementId: run.requirementId,
                        status: { in: ['active', 'reviewing', 'draft'] },
                        OR: [
                            { isActive: true },
                            ...(linkedContractIds.length > 0 ? [{ id: { in: linkedContractIds } }] : []),
                        ],
                    }
                : {
                      status: { in: ['active', 'reviewing', 'draft'] },
                      OR: [
                          { isActive: true },
                          ...(linkedContractIds.length > 0 ? [{ id: { in: linkedContractIds } }] : []),
                      ],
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
