/**
 * 规则知识库 API：列表、创建
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getNextRuleCode } from '@/lib/rule-code';
import { buildRuleTableStorageFields, parseStoredImageUrls } from '@/lib/rule-table-fields';
import { normalizeRuleTypeTab } from '@/lib/rule-type-tabs';

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        const type = normalizeRuleTypeTab(searchParams.get('type') || '');
        const platform = searchParams.get('platform');
        const functionName = searchParams.get('function');
        const all = searchParams.get('all') === 'true';
        const page = Math.max(1, Number(searchParams.get('page') || '1'));
        const pageSize = Math.max(1, Math.min(100, Number(searchParams.get('pageSize') || '20')));

        const where = {
            ...(type ? { tabType: type } : {}),
            ...(platform ? { platform } : {}),
            ...(functionName ? { functionName } : {}),
        };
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
            type: item.tabType,
            problemImageUrls: parseStoredImageUrls(item.problemImageUrls),
            imageUrls: parseStoredImageUrls(item.imageUrls),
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
