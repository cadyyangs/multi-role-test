'use client';

/**
 * 缺陷分析：线上bug分析、质量大盘
 */
import { useState } from 'react';

type DefectTab = 'online-bug' | 'quality-dashboard';

const QUALITY_DASHBOARD_URL =
    'https://pingcode.intra.gaoding.com/insight/views/HLG/dashboards/0rclt9EX';

export default function DefectAnalysisPage() {
    const [tab, setTab] = useState<DefectTab>('quality-dashboard');

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                    缺陷分析
                </h1>
                <p className="mt-1 text-slate-600">
                    线上bug分析、质量大盘
                </p>
            </div>

            <div className="card overflow-hidden">
                <div className="flex border-b border-slate-200">
                    <button
                        type="button"
                        onClick={() => setTab('online-bug')}
                        className={`px-6 py-3 text-sm font-medium transition-colors ${
                            tab === 'online-bug'
                                ? 'border-b-2 border-primary-600 text-primary-600'
                                : 'text-slate-600 hover:bg-slate-50'
                        }`}
                    >
                        线上bug分析
                    </button>
                    <button
                        type="button"
                        onClick={() => setTab('quality-dashboard')}
                        className={`px-6 py-3 text-sm font-medium transition-colors ${
                            tab === 'quality-dashboard'
                                ? 'border-b-2 border-primary-600 text-primary-600'
                                : 'text-slate-600 hover:bg-slate-50'
                        }`}
                    >
                        质量大盘
                    </button>
                </div>
                <div className="min-h-[520px]">
                    {tab === 'online-bug' && (
                        <div className="p-6 text-slate-600">
                            <p className="text-sm">线上 Bug 分析功能开发中，敬请期待。</p>
                        </div>
                    )}
                    {tab === 'quality-dashboard' && (
                        <div className="flex flex-col">
                            <div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-amber-50/80 px-4 py-3">
                                <p className="text-sm text-amber-800">
                                    内嵌页面无法完成扫码登录，如需登录请点击下方按钮在新窗口打开
                                </p>
                                <a
                                    href={QUALITY_DASHBOARD_URL}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="shrink-0 rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-amber-700"
                                >
                                    在新窗口打开质量大盘
                                </a>
                            </div>
                            <iframe
                                src={QUALITY_DASHBOARD_URL}
                                title="质量大盘"
                                className="h-[600px] w-full border-0"
                                sandbox="allow-same-origin allow-scripts allow-forms allow-popups"
                            />
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
