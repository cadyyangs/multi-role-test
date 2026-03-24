/**
 * tbgr schema 详情获取
 * 输入店铺名称、宝贝 ID，返回 schema 详情
 * 需配置 TBGR_SCHEMA_API 环境变量指向实际接口，否则返回占位提示
 */
import { NextRequest, NextResponse } from 'next/server';

const TBGR_SCHEMA_API = process.env.TBGR_SCHEMA_API;

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const { storeName, productId } = body as { storeName?: string; productId?: string };

        if (!storeName || !productId) {
            return NextResponse.json(
                { error: '缺少 storeName 或 productId' },
                { status: 400 }
            );
        }

        if (!TBGR_SCHEMA_API) {
            return NextResponse.json({
                schema: {
                    _hint: '请配置 TBGR_SCHEMA_API 环境变量指向 schema 查询接口',
                    storeName,
                    productId,
                    example: '接口应接收 storeName、productId 参数并返回 schema 详情',
                },
            });
        }

        const res = await fetch(TBGR_SCHEMA_API, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ storeName, productId }),
        });
        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
            return NextResponse.json(
                { error: data?.message || data?.error || res.statusText },
                { status: res.status }
            );
        }

        return NextResponse.json({ schema: data });
    } catch (e) {
        console.error('schema query error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
