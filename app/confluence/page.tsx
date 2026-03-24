'use client';

/**
 * Confluence 文档：免登录查看（通过服务端代理），或在新 tab 打开 Confluence 网站
 */
import { useState, useEffect } from 'react';

const CONFLUENCE_URL = 'https://doc.huanleguang.com/';

function extractPageId(input: string): string | null {
    const trimmed = input.trim();
    if (/^\d+$/.test(trimmed)) return trimmed;
    const m = trimmed.match(/pageId=(\d+)/i) || trimmed.match(/\/(\d+)(?:\?|$)/);
    return m ? m[1] : null;
}

export default function ConfluencePage() {
    const [input, setInput] = useState('');
    const [pageId, setPageId] = useState<string | null>(null);
    const [data, setData] = useState<{ title: string; html: string } | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!pageId) return;
        setLoading(true);
        setError(null);
        fetch(`/api/confluence/${pageId}`)
            .then((res) => res.json())
            .then((body) => {
                if (body.error) {
                    setError(body.hint || body.error);
                    setData(null);
                } else {
                    setData({ title: body.title, html: body.html });
                    setError(null);
                }
            })
            .catch((e) => {
                setError(String(e));
                setData(null);
            })
            .finally(() => setLoading(false));
    }, [pageId]);

    const handleFetch = () => {
        const id = extractPageId(input);
        if (id) setPageId(id);
        else setError('请输入有效的 Page ID 或 Confluence 链接');
    };

    const openInConfluence = () => {
        const id = extractPageId(input) || pageId;
        const url = id
            ? `${CONFLUENCE_URL}pages/viewpage.action?pageId=${id}`
            : CONFLUENCE_URL;
        window.open(url, '_blank', 'noopener,noreferrer');
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <h2 className="text-lg font-semibold text-slate-900">Confluence 文档</h2>
                <a
                    href={CONFLUENCE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-primary inline-flex items-center gap-2"
                >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                        />
                    </svg>
                    在 Confluence 中打开
                </a>
            </div>

            <div className="card p-4">
                <p className="mb-3 text-sm text-slate-600">
                    输入 Page ID 或 Confluence 链接，通过服务端凭证免登录查看内容
                </p>
                <div className="flex flex-wrap gap-2">
                    <input
                        type="text"
                        placeholder="如：498440014 或 https://doc.huanleguang.com/pages/viewpage.action?pageId=498440014"
                        className="input-base max-w-lg flex-1"
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleFetch()}
                    />
                    <button type="button" className="btn-primary" onClick={handleFetch}>
                        获取
                    </button>
                </div>
            </div>

            {error && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                    {error}
                </div>
            )}

            {loading && (
                <div className="flex items-center gap-2 text-slate-500">
                    <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-primary-500 border-t-transparent" />
                    加载中…
                </div>
            )}

            {data && (
                <div className="card overflow-hidden">
                    <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
                        <h3 className="font-semibold text-slate-900">{data.title}</h3>
                        <button
                            type="button"
                            className="mt-2 text-sm text-primary-600 hover:underline"
                            onClick={openInConfluence}
                        >
                            在 Confluence 中打开此页 →
                        </button>
                    </div>
                    <div
                        className="confluence-body max-w-none p-6 text-slate-700"
                        dangerouslySetInnerHTML={{ __html: data.html }}
                    />
                </div>
            )}
        </div>
    );
}
