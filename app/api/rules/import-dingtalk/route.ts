/**
 * 钉钉在线表格同步 API
 * 根据表格链接与登录态自动下载在线表格，再按知识库规则结构批量入库。
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { importDingTalkSheetFromUrl } from '@/lib/dingtalk-sheet-import';
import { syncRulesToDingTalkSheet } from '@/lib/dingtalk-sheet-sync';
import { planRuleSync } from '@/lib/rule-sync';
import { getRuleTypeTabAliases, isTbgrRuleTypeTab, normalizeRuleTypeTab, type RuleTypeTab } from '@/lib/rule-type-tabs';

type SyncDirection = 'import' | 'export' | 'bidirectional';

function normalizeDirection(value: unknown): SyncDirection {
    return value === 'export' || value === 'bidirectional' ? value : 'import';
}

async function loadLocalRules(targetTab: RuleTypeTab | '') {
    if (!targetTab) {
        return prisma.rule.findMany({
            select: {
                id: true,
                code: true,
                title: true,
                platform: true,
                ruleType: true,
                content: true,
                scenarios: true,
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });
    }

    const aliases = getRuleTypeTabAliases(targetTab);
    const where = isTbgrRuleTypeTab(targetTab)
        ? {
              OR: [
                  { tabType: { startsWith: targetTab } },
                  { tabType: aliases.length === 1 ? aliases[0] : { in: aliases } },
              ],
          }
        : { tabType: aliases.length === 1 ? aliases[0] : { in: aliases } };

    return prisma.rule.findMany({
        where,
        select: {
            id: true,
            code: true,
            title: true,
            platform: true,
            ruleType: true,
            content: true,
            scenarios: true,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
}

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const url = typeof body?.url === 'string' ? body.url.trim() : '';
        const cookieFromBody = typeof body?.cookie === 'string' ? body.cookie.trim() : '';
        const previewOnly = body?.previewOnly === true;
        const targetTab = normalizeRuleTypeTab(typeof body?.targetTab === 'string' ? body.targetTab : '');
        const direction = normalizeDirection(body?.direction);
        const cookie = cookieFromBody || process.env.DINGTALK_DOC_COOKIE?.trim() || '';

        if (!url) {
            return NextResponse.json({ error: '缺少钉钉表格链接 url' }, { status: 400 });
        }

        if (!cookie) {
            return NextResponse.json(
                { error: '缺少钉钉登录态 cookie，请在页面输入或配置 DINGTALK_DOC_COOKIE' },
                { status: 400 }
            );
        }

        if ((direction === 'export' || direction === 'bidirectional') && !targetTab) {
            return NextResponse.json({ error: '导出到钉钉时必须指定当前知识库分类 tab' }, { status: 400 });
        }
        const exportTargetTab = targetTab || undefined;

        const responsePayload: Record<string, unknown> = {
            success: true,
            direction,
        };

        if (direction === 'import' || direction === 'bidirectional') {
            const result = await importDingTalkSheetFromUrl({ url, cookie, targetTab: targetTab || undefined });

            if (result.drafts.length === 0) {
                const targetSheetHint =
                    targetTab === 'tbgr属性报错'
                        ? '属性报错'
                        : targetTab === 'tbgr活动报名'
                          ? '活动报名（试用看看）'
                          : '';
                return NextResponse.json(
                    {
                        error: targetSheetHint
                            ? `已成功打开在线表格，但未在「${targetSheetHint}」sheet 中解析到可导入的有效行`
                            : '已成功打开在线表格，但未解析到可导入的有效行',
                    },
                    { status: 400 }
                );
            }

            const existingRules = await loadLocalRules(targetTab);
            const syncPlan = planRuleSync(existingRules, result.drafts);

            if (previewOnly) {
                return NextResponse.json({
                    success: true,
                    direction,
                    previewOnly: true,
                    workbookSheetNames: result.workbookSheetNames,
                    previewRows: result.drafts.slice(0, 5),
                    localSync: {
                        importedCount: syncPlan.creates.length,
                        updatedCount: syncPlan.updates.length,
                        duplicateCount: syncPlan.duplicateCount,
                        skippedCount: syncPlan.skippedCount,
                        parsedCount: result.drafts.length,
                    },
                });
            }

            await prisma.$transaction(async (tx) => {
                if (syncPlan.creates.length > 0) {
                    await tx.rule.createMany({
                        data: syncPlan.creates,
                    });
                }

                for (const item of syncPlan.updates) {
                    await tx.rule.update({
                        where: { id: item.id },
                        data: item.data,
                    });
                }
            });

            responsePayload.workbookSheetNames = result.workbookSheetNames;
            responsePayload.localSync = {
                importedCount: syncPlan.creates.length,
                updatedCount: syncPlan.updates.length,
                duplicateCount: syncPlan.duplicateCount,
                skippedCount: syncPlan.skippedCount,
                parsedCount: result.drafts.length,
            };
        }

        if ((direction === 'export' || direction === 'bidirectional') && exportTargetTab) {
            const localRules = await loadLocalRules(targetTab);

            if (localRules.length === 0) {
                return NextResponse.json({ error: '当前分类下没有可同步到钉钉的本地知识库数据' }, { status: 400 });
            }

            const remoteSync = await syncRulesToDingTalkSheet({
                url,
                cookie,
                targetTab: exportTargetTab,
                rules: localRules.map((item) => ({
                    code: item.code,
                    title: item.title,
                    platform: item.platform,
                    ruleType: item.ruleType,
                    content: item.content,
                    scenarios: item.scenarios,
                })),
            });

            responsePayload.workbookSheetNames = remoteSync.workbookSheetNames;
            responsePayload.remoteSync = {
                sheetName: remoteSync.sheetName,
                importedCount: remoteSync.createdCount,
                updatedCount: remoteSync.updatedCount,
                duplicateCount: remoteSync.duplicateCount,
                skippedCount: remoteSync.skippedCount,
                syncedCount: remoteSync.createdCount + remoteSync.updatedCount,
            };
        }

        return NextResponse.json(responsePayload);
    } catch (e) {
        console.error('rules import dingtalk POST error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
