'use client';

/**
 * 智能排查：基于问题SOP，调用 LLM 给出排查结论
 */
import { useState } from 'react';
import Link from 'next/link';
import { renderSopContent } from '@/lib/render-sop';

type MatchedScenario = {
    id: string;
    code: string;
    title: string;
    platform?: string;
    module?: string;
    sopContent: string;
    commands: string | null;
    links: string | null;
};

type TroubleshootResult = {
    success: boolean;
    data?: {
        matchedScenarios: MatchedScenario[];
        inAgentCoverage: number;
        summary: string;
        llmConclusion?: string;
    };
    error?: string;
};

export default function ServiceAgentPage() {
    const [query, setQuery] = useState('');
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<TroubleshootResult | null>(null);

    const handleSubmit = async () => {
        if (!query.trim()) {
            alert('请输入问题描述');
            return;
        }
        setLoading(true);
        setResult(null);
        try {
            const res = await fetch('/api/service-agent/troubleshoot', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ query: query.trim() }),
            });
            const data = (await res.json()) as TroubleshootResult;
            setResult(data);
        } catch (e) {
            setResult({ success: false, error: String(e) });
        } finally {
            setLoading(false);
        }
    };

    const matched = result?.success && result.data ? result.data.matchedScenarios : [];
    const coverage = result?.success && result.data ? result.data.inAgentCoverage : 0;
    const summary = result?.success && result.data ? result.data.summary : '';
    const llmConclusion = result?.success && result.data ? result.data.llmConclusion : '';

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                    智能排查
                </h1>
                <p className="mt-1 text-slate-600">
                    输入问题描述，基于问题SOP 调用 LLM 给出排查结论
                </p>
            </div>

            <div className="card mb-6 p-6">
                <h2 className="mb-4 font-semibold text-slate-900">问题描述</h2>
                <textarea
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="输入或粘贴问题描述、工单内容、关键词..."
                    className="input-base mb-4 min-h-[140px]"
                    rows={6}
                />
                <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={loading}
                    className="btn-primary disabled:opacity-50"
                >
                    {loading ? '分析中...' : '匹配排查 SOP'}
                </button>
            </div>

            {result && !result.success && (
                <div className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">
                    {result.error}
                </div>
            )}

            {result?.success && (
                <>
                    {llmConclusion && (
                        <div className="card mb-6 border-primary-200 bg-primary-50/50 p-6">
                            <h2 className="mb-3 font-semibold text-slate-900">LLM 排查结论</h2>
                            <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
                                {llmConclusion}
                            </div>
                        </div>
                    )}
                    <div className="card mb-6 p-6">
                        <h2 className="mb-2 font-semibold text-slate-900">匹配结果</h2>
                        <p className="mb-2 text-sm text-slate-600">{summary}</p>
                        <p className="text-sm text-slate-500">
                            已纳入场景数：{coverage}
                        </p>
                    </div>

                    {matched.length > 0 && (
                        <div className="space-y-6">
                            {matched.map((s) => (
                                <div key={s.id} className="card overflow-hidden p-6">
                                    <h3 className="mb-2 font-semibold text-slate-900">
                                        {s.title}
                                        <span className="ml-2 font-normal text-slate-500">
                                            （{s.code}）
                                        </span>
                                    </h3>
                                    <p className="mb-4">
                                        {(s.platform || s.module) && (
                                            <>
                                                {s.platform && (
                                                    <span className="badge-slate mr-1">{s.platform}</span>
                                                )}
                                                {s.module && (
                                                    <span className="badge-slate">{s.module}</span>
                                                )}
                                            </>
                                        )}
                                    </p>
                                    <div
                                        className="mb-4 rounded-lg border border-slate-200 bg-slate-50/80 p-4 text-sm text-slate-700 [&_img]:my-2 [&_img]:max-w-full [&_img]:rounded [&_img]:border [&_img]:border-slate-200"
                                        dangerouslySetInnerHTML={{
                                            __html: renderSopContent(s.sopContent),
                                        }}
                                    />
                                    {s.commands && (
                                        <div className="mb-4">
                                            <h4 className="mb-2 text-sm font-medium text-slate-700">
                                                命令/脚本
                                            </h4>
                                            <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900 p-4 font-mono text-sm text-slate-100">
                                                {s.commands}
                                            </pre>
                                        </div>
                                    )}
                                    {s.links && (
                                        <p className="text-sm text-primary-600">{s.links}</p>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}

                    {matched.length === 0 && coverage > 0 && (
                        <div className="card border-amber-200 bg-amber-50/80 p-6 text-amber-800">
                            <p className="mb-2 font-medium">未匹配到相关 SOP</p>
                            <p className="text-sm">
                                可前往
                                <Link
                                    href="/problem-scenarios"
                                    className="font-medium text-primary-600 hover:underline"
                                >
                                    问题SOP
                                </Link>
                                补充场景并标记「纳入智能排查」。
                            </p>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
