/**
 * 测试用例 API：列表（支持模块筛选）、创建、批量导入
 * 平台字段自动从标题【xxx】提取，无需手动填写
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { extractPlatformFromTitle, guessPlatformFromCaseMeta } from '@/lib/platform-extract';
import { inferPathFromModuleAndCaseId } from '@/lib/playwright-runner';
import { resolveFeatureRoute } from '@/lib/feature-route-resolver';

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        const moduleFilter = searchParams.get('module');
        const qualityContractId = searchParams.get('qualityContractId');
        const qualityContractCode = searchParams.get('qualityContractCode');
        const requirementId = searchParams.get('requirementId');
        const requirementKey = searchParams.get('requirementKey');

        const where: any = {};
        if (moduleFilter) where.module = moduleFilter;
        if (qualityContractId) {
            where.qualityContractId = qualityContractId;
        } else if (qualityContractCode) {
            where.qualityContract = { code: qualityContractCode };
        }
        if (requirementId) {
            where.requirementId = requirementId;
        } else if (requirementKey) {
            where.requirement = { key: requirementKey };
        }

        const list = await prisma.testCase.findMany({
            where,
            orderBy: { updatedAt: 'desc' },
            take: 500,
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
                requirement: {
                    select: {
                        id: true,
                        key: true,
                        title: true,
                    },
                },
            },
        });
        return NextResponse.json(list);
    } catch (e) {
        console.error('test-cases GET error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const { mode, content } = body;
        const importRequirementId = await resolveRequirementId({
            requirementId: body.requirementId,
            requirementKey: body.requirementKey,
        });

        if (mode === 'import') {
            // 批量导入：content 为 Markdown 或 JSON
            const cases = parseImportContent(content);
            if (cases.length === 0) {
                return NextResponse.json(
                    { error: '未能解析出有效用例，请检查格式' },
                    { status: 400 }
                );
            }
            const contractCodes = Array.from(
                new Set(cases.map((c) => c.qualityContractCode).filter(Boolean) as string[]),
            );
            const contracts = contractCodes.length
                ? await prisma.qualityContract.findMany({
                      where: { code: { in: contractCodes } },
                      select: { id: true, code: true },
                  })
                : [];
            const contractIdByCode = new Map(contracts.map((item) => [item.code, item.id]));

            const data = await Promise.all(cases.map(async (c) => {
                    let steps = normalizeSteps(c.steps);
                    if (!steps) {
                        const platform = guessPlatformFromCaseMeta(c.title, c.platformNote ?? null);
                        const featureRoute = await resolveFeatureRoute({
                            platform,
                            module: c.module,
                            caseId: c.caseId,
                            title: c.title,
                        });
                        const inferred = featureRoute?.url || inferPathFromModuleAndCaseId(
                            c.module,
                            c.caseId,
                            platform,
                        );
                        if (inferred) {
                            steps = JSON.stringify({
                                automationLevel: 'auto',
                                automation: { type: 'ui', path: inferred },
                            });
                        }
                    }
                    return {
                        caseId: c.caseId,
                        module: c.module,
                        title: c.title,
                        priority: c.priority,
                        caseType: c.caseType,
                        precondition: c.precondition ?? null,
                        steps,
                        testData: c.testData ?? null,
                        expectedResult: c.expectedResult ?? null,
                        platformNote: extractPlatformFromTitle(c.title) ?? c.platformNote ?? null,
                        qualityContractId:
                            c.qualityContractId ??
                            (c.qualityContractCode ? contractIdByCode.get(c.qualityContractCode) ?? null : null),
                        requirementId: c.requirementId ?? importRequirementId,
                    };
                }));
            const created = await prisma.testCase.createMany({ data });
            return NextResponse.json({ success: true, count: created.count });
        }

        const {
            caseId,
            module,
            title,
            priority,
            caseType,
            precondition,
            steps,
            testData,
            expectedResult,
            platformNote,
            qualityContractId,
            qualityContractCode,
            requirementId,
            requirementKey,
        } = body;

        if (!caseId || !module || !title || !priority || !caseType) {
            return NextResponse.json(
                { error: '缺少必填字段：caseId, module, title, priority, caseType' },
                { status: 400 }
            );
        }

        let resolvedSteps = normalizeSteps(steps);
        if (!resolvedSteps) {
            const platform = guessPlatformFromCaseMeta(title, platformNote ?? null);
            const featureRoute = await resolveFeatureRoute({
                platform,
                module,
                caseId,
                title,
            });
            const inferred = featureRoute?.url || inferPathFromModuleAndCaseId(
                module,
                caseId,
                platform,
            );
            if (inferred) {
                resolvedSteps = JSON.stringify({
                    automationLevel: 'auto',
                    automation: { type: 'ui', path: inferred },
                });
            }
        }

        const created = await prisma.testCase.create({
            data: {
                caseId,
                module,
                title,
                priority,
                caseType,
                precondition: precondition ?? null,
                steps: resolvedSteps,
                testData: testData ?? null,
                expectedResult: expectedResult ?? null,
                platformNote: extractPlatformFromTitle(title) ?? platformNote ?? null,
                qualityContractId: await resolveQualityContractId({
                    qualityContractId,
                    qualityContractCode,
                }),
                requirementId: await resolveRequirementId({
                    requirementId,
                    requirementKey,
                }),
            },
        });
        return NextResponse.json(created);
    } catch (e) {
        console.error('test-cases POST error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}

function parseImportContent(content: string): Array<{
    caseId: string;
    module: string;
    title: string;
    priority: string;
    caseType: string;
    precondition?: string;
    steps?: string;
    testData?: string;
    expectedResult?: string;
    platformNote?: string;
    qualityContractId?: string | null;
    qualityContractCode?: string;
    requirementId?: string | null;
}> {
    const trimmed = (content || '').trim();
    if (!trimmed) return [];

    // 尝试 JSON 解析
    const jsonMatch = trimmed.match(/^\[[\s\S]*\]$/);
    if (jsonMatch) {
        try {
            const arr = JSON.parse(trimmed) as unknown[];
            if (!Array.isArray(arr)) return [];
            return arr
                .filter(
                    (item): item is Record<string, unknown> =>
                        !!item &&
                        typeof item === 'object' &&
                        'caseId' in item &&
                        'module' in item &&
                        'title' in item
                )
                .map((item) => ({
                    caseId: String(item.caseId ?? ''),
                    module: String(item.module ?? ''),
                    title: String(item.title ?? ''),
                    priority: String(item.priority ?? 'P1'),
                    caseType: String(item.caseType ?? '功能'),
                    precondition: item.precondition != null ? String(item.precondition) : undefined,
                    steps:
                        item.steps != null
                            ? Array.isArray(item.steps)
                                ? JSON.stringify(item.steps)
                                : String(item.steps)
                            : undefined,
                    testData: item.testData != null ? String(item.testData) : undefined,
                    expectedResult:
                        item.expectedResult != null ? String(item.expectedResult) : undefined,
                    platformNote: item.platformNote != null ? String(item.platformNote) : undefined,
                    qualityContractId:
                        item.qualityContractId != null ? String(item.qualityContractId) : undefined,
                    qualityContractCode:
                        item.qualityContractCode != null
                            ? String(item.qualityContractCode)
                            : item.contractCode != null
                              ? String(item.contractCode)
                              : undefined,
                    requirementId:
                        item.requirementId != null ? String(item.requirementId) : undefined,
                }))
                .filter((c) => c.caseId && c.module && c.title);
        } catch {
            // 非有效 JSON，继续 Markdown 解析
        }
    }

    // Markdown 表格解析：| 用例类型 | 优先级 | 模块 | 功能-用例ID | 场景-操作（测试点）-预期结果 |
    const lines = trimmed.split('\n').filter((l) => l.includes('|'));
    if (lines.length < 2) return [];

    const headerLine = lines[0];
    const sepLine = lines[1];
    if (!sepLine.match(/^\|\s*[-:]+\s*\|/)) return [];

    const cells = (s: string) =>
        s
            .split('|')
            .map((c) => c.trim())
            .filter((_, i, arr) => i > 0 && i < arr.length - 1);

    const headers = cells(headerLine).map((h) => h.toLowerCase());
    const typeIdx = headers.findIndex((h) => h.includes('类型') || h === '用例类型');
    const priIdx = headers.findIndex((h) => h.includes('优先级') || h === '优先级');
    const modIdx = headers.findIndex((h) => h === '模块');
    const contractIdx = headers.findIndex(
        (h) => h.includes('质量契约') || h.includes('契约编号') || h === '契约'
    );
    const idIdx = headers.findIndex(
        (h) => h.includes('用例id') || h.includes('功能') || h.includes('id')
    );
    const titleIdx = headers.findIndex(
        (h) => h.includes('标题') || h.includes('场景') || h.includes('测试')
    );

    if (modIdx < 0 || idIdx < 0 || titleIdx < 0) return [];

    const result: Array<{
        caseId: string;
        module: string;
        title: string;
        priority: string;
        caseType: string;
        precondition?: string;
        steps?: string;
        testData?: string;
        expectedResult?: string;
        platformNote?: string;
        qualityContractId?: string | null;
        qualityContractCode?: string;
        requirementId?: string | null;
    }> = [];

    for (let i = 2; i < lines.length; i++) {
        const row = cells(lines[i]);
        if (row.length < Math.max(modIdx, idIdx, titleIdx) + 1) continue;

        const moduleVal = row[modIdx] || '';
        const caseIdVal = row[idIdx] || '';
        const titleVal = row[titleIdx] || '';
        if (!moduleVal || !caseIdVal || !titleVal) continue;

        const typeVal = typeIdx >= 0 ? row[typeIdx] || '功能' : '功能';
        const priVal = priIdx >= 0 ? row[priIdx] || 'P1' : 'P1';

        result.push({
            caseId: caseIdVal,
            module: moduleVal,
            title: titleVal,
            priority: priVal,
            caseType: typeVal,
            qualityContractCode:
                contractIdx >= 0 && row[contractIdx] ? row[contractIdx].trim() : undefined,
        });
    }
    return result;
}

function normalizeSteps(input: unknown): string | null {
    if (input === undefined || input === null) return null;
    if (typeof input === 'string') {
        const value = input.trim();
        return value ? value : null;
    }
    try {
        return JSON.stringify(input);
    } catch {
        return null;
    }
}

async function resolveQualityContractId(input: {
    qualityContractId?: unknown;
    qualityContractCode?: unknown;
}): Promise<string | null> {
    const id =
        typeof input.qualityContractId === 'string' ? input.qualityContractId.trim() : '';
    if (id) return id;
    const code =
        typeof input.qualityContractCode === 'string' ? input.qualityContractCode.trim() : '';
    if (!code) return null;
    const contract = await prisma.qualityContract.findUnique({
        where: { code },
        select: { id: true },
    });
    return contract?.id ?? null;
}

async function resolveRequirementId(input: {
    requirementId?: unknown;
    requirementKey?: unknown;
}): Promise<string | null> {
    const id = typeof input.requirementId === 'string' ? input.requirementId.trim() : '';
    const key = typeof input.requirementKey === 'string' ? input.requirementKey.trim() : '';
    const value = id || key;
    if (!value) return null;
    const requirement = await prisma.requirement.findFirst({
        where: {
            OR: [
                { id: value },
                { key: value },
            ],
        },
        select: { id: true },
    });
    return requirement?.id ?? null;
}
