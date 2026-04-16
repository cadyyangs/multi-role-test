/**
 * 规则知识库批量导入 API
 * 接收前端解析后的规则草稿列表，统一校验后批量写入数据库。
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { buildRuleTableStorageFields } from '@/lib/rule-table-fields';

type ImportedRuleDraft = {
    code: string;
    title: string;
    platform: string;
    ruleType: string;
    content: string;
    scenarios?: string | null;
};

function normalizeDraft(item: ImportedRuleDraft): ImportedRuleDraft | null {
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
            .map((item: unknown) => normalizeDraft(item as ImportedRuleDraft))
            .filter(Boolean) as ImportedRuleDraft[];

        if (normalizedRows.length === 0) {
            return NextResponse.json({ error: '没有可导入的有效规则' }, { status: 400 });
        }

        const result = await prisma.rule.createMany({
            data: normalizedRows.map((item) => ({
                ...item,
                ...buildRuleTableStorageFields(item),
            })),
        });

        return NextResponse.json({
            success: true,
            importedCount: result.count,
            skippedCount: rows.length - normalizedRows.length,
        });
    } catch (e) {
        console.error('rules import POST error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
