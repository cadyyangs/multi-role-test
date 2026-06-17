import { prisma } from '@/lib/db';

export type ContractRow = {
    id: string;
    code: string;
    title: string;
    module: string;
    level: string;
    rule: string;
    verificationMethods: string;
    boundaryHints: string | null;
    source: string | null;
    automationUiPath?: string | null;
    automationApiPath?: string | null;
    automationApiMethod?: string | null;
    automationUiTextIncludes?: string | null;
    automationUiTextExcludes?: string | null;
    automationApiExpectStatus?: string | null;
    automationApiResponseIncludes?: string | null;
    automationCodeRoots?: string | null;
};

export type QualityContractAutomationConfig = {
    envKeys: {
        uiPath: string;
        apiPath: string;
        apiMethod: string;
        defaultUiPath: string;
        defaultApiPath: string;
        defaultApiMethod: string;
        codeRoots: string;
        uiTextIncludes: string;
        uiTextExcludes: string;
        apiResponseIncludes: string;
        apiExpectStatus: string;
    };
    ui: {
        path: string;
        sourceKey: string | null;
        textIncludes: string[];
        textIncludesSourceKey: string | null;
        textExcludes: string[];
        textExcludesSourceKey: string | null;
    };
    api: {
        path: string;
        method: string;
        pathSourceKey: string | null;
        methodSourceKey: string | null;
        expectStatusBelow: number;
        expectStatus: number[];
        expectStatusSourceKey: string | null;
        responseIncludes: string[];
        responseIncludesSourceKey: string | null;
    };
    codeReview: {
        searchRoots: string[];
        sourceKey: string | null;
    };
};

type TestCaseRow = {
    id: string;
    caseId: string;
    module: string;
    title: string;
    priority: string;
    caseType: string;
    precondition: string | null;
    steps: string | null;
    testData: string | null;
    expectedResult: string | null;
    platformNote: string | null;
    qualityContractId: string | null;
    source: string | null;
};

export type ContractCaseLinkResult = {
    contract: {
        id: string;
        code: string;
        title: string;
    };
    matched: Array<{
        caseId: string;
        title: string;
        score: number;
        reasons: string[];
    }>;
    generated: Array<{
        caseId: string;
        title: string;
        method: string;
    }>;
    normalized: Array<{
        caseId: string;
        title: string;
        method: string;
        reasons: string[];
    }>;
};

const METHOD_LABELS: Record<string, string> = {
    ui_test: 'UI 验证',
    api_test: '接口验证',
    code_review: '代码走查',
};

const METHOD_SEGMENTS: Record<string, string> = {
    ui_test: 'UI',
    api_test: 'API',
    code_review: 'CODE',
};

const STOP_TERMS = new Set([
    '测试',
    '验证',
    '功能',
    '正确',
    '正常',
    '支持',
    '必须',
    '不得',
    '页面',
    '商品',
    '素材',
    '商家',
    '店铺',
    '生成',
    '操作',
    '结果',
    '任务',
    '状态',
    '记录',
    '数据',
    '输入',
    '校验',
    '点击',
    '系统',
]);

function uniq<T>(items: T[]): T[] {
    return Array.from(new Set(items));
}

function parseMethods(raw: string): string[] {
    try {
        const arr = JSON.parse(raw) as unknown;
        if (!Array.isArray(arr)) return ['ui_test'];
        const methods = arr
            .map((item) => String(item).trim())
            .filter((item) => ['ui_test', 'api_test', 'code_review'].includes(item));
        return methods.length > 0 ? methods : ['ui_test'];
    } catch {
        return ['ui_test'];
    }
}

function cjkNgrams(text: string): string[] {
    const out: string[] = [];
    const groups = text.match(/[\u4e00-\u9fff]+/g) || [];
    for (const group of groups) {
        if (group.length >= 2) out.push(group);
        for (let size = 2; size <= Math.min(4, group.length); size += 1) {
            for (let i = 0; i <= group.length - size; i += 1) {
                out.push(group.slice(i, i + size));
            }
        }
    }
    return out;
}

function tokenize(input: string): string[] {
    const normalized = input.toLowerCase();
    const asciiTerms = normalized
        .split(/[\s,.;:|/\\()[\]{}<>@#$%^&*+='"?!~`\n\r\t-]+/)
        .map((item) => item.trim())
        .filter((item) => item.length >= 2);
    return uniq([...asciiTerms, ...cjkNgrams(normalized)]).filter(
        (item) => !STOP_TERMS.has(item) && !/[与和及或的了是为在中下后前可需]/.test(item)
    );
}

function containsTerm(text: string, term: string): boolean {
    return text.toLowerCase().includes(term.toLowerCase());
}

function domainAnchorSatisfied(contract: ContractRow, caseText: string): boolean {
    const contractText = `${contract.module}\n${contract.title}\n${contract.rule}`.toLowerCase();
    if (!/京麦|ai\s*空间|ai空间/.test(contractText)) {
        return true;
    }

    const domainAnchors = ['京麦', '空间', 'ai空间', '京麦ai'];
    if (domainAnchors.some((term) => containsTerm(caseText, term))) {
        return true;
    }

    if (/入口|首页/.test(contractText) && containsTerm(caseText, '首页')) {
        return true;
    }

    return containsTerm(caseText, contract.code);
}

function scoreCaseForContract(contract: ContractRow, testCase: TestCaseRow) {
    const caseText = [
        testCase.caseId,
        testCase.module,
        testCase.title,
        testCase.caseType,
        testCase.steps || '',
        testCase.testData || '',
        testCase.expectedResult || '',
        testCase.platformNote || '',
    ]
        .join('\n')
        .toLowerCase();

    if (!domainAnchorSatisfied(contract, caseText)) {
        return null;
    }

    const groups = [
        { label: '模块', weight: 5, terms: tokenize(contract.module) },
        { label: '标题', weight: 4, terms: tokenize(contract.title) },
        { label: '规则', weight: 2, terms: tokenize(contract.rule).slice(0, 30) },
        { label: '来源', weight: 2, terms: tokenize(contract.source || '') },
    ];

    let score = 0;
    const reasons: string[] = [];
    const hitTerms: string[] = [];

    if (containsTerm(caseText, contract.code)) {
        score += 50;
        reasons.push(`契约编号命中 ${contract.code}`);
        hitTerms.push(contract.code.toLowerCase());
    }

    for (const group of groups) {
        const hits = uniq(group.terms.filter((term) => containsTerm(caseText, term))).slice(0, 8);
        if (hits.length === 0) continue;
        score += hits.length * group.weight;
        hitTerms.push(...hits);
        reasons.push(`${group.label}命中 ${hits.join('、')}`);
    }

    if (testCase.module === contract.module) {
        score += 8;
        reasons.push('模块完全一致');
    }

    const distinctHits = uniq(hitTerms);
    const hasStrongHit =
        distinctHits.some((term) => term.length >= 3) ||
        distinctHits.includes('首页') ||
        containsTerm(caseText, contract.code);

    if (!hasStrongHit) {
        return null;
    }

    return { score, reasons };
}

function methodCovered(method: string, linkedCases: TestCaseRow[]): boolean {
    if (method === 'api_test') {
        return linkedCases.some(
            (item) =>
                item.module.toLowerCase() === 'api' ||
                item.caseId.toUpperCase().includes('-API-') ||
                item.caseType.includes('接口')
        );
    }
    if (method === 'code_review') {
        return linkedCases.some(
            (item) =>
                item.caseId.toUpperCase().includes('-CODE-') ||
                item.caseType.includes('代码')
        );
    }
    return linkedCases.some(
        (item) =>
            item.module.toLowerCase() !== 'api' &&
            !item.caseId.toUpperCase().includes('-API-') &&
            !item.caseType.includes('接口') &&
            !item.caseType.includes('代码')
    );
}

function methodForCase(testCase: TestCaseRow): string {
    if (
        testCase.module.toLowerCase() === 'api' ||
        testCase.caseId.toUpperCase().includes('-API-') ||
        testCase.caseType.includes('接口')
    ) {
        return 'api_test';
    }
    if (testCase.caseId.toUpperCase().includes('-CODE-') || testCase.caseType.includes('代码')) {
        return 'code_review';
    }
    return 'ui_test';
}

function defaultAutomationPath(contract: ContractRow): string {
    const text = `${contract.module}\n${contract.title}\n${contract.rule}`;
    if (/历史记录/.test(text)) return '/';
    if (/额度|权益/.test(text)) return '/';
    if (/素材|图片|上传/.test(text)) return '/';
    if (/商品/.test(text)) return '/';
    return '/';
}

function platformNoteForContract(contract: ContractRow): string | null {
    const text = `${contract.module}\n${contract.title}\n${contract.rule}`;
    if (/京麦|京东/.test(text)) return '京东';
    if (/抖音/.test(text)) return '抖音';
    if (/淘宝|天猫/.test(text)) return '淘宝';
    if (/拼多多/.test(text)) return '拼多多';
    if (/快手/.test(text)) return '快手';
    if (/微信/.test(text)) return '微信小店';
    return null;
}

function contractEnvKey(contract: ContractRow, suffix: string): string {
    const code = contract.code
        .trim()
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .toUpperCase();
    return `QUALITY_CONTRACT_${code}_${suffix}`;
}

function normalizeAutomationPath(value: string): string {
    return value.startsWith('http://') || value.startsWith('https://') || value.startsWith('/')
        ? value
        : `/${value}`;
}

function readEnvPathWithSource(...keys: string[]): { value: string; key: string } | null {
    for (const key of keys) {
        const value = process.env[key]?.trim();
        if (value) return { value: normalizeAutomationPath(value), key };
    }
    return null;
}

function readEnvValueWithSource(...keys: string[]): { value: string; key: string } | null {
    for (const key of keys) {
        const value = process.env[key]?.trim();
        if (value) return { value, key };
    }
    return null;
}

function readDbValueWithSource(value: string | null | undefined): { value: string; key: string } | null {
    const trimmed = value?.trim();
    return trimmed ? { value: trimmed, key: '契约配置' } : null;
}

function readPathWithSource(
    dbValue: string | null | undefined,
    ...envKeys: string[]
): { value: string; key: string } | null {
    const dbHit = readDbValueWithSource(dbValue);
    if (dbHit) {
        return { value: normalizeAutomationPath(dbHit.value), key: dbHit.key };
    }
    return readEnvPathWithSource(...envKeys);
}

function readValueWithSource(
    dbValue: string | null | undefined,
    ...envKeys: string[]
): { value: string; key: string } | null {
    return readDbValueWithSource(dbValue) || readEnvValueWithSource(...envKeys);
}

function parseEnvList(raw: string): string[] {
    const value = raw.trim();
    if (!value) return [];
    if (value.startsWith('[')) {
        try {
            const parsed = JSON.parse(value) as unknown;
            if (Array.isArray(parsed)) {
                return uniq(
                    parsed
                        .map((item) => String(item).trim())
                        .filter(Boolean)
                );
            }
        } catch {
            // Fall back to separator parsing below.
        }
    }
    return uniq(
        value
            .split(/[\n;,|]/)
            .map((item) => item.trim())
            .filter(Boolean)
    );
}

function readListWithSource(
    dbValue: string | null | undefined,
    ...keys: string[]
): { value: string[]; key: string } | null {
    const dbHit = readDbValueWithSource(dbValue);
    if (dbHit) {
        const value = parseEnvList(dbHit.value);
        if (value.length > 0) return { value, key: dbHit.key };
    }
    for (const key of keys) {
        const raw = process.env[key]?.trim();
        if (!raw) continue;
        const value = parseEnvList(raw);
        if (value.length > 0) return { value, key };
    }
    return null;
}

function readNumberListWithSource(
    dbValue: string | null | undefined,
    ...keys: string[]
): { value: number[]; key: string } | null {
    const dbHit = readDbValueWithSource(dbValue);
    if (dbHit) {
        const value = parseEnvList(dbHit.value)
            .map((item) => Number(item))
            .filter((item) => Number.isInteger(item) && item >= 100 && item < 600);
        if (value.length > 0) return { value: uniq(value), key: dbHit.key };
    }
    for (const key of keys) {
        const raw = process.env[key]?.trim();
        if (!raw) continue;
        const value = parseEnvList(raw)
            .map((item) => Number(item))
            .filter((item) => Number.isInteger(item) && item >= 100 && item < 600);
        if (value.length > 0) return { value: uniq(value), key };
    }
    return null;
}

export function resolveQualityContractAutomationConfig(
    contract: ContractRow
): QualityContractAutomationConfig {
    const envKeys = {
        uiPath: contractEnvKey(contract, 'UI_PATH'),
        apiPath: contractEnvKey(contract, 'API_PATH'),
        apiMethod: contractEnvKey(contract, 'API_METHOD'),
        defaultUiPath: 'QUALITY_CONTRACT_DEFAULT_UI_PATH',
        defaultApiPath: 'QUALITY_CONTRACT_DEFAULT_API_PATH',
        defaultApiMethod: 'QUALITY_CONTRACT_DEFAULT_API_METHOD',
        codeRoots: 'QUALITY_CONTRACT_CODE_ROOTS',
        uiTextIncludes: contractEnvKey(contract, 'UI_TEXT_INCLUDES'),
        uiTextExcludes: contractEnvKey(contract, 'UI_TEXT_EXCLUDES'),
        apiResponseIncludes: contractEnvKey(contract, 'API_RESPONSE_INCLUDES'),
        apiExpectStatus: contractEnvKey(contract, 'API_EXPECT_STATUS'),
    };
    const uiPath = readPathWithSource(
        contract.automationUiPath,
        envKeys.uiPath,
        envKeys.defaultUiPath
    );
    const apiPath = readPathWithSource(
        contract.automationApiPath,
        envKeys.apiPath,
        envKeys.defaultApiPath
    );
    const apiMethod = readValueWithSource(
        contract.automationApiMethod,
        envKeys.apiMethod,
        envKeys.defaultApiMethod
    );
    const uiTextIncludes = readListWithSource(
        contract.automationUiTextIncludes,
        envKeys.uiTextIncludes
    );
    const uiTextExcludes = readListWithSource(
        contract.automationUiTextExcludes,
        envKeys.uiTextExcludes
    );
    const apiResponseIncludes = readListWithSource(
        contract.automationApiResponseIncludes,
        envKeys.apiResponseIncludes
    );
    const apiExpectStatus = readNumberListWithSource(
        contract.automationApiExpectStatus,
        envKeys.apiExpectStatus
    );
    const codeRootsConfigured = readListWithSource(contract.automationCodeRoots, envKeys.codeRoots);
    const codeRoots = codeRootsConfigured?.value || [];

    return {
        envKeys,
        ui: {
            path: uiPath?.value || defaultAutomationPath(contract),
            sourceKey: uiPath?.key || null,
            textIncludes: uiTextIncludes?.value || [],
            textIncludesSourceKey: uiTextIncludes?.key || null,
            textExcludes: uiTextExcludes?.value || [],
            textExcludesSourceKey: uiTextExcludes?.key || null,
        },
        api: {
            path: apiPath?.value || defaultAutomationPath(contract),
            method: (apiMethod?.value || 'GET').toUpperCase(),
            pathSourceKey: apiPath?.key || null,
            methodSourceKey: apiMethod?.key || null,
            expectStatusBelow: 500,
            expectStatus: apiExpectStatus?.value || [],
            expectStatusSourceKey: apiExpectStatus?.key || null,
            responseIncludes: apiResponseIncludes?.value || [],
            responseIncludesSourceKey: apiResponseIncludes?.key || null,
        },
        codeReview: {
            searchRoots: codeRoots.length ? codeRoots : ['app', 'lib'],
            sourceKey: codeRootsConfigured?.key || null,
        },
    };
}

function buildCasePayload(contract: ContractRow, method: string, existingCaseIds: Set<string>) {
    const segment = METHOD_SEGMENTS[method] || 'CASE';
    let index = 1;
    let caseId = `${contract.code}-${segment}-${String(index).padStart(3, '0')}`;
    while (existingCaseIds.has(caseId)) {
        index += 1;
        caseId = `${contract.code}-${segment}-${String(index).padStart(3, '0')}`;
    }
    existingCaseIds.add(caseId);

    const methodLabel = METHOD_LABELS[method] || method;
    const title = `${contract.code} ${contract.title} - ${methodLabel}`;
    const platformNote = platformNoteForContract(contract);
    const automationConfig = resolveQualityContractAutomationConfig(contract);

    if (method === 'api_test') {
        return {
            caseId,
            module: 'API',
            title,
            priority: contract.level,
            caseType: '接口',
            precondition: '已确认契约涉及的后端接口、鉴权和测试数据准备完成。',
            steps: JSON.stringify({
                automation: {
                    type: 'api',
                    method: automationConfig.api.method,
                    path: automationConfig.api.path,
                    expectStatusBelow: 500,
                    ...(automationConfig.api.expectStatus.length > 0
                        ? { expectStatus: automationConfig.api.expectStatus }
                        : {}),
                    ...(automationConfig.api.responseIncludes.length > 0
                        ? { responseIncludes: automationConfig.api.responseIncludes }
                        : {}),
                },
                checklist: [
                    '调用契约对应核心接口或查询接口',
                    '校验响应状态码、业务码、关键字段和错误提示',
                    '结合契约规则确认成功、失败和边界场景的返回一致性',
                ],
            }),
            testData: contract.rule,
            expectedResult: contract.rule,
            platformNote,
            qualityContractId: contract.id,
            source: '质量契约智能补齐',
        };
    }

    if (method === 'code_review') {
        return {
            caseId,
            module: contract.module,
            title,
            priority: contract.level,
            caseType: '代码走查',
            precondition: '已定位契约相关前后端实现、状态流转和权限控制代码。',
            steps: JSON.stringify({
                automation: {
                    type: 'code_review',
                    searchRoots: automationConfig.codeReview.searchRoots,
                    requiredSignals: tokenize(
                        `${contract.module}\n${contract.title}\n${contract.rule}\n${contract.boundaryHints || ''}`
                    ).slice(0, 10),
                },
                checklist: [
                    '对照质量契约检查核心判断、异常分支和边界处理。',
                    '检查是否存在前端校验与服务端校验不一致。',
                    '检查历史缺陷或相邻模块是否存在同类遗漏。',
                ],
            }),
            testData: contract.rule,
            expectedResult: contract.rule,
            platformNote,
            qualityContractId: contract.id,
            source: '质量契约智能补齐',
        };
    }

    return {
        caseId,
        module: contract.module,
        title,
        priority: contract.level,
        caseType: '功能',
        precondition: '测试账号已登录，具备访问目标功能和准备测试数据的权限。',
        steps: JSON.stringify({
            automation: {
                type: 'ui',
                path: automationConfig.ui.path,
                ...(automationConfig.ui.textIncludes.length > 0
                    ? { textIncludes: automationConfig.ui.textIncludes }
                    : {}),
                ...(automationConfig.ui.textExcludes.length > 0
                    ? { textExcludes: automationConfig.ui.textExcludes }
                    : {}),
            },
            checklist: [
                '进入契约对应功能页面',
                '按契约规则准备合法、非法和边界输入',
                '提交或触发关键动作并观察页面状态、提示和数据回显',
            ],
        }),
        testData: contract.rule,
        expectedResult: contract.rule,
        platformNote,
        qualityContractId: contract.id,
        source: '质量契约智能补齐',
    };
}

function parseStepsObject(steps: string | null): Record<string, unknown> | null {
    if (!steps?.trim()) return null;
    try {
        const parsed = JSON.parse(steps) as unknown;
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null;
    } catch {
        return null;
    }
}

function automationObject(steps: string | null): Record<string, unknown> | null {
    const parsed = parseStepsObject(steps);
    if (!parsed) return null;
    const automation = parsed.automation;
    if (automation && typeof automation === 'object' && !Array.isArray(automation)) {
        return automation as Record<string, unknown>;
    }
    return parsed;
}

function hasStructuredSteps(testCase: TestCaseRow, method: string): boolean {
    const automation = automationObject(testCase.steps);
    if (!automation) return false;
    const type = typeof automation.type === 'string' ? automation.type.toLowerCase() : '';
    if (method === 'api_test') {
        return type === 'api' && typeof automation.path === 'string' && automation.path.trim().length > 0;
    }
    if (method === 'code_review') {
        return type === 'code_review';
    }
    return typeof automation.path === 'string' && automation.path.trim().length > 0;
}

function buildNormalizationUpdate(
    contract: ContractRow,
    method: string,
    testCase: TestCaseRow
): { data: Record<string, string | null>; reasons: string[] } | null {
    if (testCase.source !== '质量契约智能补齐') {
        return null;
    }

    const fields = buildCasePayload(contract, method, new Set([testCase.caseId]));
    const data: Record<string, string | null> = {};
    const reasons: string[] = [];

    if (testCase.steps !== fields.steps) {
        data.steps = fields.steps;
        reasons.push(
            hasStructuredSteps(testCase, method)
                ? 'steps 同步为当前 automation 配置'
                : 'steps 升级为结构化 automation JSON'
        );
    }

    for (const key of [
        'module',
        'title',
        'priority',
        'caseType',
        'precondition',
        'testData',
        'expectedResult',
        'platformNote',
    ] as const) {
        if (testCase[key] !== fields[key]) {
            data[key] = fields[key];
        }
    }
    if (testCase.qualityContractId !== contract.id) {
        data.qualityContractId = contract.id;
    }
    if (testCase.source !== fields.source) {
        data.source = fields.source;
    }

    return Object.keys(data).length > 0 ? { data, reasons } : null;
}

export async function linkQualityContractTestCases(input?: {
    contractId?: string;
    dryRun?: boolean;
    generateMissing?: boolean;
    maxMatchesPerContract?: number;
}): Promise<{
    updatedCount: number;
    createdCount: number;
    normalizedCount: number;
    results: ContractCaseLinkResult[];
}> {
    const dryRun = input?.dryRun === true;
    const generateMissing = input?.generateMissing === true;
    const maxMatchesPerContract = Math.max(0, Math.min(input?.maxMatchesPerContract ?? 5, 20));

    const contracts = await prisma.qualityContract.findMany({
        where: {
            ...(input?.contractId ? { id: input.contractId } : {}),
            status: { in: ['active', 'reviewing', 'draft'] },
        },
        orderBy: [{ level: 'asc' }, { updatedAt: 'desc' }],
        take: input?.contractId ? 1 : 500,
    });

    const testCases = await prisma.testCase.findMany({
        orderBy: [{ priority: 'asc' }, { updatedAt: 'desc' }],
        take: 2000,
    });

    const existingCaseIds = new Set(testCases.map((item) => item.caseId));
    const results: ContractCaseLinkResult[] = [];
    let updatedCount = 0;
    let createdCount = 0;
    let normalizedCount = 0;

    for (const contract of contracts) {
        const candidates = testCases
            .filter((item) => !item.qualityContractId || item.qualityContractId === contract.id)
            .map((item) => {
                const scored = scoreCaseForContract(contract, item);
                if (!scored || scored.score < 8) return null;
                return { item, score: scored.score, reasons: scored.reasons };
            })
            .filter((item): item is NonNullable<typeof item> => Boolean(item))
            .sort((a, b) => b.score - a.score)
            .slice(0, maxMatchesPerContract);

        const matched = candidates.map((candidate) => ({
            caseId: candidate.item.caseId,
            title: candidate.item.title,
            score: candidate.score,
            reasons: candidate.reasons,
        }));

        if (!dryRun) {
            for (const candidate of candidates) {
                if (candidate.item.qualityContractId === contract.id) continue;
                await prisma.testCase.update({
                    where: { id: candidate.item.id },
                    data: { qualityContractId: contract.id },
                });
                candidate.item.qualityContractId = contract.id;
                updatedCount += 1;
            }
        }

        const linkedAfterMatch = testCases.filter((item) => item.qualityContractId === contract.id);
        const generated: ContractCaseLinkResult['generated'] = [];
        const normalized: ContractCaseLinkResult['normalized'] = [];

        if (generateMissing) {
            const methods = parseMethods(contract.verificationMethods);
            for (const testCase of linkedAfterMatch) {
                const method = methodForCase(testCase);
                if (!methods.includes(method)) continue;
                const update = buildNormalizationUpdate(contract, method, testCase);
                if (!update) continue;
                normalized.push({
                    caseId: testCase.caseId,
                    title: testCase.title,
                    method,
                    reasons: update.reasons,
                });
                if (!dryRun) {
                    const updated = await prisma.testCase.update({
                        where: { id: testCase.id },
                        data: update.data,
                    });
                    Object.assign(testCase, updated);
                    normalizedCount += 1;
                }
            }

            for (const method of methods) {
                if (methodCovered(method, linkedAfterMatch)) continue;
                const payload = buildCasePayload(contract, method, existingCaseIds);
                generated.push({
                    caseId: payload.caseId,
                    title: payload.title,
                    method,
                });
                if (!dryRun) {
                    const created = await prisma.testCase.create({ data: payload });
                    testCases.push(created);
                    createdCount += 1;
                }
            }
        }

        results.push({
            contract: {
                id: contract.id,
                code: contract.code,
                title: contract.title,
            },
            matched,
            generated,
            normalized,
        });
    }

    return { updatedCount, createdCount, normalizedCount, results };
}
