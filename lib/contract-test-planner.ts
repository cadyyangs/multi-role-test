import { prisma } from '@/lib/db';
import { taskDescriptionForInference } from '@/lib/task-description';
import { isMultiRoleTestType } from '@/lib/test-run-options';

type ContractCandidate = {
    id: string;
    code: string;
    title: string;
    module: string;
    level: string;
    score: number;
    reasons: string[];
    caseIds: string[];
};

export type ContractDrivenPlan = {
    selectedCaseIds?: string[];
    caseSource: 'library' | 'builtin';
    summary: {
        planner: 'contract_driven_v1';
        mode: 'explicit_cases' | 'requirement_linked_cases' | 'contract_linked_cases' | 'fallback_builtin' | 'multi_role_passthrough';
        plannedContracts: ContractCandidate[];
        selectedCaseIds: string[];
        note?: string;
        requirementId?: string;
    };
};

function tokenize(input: string): string[] {
    return input
        .toLowerCase()
        .split(/[\s,.;:|/\\()[\]{}<>@#$%^&*+='"?!~`\n\r\t-]+/)
        .map((item) => item.trim())
        .filter((item) => item.length >= 2);
}

function uniq<T>(items: T[]): T[] {
    return Array.from(new Set(items));
}

function isMeaningfulTerm(token: string): boolean {
    return token.length >= 3 || /[\u4e00-\u9fff]/.test(token);
}

function scoreTextMatch(tokens: string[], context: string): { score: number; hits: string[] } {
    const normalized = context.toLowerCase();
    const hits = uniq(tokens.filter(isMeaningfulTerm).filter((token) => normalized.includes(token)));
    return {
        score: hits.length,
        hits,
    };
}

function priorityRank(priority: string | null | undefined): number {
    if (priority === 'P0') return 0;
    if (priority === 'P1') return 1;
    if (priority === 'P2') return 2;
    if (priority === 'P3') return 3;
    return 9;
}

type PlannedCaseLike = {
    caseId: string;
    title: string;
    module: string;
    caseType: string;
    steps?: string | null;
};

function automationTypeFromSteps(steps: string | null | undefined): string | null {
    if (!steps?.trim()) return null;
    try {
        const parsed = JSON.parse(steps) as Record<string, unknown>;
        const raw =
            parsed.automation && typeof parsed.automation === 'object' && !Array.isArray(parsed.automation)
                ? parsed.automation as Record<string, unknown>
                : parsed;
        return typeof raw.type === 'string' ? raw.type.trim().toLowerCase() : null;
    } catch {
        return null;
    }
}

function isApiCase(testCase: PlannedCaseLike): boolean {
    const automationType = automationTypeFromSteps(testCase.steps);
    if (automationType === 'api') return true;
    if (automationType === 'ui') return false;
    const text = `${testCase.caseId}\n${testCase.module}\n${testCase.caseType}\n${testCase.title}`.toLowerCase();
    return /(^|[-_\s])api($|[-_\s])/.test(text) || /接口/.test(text);
}

function isEligibleForTestType(testCase: PlannedCaseLike, testType: string): boolean {
    if (testType === 'all') return true;
    if (testType === 'api') return isApiCase(testCase);
    if (testType === 'ui') return !isApiCase(testCase);
    return true;
}

export async function planContractDrivenTestRun(input: {
    requirementId?: string | null;
    platform: string | null;
    taskName: string | null;
    taskDescription: string | null;
    testType: string;
    explicitCaseIds?: string[];
}): Promise<ContractDrivenPlan> {
    const explicitCaseIds = uniq((input.explicitCaseIds || []).filter(Boolean));
    if (explicitCaseIds.length > 0) {
        const explicitCases = await prisma.testCase.findMany({
            where: { caseId: { in: explicitCaseIds } },
            include: {
                qualityContract: {
                    select: { id: true, code: true, title: true, module: true, level: true },
                },
            },
        });
        const byContract = new Map<string, ContractCandidate>();
        for (const item of explicitCases) {
            if (!item.qualityContract) continue;
            const contract = item.qualityContract;
            const existing = byContract.get(contract.id);
            if (existing) {
                existing.caseIds.push(item.caseId);
                continue;
            }
            byContract.set(contract.id, {
                id: contract.id,
                code: contract.code,
                title: contract.title,
                module: contract.module,
                level: contract.level,
                score: 100,
                reasons: ['显式选择的用例已关联该契约'],
                caseIds: [item.caseId],
            });
        }
        return {
            selectedCaseIds: explicitCaseIds,
            caseSource: 'library',
            summary: {
                planner: 'contract_driven_v1',
                mode: 'explicit_cases',
                plannedContracts: Array.from(byContract.values()),
                selectedCaseIds: explicitCaseIds,
                ...(input.requirementId ? { requirementId: input.requirementId } : {}),
            },
        };
    }

    if (isMultiRoleTestType(input.testType)) {
        return {
            caseSource: 'builtin',
            summary: {
                planner: 'contract_driven_v1',
                mode: 'multi_role_passthrough',
                plannedContracts: [],
                selectedCaseIds: [],
                note: 'multi-role-test 由外部编排器生成/执行用例，quality-hub 仅在执行后按契约聚合结果。',
                ...(input.requirementId ? { requirementId: input.requirementId } : {}),
            },
        };
    }

    if (input.requirementId) {
        const requirementCases = await prisma.testCase.findMany({
            where: { requirementId: input.requirementId },
            include: {
                qualityContract: {
                    select: { id: true, code: true, title: true, module: true, level: true },
                },
            },
            orderBy: [{ priority: 'asc' }, { updatedAt: 'desc' }],
            take: 80,
        });
        const eligibleRequirementCases = requirementCases.filter((item) =>
            isEligibleForTestType(item, input.testType)
        );
        const selectedCaseIds = eligibleRequirementCases
            .slice()
            .sort((a, b) => {
                const rankDiff = priorityRank(a.priority) - priorityRank(b.priority);
                if (rankDiff !== 0) return rankDiff;
                return b.updatedAt.getTime() - a.updatedAt.getTime();
            })
            .map((item) => item.caseId)
            .slice(0, 50);

        if (selectedCaseIds.length > 0) {
            const byContract = new Map<string, ContractCandidate>();
            for (const item of eligibleRequirementCases) {
                if (!item.qualityContract) continue;
                const contract = item.qualityContract;
                const existing = byContract.get(contract.id);
                if (existing) {
                    existing.caseIds.push(item.caseId);
                    continue;
                }
                byContract.set(contract.id, {
                    id: contract.id,
                    code: contract.code,
                    title: contract.title,
                    module: contract.module,
                    level: contract.level,
                    score: 100,
                    reasons: ['需求生成/关联用例命中该契约'],
                    caseIds: [item.caseId],
                });
            }

            return {
                selectedCaseIds,
                caseSource: 'library',
                summary: {
                    planner: 'contract_driven_v1',
                    mode: 'requirement_linked_cases',
                    plannedContracts: Array.from(byContract.values()),
                    selectedCaseIds,
                    requirementId: input.requirementId,
                    note: input.testType === 'api'
                        ? '已优先执行该需求下生成或关联的 API 库内用例。'
                        : input.testType === 'ui'
                            ? '已优先执行该需求下生成或关联的 UI 库内用例。'
                            : '已优先执行该需求下生成或关联的库内用例。',
                },
            };
        }
    }

    const taskText = taskDescriptionForInference(input.taskDescription || '');
    const context = [input.platform || '', input.taskName || '', taskText, input.testType || '']
        .join('\n')
        .toLowerCase();

    const contracts = await prisma.qualityContract.findMany({
        where: {
            ...(input.requirementId ? { requirementId: input.requirementId } : {}),
            isActive: true,
            status: { in: ['active', 'reviewing', 'draft'] },
        },
        include: {
            testCases: {
                select: {
                    caseId: true,
                    title: true,
                    module: true,
                    priority: true,
                    caseType: true,
                    steps: true,
                    updatedAt: true,
                },
            },
        },
        take: 500,
        orderBy: [{ level: 'asc' }, { updatedAt: 'desc' }],
    });

    const candidates = contracts
        .map((contract) => {
            const reasons: string[] = [];
            let score = 0;
            const moduleMatch = scoreTextMatch(tokenize(contract.module), context);
            if (moduleMatch.score > 0) {
                score += 8 + moduleMatch.score * 2;
                reasons.push(`模块命中 ${moduleMatch.hits.join('、')}`);
            }
            const titleMatch = scoreTextMatch(tokenize(contract.title), context);
            if (titleMatch.score > 0) {
                score += 4 + titleMatch.score;
                reasons.push(`标题命中 ${titleMatch.hits.join('、')}`);
            }
            const ruleMatch = scoreTextMatch(tokenize(contract.rule).slice(0, 12), context);
            if (ruleMatch.score > 0) {
                score += ruleMatch.score;
                reasons.push(`规则关键词命中 ${ruleMatch.hits.join('、')}`);
            }
            if (contract.source) {
                const sourceMatch = scoreTextMatch(tokenize(contract.source), context);
                if (sourceMatch.score > 0) {
                    score += 2;
                    reasons.push(`来源命中 ${sourceMatch.hits.join('、')}`);
                }
            }
            if (input.platform && `${contract.module}\n${contract.rule}`.toLowerCase().includes(input.platform.toLowerCase())) {
                score += 3;
                reasons.push(`平台 ${input.platform} 命中`);
            }
            if (contract.testCases.length > 0) {
                score += 2;
                reasons.push(`已关联 ${contract.testCases.length} 条用例`);
            }
            if (contract.level === 'P0') score += 3;
            if (contract.level === 'P1') score += 1;

            return {
                contract,
                score,
                reasons,
            };
        })
        .filter((item) => item.score >= 4 && item.contract.testCases.length > 0)
        .map((item) => ({
            ...item,
            contract: {
                ...item.contract,
                testCases: item.contract.testCases.filter((testCase) =>
                    isEligibleForTestType(testCase, input.testType)
                ),
            },
        }))
        .filter((item) => item.contract.testCases.length > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 8);

    const caseIds = uniq(
        candidates.flatMap((candidate) =>
            candidate.contract.testCases
                .slice()
                .sort((a, b) => {
                    const rankDiff = priorityRank(a.priority) - priorityRank(b.priority);
                    if (rankDiff !== 0) return rankDiff;
                    return b.updatedAt.getTime() - a.updatedAt.getTime();
                })
                .map((item) => item.caseId),
        ),
    ).slice(0, 50);

    const plannedContracts: ContractCandidate[] = candidates.map((candidate) => ({
        id: candidate.contract.id,
        code: candidate.contract.code,
        title: candidate.contract.title,
        module: candidate.contract.module,
        level: candidate.contract.level,
        score: candidate.score,
        reasons: candidate.reasons,
        caseIds: candidate.contract.testCases.map((item) => item.caseId),
    }));

    if (caseIds.length > 0) {
        return {
            selectedCaseIds: caseIds,
            caseSource: 'library',
            summary: {
                planner: 'contract_driven_v1',
                mode: 'contract_linked_cases',
                plannedContracts,
                selectedCaseIds: caseIds,
                ...(input.requirementId ? { requirementId: input.requirementId } : {}),
            },
        };
    }

    return {
        caseSource: 'builtin',
        summary: {
            planner: 'contract_driven_v1',
            mode: 'fallback_builtin',
            plannedContracts,
            selectedCaseIds: [],
            note: '未命中已关联用例的质量契约，沿用原内置用例匹配策略。',
            ...(input.requirementId ? { requirementId: input.requirementId } : {}),
        },
    };
}
