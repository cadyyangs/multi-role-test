/**
 * 规则知识库筛选项 API
 * 按当前 tab 和平台返回功能筛选项，
 * 用于减少主列表接口负担，避免每次列表加载都顺带计算筛选选项。
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { extractRuleTableFields } from '@/lib/rule-table-fields';
import { getRuleTypeTabAliases, isTbgrRuleTypeTab, normalizeRuleTypeTab } from '@/lib/rule-type-tabs';

function normalizeInlineFieldValue(value: string): string {
    return value
        .split('\n')
        .map((item) => item.trim())
        .find(Boolean) || '';
}

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        const type = normalizeRuleTypeTab(searchParams.get('type') || '');
        const platform = searchParams.get('platform');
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

        const rows = await prisma.rule.findMany({
            where: andClauses.length > 0 ? { AND: andClauses } : {},
            select: {
                functionName: true,
                code: true,
                title: true,
                platform: true,
                ruleType: true,
                content: true,
                scenarios: true,
            },
            orderBy: { functionName: 'asc' },
        });

        return NextResponse.json({
            functions: Array.from(
                new Set(
                    rows
                        .map((item) => {
                            if (item.functionName) {
                                return normalizeInlineFieldValue(item.functionName);
                            }

                            return normalizeInlineFieldValue(
                                extractRuleTableFields({
                                    code: item.code,
                                    title: item.title,
                                    platform: item.platform,
                                    ruleType: item.ruleType,
                                    content: item.content,
                                    scenarios: item.scenarios,
                                }).functionName,
                            );
                        })
                        .filter(Boolean),
                ),
            ),
        });
    } catch (e) {
        console.error('rules filter-options GET error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
