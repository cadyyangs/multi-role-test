/**
 * 钉钉在线表格同步 API
 * 根据表格链接与登录态自动下载在线表格，再按知识库规则结构批量入库。
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { importDingTalkSheetFromUrl } from '@/lib/dingtalk-sheet-import';
import { buildRuleTableStorageFields } from '@/lib/rule-table-fields';

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const url = typeof body?.url === 'string' ? body.url.trim() : '';
        const cookieFromBody = typeof body?.cookie === 'string' ? body.cookie.trim() : '';
        const previewOnly = body?.previewOnly === true;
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

        const result = await importDingTalkSheetFromUrl({ url, cookie });

        if (result.drafts.length === 0) {
            return NextResponse.json(
                { error: '已成功打开在线表格，但未解析到可导入的有效行' },
                { status: 400 }
            );
        }

        if (previewOnly) {
            return NextResponse.json({
                success: true,
                previewOnly: true,
                importedCount: result.drafts.length,
                workbookSheetNames: result.workbookSheetNames,
                previewRows: result.drafts.slice(0, 5),
            });
        }

        const createManyResult = await prisma.rule.createMany({
            data: result.drafts.map((item) => ({
                ...item,
                ...buildRuleTableStorageFields(item),
            })),
        });

        return NextResponse.json({
            success: true,
            importedCount: createManyResult.count,
            workbookSheetNames: result.workbookSheetNames,
        });
    } catch (e) {
        console.error('rules import dingtalk POST error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
