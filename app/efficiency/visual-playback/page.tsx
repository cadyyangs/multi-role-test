import Link from 'next/link';

/**
 * 视觉AI测试 + 流量回放 - UI交互复杂提效
 */
export default function VisualPlaybackPage() {
    return (
        <div>
            <div className="mb-6">
                <Link
                    href="/efficiency"
                    className="text-sm text-slate-500 hover:text-primary-600"
                >
                    ← 提效规划
                </Link>
            </div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                    视觉AI测试 + 流量回放
                </h1>
                <p className="mt-1 text-slate-600">
                    应对富文本编辑、批量操作等复杂 UI 交互，手工测试耗时
                </p>
            </div>

            <div className="card p-6">
                <div className="mb-4 flex items-center gap-2">
                    <span className="badge bg-violet-100 text-violet-800">P1</span>
                    <span className="badge bg-slate-100 text-slate-600">规划中</span>
                </div>
                <div className="space-y-4 text-sm text-slate-600">
                    <p>
                        <strong>目标：</strong>减少手工 UI 测试耗时，提升缺陷发现左移比例。
                    </p>
                    <ul className="list-inside list-disc space-y-1">
                        <li>视觉AI测试：截图对比、UI 异常检测</li>
                        <li>流量回放：录制的真实操作流量回放验证</li>
                    </ul>
                    <p className="pt-4 text-slate-500">
                        轻量化阶段：待建设。可先梳理富文本、批量操作等高危交互场景到
                        <Link href="/problem-scenarios" className="mx-1 text-primary-600 hover:underline">
                            问题场景
                        </Link>
                        。
                    </p>
                </div>
            </div>
        </div>
    );
}
