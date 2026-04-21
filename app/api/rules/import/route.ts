/**
 * 规则知识库批量导入 API
 * 接收前端解析后的规则草稿列表，统一校验后批量写入数据库。
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import type { ImportedRuleDraft } from '@/lib/rule-import';
import { planRuleSync } from '@/lib/rule-sync';

type ImportedRuleInput = {
    code: string;
    title: string;
    platform: string;
    ruleType: string;
    content: string;
    scenarios?: string | null;
};

function normalizeDraft(item: ImportedRuleInput): ImportedRuleDraft | null {
    const code = item.code?.trim();
    const title = item.title?.trim();
    const platform = item.platform?.trim();
    const ruleType = item.ruleType?.trim();
    const content = item.content?.trim();

    if (!code || !title || !platform || !ruleType || !content) {
        return null;
    }

    return {
        code,
        title,
        platform,
        ruleType,
        content,
        scenarios: item.scenarios?.trim() || null,
    };
}

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const rows = Array.isArray(body?.rows) ? body.rows : [];

        if (rows.length === 0) {
            return NextResponse.json({ error: '缺少导入数据 rows' }, { status: 400 });
        }

        const normalizedRows = rows
            .map((item: unknown) => normalizeDraft(item as ImportedRuleInput))
            .filter(Boolean) as ImportedRuleDraft[];

        if (normalizedRows.length === 0) {
            return NextResponse.json({ error: '没有可导入的有效规则' }, { status: 400 });
        }

        const existingRules = await prisma.rule.findMany({
            select: {
                id: true,
                code: true,
                title: true,
                platform: true,
                ruleType: true,
                content: true,
                scenarios: true,
            },
        });
        const syncPlan = planRuleSync(existingRules, normalizedRows);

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

        return NextResponse.json({
            success: true,
            importedCount: syncPlan.creates.length,
            updatedCount: syncPlan.updates.length,
            duplicateCount: syncPlan.duplicateCount,
            skippedCount: rows.length - normalizedRows.length + syncPlan.skippedCount,
        });
    } catch (e) {
        console.error('rules import POST error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
