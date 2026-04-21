/**
 * 规则知识库 API：列表、创建
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getNextRuleCode } from '@/lib/rule-code';
import { buildRuleTableStorageFields, extractRuleTableFields, parseStoredImageUrls } from '@/lib/rule-table-fields';
import { normalizeSourceUpdatedAtValue } from '@/lib/rule-import';
import { getRuleTypeTabAliases, isTbgrRuleTypeTab, normalizeRuleTypeTab } from '@/lib/rule-type-tabs';

function normalizeInlineFieldValue(value: string): string {
    return value
        .split('\n')
        .map((item) => item.trim())
        .find(Boolean) || '';
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceMarkdownFieldValue(content: string, fieldKey: string, nextValue: string): string {
    if (!content || !nextValue) {
        return content;
    }

    const fieldPattern = new RegExp(`(^\\s*-\\s*\\*+\\s*${escapeRegExp(fieldKey)}\\s*\\*+[:：]).*$`, 'm');
    return content.replace(fieldPattern, `$1${nextValue}`);
}

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        const type = normalizeRuleTypeTab(searchParams.get('type') || '');
        const platform = searchParams.get('platform');
        const functionName = searchParams.get('function');
        const all = searchParams.get('all') === 'true';
        const page = Math.max(1, Number(searchParams.get('page') || '1'));
        const pageSize = Math.max(1, Math.min(100, Number(searchParams.get('pageSize') || '20')));
        const typeAliases = type ? getRuleTypeTabAliases(type) : [];
        const andClauses: Array<Record<string, unknown>> = [];

        if (type) {
            andClauses.push(
                isTbgrRuleTypeTab(type)
                    ? {
                          OR: [
                              { tabType: { startsWith: type } },
                              { tabType: typeAliases.length === 1 ? typeAliases[0] : { in: typeAliases } },
                          ],
                      }
                    : { tabType: typeAliases.length === 1 ? typeAliases[0] : { in: typeAliases } },
            );
        }

        if (platform) {
            andClauses.push({ platform });
        }

        if (functionName) {
            andClauses.push(
                type && isTbgrRuleTypeTab(type)
                    ? {
                          OR: [
                              { functionName },
                              { title: { contains: functionName } },
                              { content: { contains: `功能**：${functionName}` } },
                              { content: { contains: `***功能**：${functionName}` } },
                          ],
                      }
                    : { functionName },
            );
        }

        const where = andClauses.length > 0 ? { AND: andClauses } : {};
        const orderBy = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];

        const [total, fullList, list] = await Promise.all([
            prisma.rule.count({ where }),
            all
                ? prisma.rule.findMany({
                      where,
                      orderBy,
                  })
                : Promise.resolve([]),
            all
                ? Promise.resolve([])
                : prisma.rule.findMany({
                      where,
                      orderBy,
                      skip: Math.max(0, (page - 1) * pageSize),
                      take: pageSize,
                  }),
        ]);
        const selectedList = all ? fullList : list;
        const items = selectedList.map((item) => ({
            ...item,
            ...(() => {
                const derivedFields = extractRuleTableFields({
                    code: item.code,
                    title: item.title,
                    platform: item.platform,
                    ruleType: item.ruleType,
                    content: item.content,
                    scenarios: item.scenarios,
                });
                const storedProblemImageUrls = parseStoredImageUrls(item.problemImageUrls);
                const storedImageUrls = parseStoredImageUrls(item.imageUrls);
                const normalizedType =
                    normalizeRuleTypeTab(item.tabType) || normalizeRuleTypeTab(item.ruleType) || item.tabType;
                const isTbgrTab = isTbgrRuleTypeTab(normalizedType);
                const normalizedSourceUpdatedAt = isTbgrTab
                    ? normalizeSourceUpdatedAtValue(item.scenarios || derivedFields.sourceUpdatedAt)
                    : item.scenarios;
                const normalizedRemark = (() => {
                    const derivedRemark = derivedFields.remark.trim();
                    if (derivedRemark) {
                        return derivedRemark;
                    }

                    const storedRemark = item.remark.trim();
                    if (!isTbgrTab || !storedRemark) {
                        return storedRemark;
                    }

                    const normalizedStoredRemarkAsDate = normalizeSourceUpdatedAtValue(storedRemark);
                    if (normalizedSourceUpdatedAt && normalizedStoredRemarkAsDate === normalizedSourceUpdatedAt) {
                        return '';
                    }

                    return storedRemark;
                })();
                const normalizedContent =
                    isTbgrTab && normalizedSourceUpdatedAt
                        ? replaceMarkdownFieldValue(item.content, '更新时间', normalizedSourceUpdatedAt)
                        : item.content;

                return {
                    type: normalizedType,
                    tabType: normalizedType,
                    platform: item.platform || derivedFields.platform,
                    content: normalizedContent,
                    scenarios: normalizedSourceUpdatedAt || null,
                    functionName: normalizeInlineFieldValue(item.functionName || derivedFields.functionName),
                    failureMessage: normalizeInlineFieldValue(item.failureMessage || derivedFields.failureMessage),
                    affectedInfo: normalizeInlineFieldValue(item.affectedInfo || derivedFields.affectedInfo),
                    problemForm: normalizeInlineFieldValue(item.problemForm || derivedFields.problemForm),
                    problemDescription: item.problemDescription || derivedFields.problemDescription,
                    problemImageUrls:
                        storedProblemImageUrls.length > 0 ? storedProblemImageUrls : derivedFields.problemImageUrls,
                    knowledgeType: item.knowledgeType || derivedFields.knowledgeType,
                    cause: item.cause || derivedFields.cause,
                    failureReason: item.failureReason || derivedFields.failureReason,
                    imageUrls: storedImageUrls.length > 0 ? storedImageUrls : derivedFields.imageUrls,
                    solution: item.solution || derivedFields.solution,
                    remark: normalizedRemark,
                };
            })(),
        }));

        if (all) {
            return NextResponse.json({
                items,
                total,
                page: 1,
                pageSize: items.length || pageSize,
                totalPages: items.length > 0 ? 1 : 0,
            });
        }

        const totalPages = total > 0 ? Math.ceil(total / pageSize) : 0;
        const safePage = totalPages > 0 ? Math.min(page, totalPages) : 1;

        return NextResponse.json({
            items,
            total,
            page: safePage,
            pageSize,
            totalPages,
        });
    } catch (e) {
        console.error('rules GET error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const { code, title, platform, ruleType, content, scenarios } = body;
        const normalizedCode = typeof code === 'string' ? code.trim() : '';

        if (!title || !platform || !ruleType || !content) {
            return NextResponse.json(
                { error: '缺少必填字段：title, platform, ruleType, content' },
                { status: 400 }
            );
        }

        const nextCode = normalizedCode || (await getNextRuleCode(prisma));
        const created = await prisma.rule.create({
            data: {
                code: nextCode,
                title,
                platform,
                ruleType,
                content,
                scenarios: scenarios ?? null,
                ...buildRuleTableStorageFields({
                    code: nextCode,
                    title,
                    platform,
                    ruleType,
                    content,
                    scenarios: scenarios ?? null,
                }),
            },
        });
        return NextResponse.json(created);
    } catch (e) {
        console.error('rules POST error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
