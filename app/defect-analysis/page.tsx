'use client';

/**
 * 缺陷分析：线上 bug 分析
 */
export default function DefectAnalysisPage() {
    return (
        <div className="p-4 sm:p-6 lg:p-8">
            <div className="mb-6">
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                    缺陷分析
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                    线上 Bug 分析
                </p>
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
                <div className="text-center py-12">
                    <div className="text-slate-400 mb-4">
                        <svg className="mx-auto h-16 w-16" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                        </svg>
                    </div>
                    <h2 className="text-lg font-semibold text-slate-900 mb-2">线上 Bug 分析</h2>
                    <p className="text-sm text-slate-600">功能开发中，敬请期待。</p>
                </div>
            </div>
        </div>
    );
}
