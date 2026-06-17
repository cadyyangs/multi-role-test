import { prisma } from '@/lib/db';
import { linkQualityContractTestCases } from '@/lib/quality-contract-test-cases';

export type QualityAgentId =
    | 'scheduler-agent'
    | 'quality-contract-agent'
    | 'test-case-agent'
    | 'execution-agent';

export type QualityAgentActionId =
    | 'scheduler.route_goal'
    | 'quality_contract.inspect'
    | 'test_case.link_quality_contracts'
    | 'execution.inspect_runs';

export type QualityAgentRisk = 'read' | 'write' | 'run';

export type QualityAgentCapability = {
    id: QualityAgentActionId;
    label: string;
    description: string;
    risk: QualityAgentRisk;
    inputHints: string[];
};

export type QualityAgentDefinition = {
    id: QualityAgentId;
    name: string;
    role: string;
    description: string;
    owns: string[];
    handoffTo: QualityAgentId[];
    capabilities: QualityAgentCapability[];
};

export type QualityAgentTaskInput = {
    agentId?: QualityAgentId;
    action?: QualityAgentActionId;
    goal?: string;
    payload?: Record<string, unknown>;
};

export type QualityAgentDispatchResult = {
    taskId: string;
    agent: QualityAgentDefinition;
    action: QualityAgentActionId;
    status: 'completed';
    summary: string;
    data: unknown;
    nextActions: QualityAgentCapability[];
};

const AGENTS: QualityAgentDefinition[] = [
    {
        id: 'scheduler-agent',
        name: '调度 Agent',
        role: '把自然语言目标路由到合适的质量 Agent',
        description: '负责识别用户意图、推荐下一步动作，并保持跨 Agent 的上下文边界。',
        owns: ['目标识别', '任务分派', '下一步建议'],
        handoffTo: ['quality-contract-agent', 'test-case-agent', 'execution-agent'],
        capabilities: [
            {
                id: 'scheduler.route_goal',
                label: '路由目标',
                description: '根据 goal 推荐最合适的 Agent 和 action，不直接改数据。',
                risk: 'read',
                inputHints: ['goal'],
            },
        ],
    },
    {
        id: 'quality-contract-agent',
        name: '质量契约 Agent',
        role: '维护系统必须满足的质量规则',
        description: '负责质量契约概览、覆盖度检查，以及把契约配置暴露给用例与执行链路。',
        owns: ['QualityContract', '契约状态', '自动化目标配置'],
        handoffTo: ['test-case-agent', 'execution-agent'],
        capabilities: [
            {
                id: 'quality_contract.inspect',
                label: '检查质量契约',
                description: '汇总契约状态、用例覆盖和自动化配置覆盖。',
                risk: 'read',
                inputHints: [],
            },
        ],
    },
    {
        id: 'test-case-agent',
        name: '用例 Agent',
        role: '把质量契约转成可执行测试用例',
        description: '负责匹配已有用例、补齐缺失用例，并同步结构化 automation steps。',
        owns: ['TestCase', '契约用例关联', '结构化 steps'],
        handoffTo: ['execution-agent'],
        capabilities: [
            {
                id: 'test_case.link_quality_contracts',
                label: '补齐契约用例',
                description: '调用契约用例补齐器；默认 dryRun，显式 dryRun=false 才会写库。',
                risk: 'write',
                inputHints: ['contractId?', 'dryRun?', 'generateMissing?', 'maxMatchesPerContract?'],
            },
        ],
    },
    {
        id: 'execution-agent',
        name: '执行 Agent',
        role: '管理测试运行和质量契约验证结果',
        description: '负责查看测试运行健康度，后续可扩展为创建与启动测试运行。',
        owns: ['TestRun', 'TestResult', 'QualityContractExecution'],
        handoffTo: ['quality-contract-agent'],
        capabilities: [
            {
                id: 'execution.inspect_runs',
                label: '检查执行记录',
                description: '汇总最近测试运行、状态分布和契约验证数量。',
                risk: 'read',
                inputHints: ['limit?'],
            },
        ],
    },
];

const ACTION_AGENT: Record<QualityAgentActionId, QualityAgentId> = {
    'scheduler.route_goal': 'scheduler-agent',
    'quality_contract.inspect': 'quality-contract-agent',
    'test_case.link_quality_contracts': 'test-case-agent',
    'execution.inspect_runs': 'execution-agent',
};

export function listQualityAgents(): QualityAgentDefinition[] {
    return AGENTS;
}

export function getQualityAgent(id: QualityAgentId): QualityAgentDefinition | null {
    return AGENTS.find((agent) => agent.id === id) || null;
}

function getCapability(action: QualityAgentActionId): QualityAgentCapability {
    const agent = getQualityAgent(ACTION_AGENT[action]);
    const capability = agent?.capabilities.find((item) => item.id === action);
    if (!capability) {
        throw new Error(`未知 Agent action: ${action}`);
    }
    return capability;
}

function nextCapabilities(agent: QualityAgentDefinition): QualityAgentCapability[] {
    return agent.handoffTo
        .map(getQualityAgent)
        .filter((item): item is QualityAgentDefinition => Boolean(item))
        .flatMap((item) => item.capabilities);
}

function makeTaskId(action: QualityAgentActionId): string {
    const suffix = Math.random().toString(36).slice(2, 8);
    return `${action}:${Date.now()}:${suffix}`;
}

function textIncludes(text: string, patterns: RegExp[]): boolean {
    return patterns.some((pattern) => pattern.test(text));
}

function routeGoal(goal: string) {
    const normalized = goal.trim().toLowerCase();
    let suggestedAction: QualityAgentActionId = 'quality_contract.inspect';
    let confidence = 0.55;
    const reasons: string[] = ['默认从质量契约概览开始，确认当前覆盖面。'];

    if (textIncludes(normalized, [/补齐|关联|生成.*用例|case|test.?case|用例/])) {
        suggestedAction = 'test_case.link_quality_contracts';
        confidence = 0.82;
        reasons.unshift('目标包含用例补齐或契约关联信号。');
    } else if (textIncludes(normalized, [/执行|运行|回归|run|playwright|验证/])) {
        suggestedAction = 'execution.inspect_runs';
        confidence = 0.78;
        reasons.unshift('目标包含测试运行或验证执行信号。');
    } else if (textIncludes(normalized, [/契约|规则|质量|覆盖|配置/])) {
        suggestedAction = 'quality_contract.inspect';
        confidence = 0.8;
        reasons.unshift('目标包含质量契约或覆盖检查信号。');
    }

    const suggestedAgent = getQualityAgent(ACTION_AGENT[suggestedAction]);
    return {
        goal,
        suggestedAgentId: suggestedAgent?.id,
        suggestedAgentName: suggestedAgent?.name,
        suggestedAction,
        confidence,
        reasons,
        executeHint:
            suggestedAction === 'test_case.link_quality_contracts'
                ? '如需真正写库，请再次调用 dispatch 并传 action=test_case.link_quality_contracts、payload.dryRun=false。'
                : '如需执行该建议，请再次调用 dispatch 并传 action。',
    };
}

function parseMethods(raw: string): string[] {
    try {
        const parsed = JSON.parse(raw) as unknown;
        return Array.isArray(parsed)
            ? parsed.map((item) => String(item)).filter(Boolean)
            : [];
    } catch {
        return [];
    }
}

async function inspectQualityContracts() {
    const contracts = await prisma.qualityContract.findMany({
        orderBy: [{ isActive: 'desc' }, { updatedAt: 'desc' }],
        include: {
            _count: {
                select: { testCases: true, executions: true },
            },
        },
    });

    const byStatus = contracts.reduce<Record<string, number>>((acc, item) => {
        acc[item.status] = (acc[item.status] || 0) + 1;
        return acc;
    }, {});
    const withoutCases = contracts.filter((item) => item._count.testCases === 0);
    const withoutAutomationOverride = contracts.filter(
        (item) =>
            !item.automationUiPath &&
            !item.automationApiPath &&
            !item.automationApiMethod &&
            !item.automationUiTextIncludes &&
            !item.automationUiTextExcludes &&
            !item.automationApiExpectStatus &&
            !item.automationApiResponseIncludes &&
            !item.automationCodeRoots
    );
    const methodCoverage = contracts.reduce<Record<string, number>>((acc, item) => {
        for (const method of parseMethods(item.verificationMethods)) {
            acc[method] = (acc[method] || 0) + 1;
        }
        return acc;
    }, {});

    return {
        total: contracts.length,
        byStatus,
        activeCount: contracts.filter((item) => item.isActive).length,
        methodCoverage,
        withoutCases: withoutCases.map((item) => ({
            id: item.id,
            code: item.code,
            title: item.title,
            status: item.status,
        })),
        withoutAutomationOverrideCount: withoutAutomationOverride.length,
        contracts: contracts.map((item) => ({
            id: item.id,
            code: item.code,
            title: item.title,
            module: item.module,
            status: item.status,
            isActive: item.isActive,
            testCaseCount: item._count.testCases,
            executionCount: item._count.executions,
        })),
    };
}

function numberFromPayload(
    payload: Record<string, unknown>,
    key: string,
    fallback: number
): number {
    const value = payload[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

async function linkContractCases(payload: Record<string, unknown>) {
    const contractId =
        typeof payload.contractId === 'string' && payload.contractId.trim()
            ? payload.contractId.trim()
            : undefined;
    const result = await linkQualityContractTestCases({
        contractId,
        dryRun: payload.dryRun !== false,
        generateMissing: payload.generateMissing === true,
        maxMatchesPerContract: numberFromPayload(payload, 'maxMatchesPerContract', 5),
    });
    return {
        dryRun: payload.dryRun !== false,
        ...result,
    };
}

async function inspectRuns(payload: Record<string, unknown>) {
    const limit = Math.max(1, Math.min(numberFromPayload(payload, 'limit', 10), 50));
    const [statusRows, runs] = await Promise.all([
        prisma.testRun.groupBy({
            by: ['status'],
            _count: { status: true },
        }),
        prisma.testRun.findMany({
            orderBy: { startTime: 'desc' },
            take: limit,
            include: {
                _count: {
                    select: { results: true, contractExecutions: true },
                },
            },
        }),
    ]);
    return {
        byStatus: statusRows.reduce<Record<string, number>>((acc, item) => {
            acc[item.status] = item._count.status;
            return acc;
        }, {}),
        recentRuns: runs.map((item) => ({
            runId: item.runId,
            status: item.status,
            platform: item.platform,
            taskName: item.taskName,
            testType: item.testType,
            totalCases: item.totalCases,
            passedCases: item.passedCases,
            failedCases: item.failedCases,
            passRate: item.passRate,
            resultCount: item._count.results,
            contractExecutionCount: item._count.contractExecutions,
            startTime: item.startTime,
            endTime: item.endTime,
        })),
    };
}

function resolveAction(input: QualityAgentTaskInput): QualityAgentActionId {
    if (input.action) {
        return input.action;
    }
    return 'scheduler.route_goal';
}

export async function dispatchQualityAgentTask(
    input: QualityAgentTaskInput
): Promise<QualityAgentDispatchResult> {
    const action = resolveAction(input);
    const expectedAgentId = ACTION_AGENT[action];
    if (input.agentId && input.agentId !== expectedAgentId) {
        throw new Error(`action ${action} 属于 ${expectedAgentId}，不能交给 ${input.agentId}`);
    }
    const agent = getQualityAgent(expectedAgentId);
    if (!agent) {
        throw new Error(`未知 Agent: ${expectedAgentId}`);
    }

    const payload = input.payload || {};
    let data: unknown;
    let summary: string;

    if (action === 'scheduler.route_goal') {
        data = routeGoal(input.goal || '');
        summary = '已完成目标路由建议。';
    } else if (action === 'quality_contract.inspect') {
        data = await inspectQualityContracts();
        summary = '已完成质量契约覆盖检查。';
    } else if (action === 'test_case.link_quality_contracts') {
        data = await linkContractCases(payload);
        summary =
            payload.dryRun === false
                ? '已执行契约用例补齐并写入数据库。'
                : '已完成契约用例补齐预演，未写入数据库。';
    } else if (action === 'execution.inspect_runs') {
        data = await inspectRuns(payload);
        summary = '已完成测试运行健康度检查。';
    } else {
        throw new Error(`暂不支持 action: ${action}`);
    }

    return {
        taskId: makeTaskId(action),
        agent,
        action,
        status: 'completed',
        summary,
        data,
        nextActions: nextCapabilities(agent),
    };
}
