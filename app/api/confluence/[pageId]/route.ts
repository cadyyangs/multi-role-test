/**
 * Confluence 页面代理：使用服务端凭证拉取页面内容，实现免登录查看
 */
import { NextRequest, NextResponse } from 'next/server';

const CONFLUENCE_BASE = process.env.CONFLUENCE_DOMAIN || 'doc.huanleguang.com';
const CONFLUENCE_API_PATH = process.env.CONFLUENCE_API_PATH || '/rest/api';
const USERNAME = process.env.CONFLUENCE_USERNAME;
const PASSWORD = process.env.CONFLUENCE_PASSWORD || process.env.CONFLUENCE_API_TOKEN;

function getAuthHeader(): string | null {
    if (!USERNAME || !PASSWORD) return null;
    const encoded = Buffer.from(`${USERNAME}:${PASSWORD}`).toString('base64');
    return `Basic ${encoded}`;
}

export async function GET(
    _request: NextRequest,
    { params }: { params: Promise<{ pageId: string }> }
) {
    try {
        const { pageId } = await params;
        if (!pageId) {
            return NextResponse.json({ error: '缺少 pageId' }, { status: 400 });
        }

        const auth = getAuthHeader();
        if (!auth) {
            return NextResponse.json(
                {
                    error: '未配置 Confluence 凭证',
                    hint: '在 .env.local 中配置 CONFLUENCE_USERNAME 和 CONFLUENCE_PASSWORD，或使用 npm run confluence -- -i 交互式输入',
                },
                { status: 503 }
            );
        }

        const url = `https://${CONFLUENCE_BASE}${CONFLUENCE_API_PATH}/content/${pageId}?expand=body.view`;
        const res = await fetch(url, {
            headers: { Authorization: auth },
        });

        if (!res.ok) {
            const text = await res.text();
            return NextResponse.json(
                { error: `Confluence 请求失败: ${res.status}`, detail: text.slice(0, 200) },
                { status: res.status >= 500 ? 502 : res.status }
            );
        }

        const data = await res.json();
        return NextResponse.json({
            id: data.id,
            title: data.title,
            html: data.body?.view?.value ?? '',
        });
    } catch (e) {
        console.error('confluence api error', e);
        return NextResponse.json(
            { error: String(e) },
            { status: 500 }
        );
    }
}
