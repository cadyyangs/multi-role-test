/**
 * 测试用例 API：列表（支持模块筛选）、创建、批量导入
 * 平台字段自动从标题【xxx】提取，无需手动填写
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { extractPlatformFromTitle, guessPlatformFromCaseMeta } from '@/lib/platform-extract';
import { inferPathFromModuleAndCaseId } from '@/lib/playwright-runner';

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        const moduleFilter = searchParams.get('module');

        const where = moduleFilter ? { module: moduleFilter } : {};

        const list = await prisma.testCase.findMany({
            where,
            orderBy: { updatedAt: 'desc' },
            take: 500,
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

        if (mode === 'import') {
            // 批量导入：content 为 Markdown 或 JSON
            const cases = parseImportContent(content);
            if (cases.length === 0) {
                return NextResponse.json(
                    { error: '未能解析出有效用例，请检查格式' },
                    { status: 400 }
                );
            }
            const created = await prisma.testCase.createMany({
                data: cases.map((c) => {
                    let steps = c.steps ?? null;
                    if (!steps) {
                        const inferred = inferPathFromModuleAndCaseId(
                            c.module,
                            c.caseId,
                            guessPlatformFromCaseMeta(c.title, c.platformNote ?? null),
                        );
                        if (inferred) {
                            steps = JSON.stringify({ automation: { path: inferred } });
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
                    };
                }),
            });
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
        } = body;

        if (!caseId || !module || !title || !priority || !caseType) {
            return NextResponse.json(
                { error: '缺少必填字段：caseId, module, title, priority, caseType' },
                { status: 400 }
            );
        }

        let resolvedSteps: string | null = typeof steps === 'object' ? JSON.stringify(steps) : steps ?? null;
        if (!resolvedSteps) {
            const inferred = inferPathFromModuleAndCaseId(
                module,
                caseId,
                guessPlatformFromCaseMeta(title, platformNote ?? null),
            );
            if (inferred) {
                resolvedSteps = JSON.stringify({ automation: { path: inferred } });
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
        });
    }
    return result;
}
