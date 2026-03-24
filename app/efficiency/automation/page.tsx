import Link from 'next/link';

/**
 * 自动化回归 + 智能用例选择 - 高频迭代提效
 */
export default function AutomationPage() {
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
                    自动化回归 + 智能用例选择
                </h1>
                <p className="mt-1 text-slate-600">
                    应对高频迭代，回归测试压力大。目标：执行时长 4h→1.5h，覆盖率≥80%
                </p>
            </div>

            <div className="card p-6">
                <div className="mb-4 flex items-center gap-2">
                    <span className="badge bg-emerald-100 text-emerald-800">P0</span>
                    <span className="badge bg-slate-100 text-slate-600">规划中</span>
                </div>
                <div className="space-y-4 text-sm text-slate-600">
                    <p>
                        <strong>目标：</strong>核心流程自动化覆盖率≥80%，回归执行时长缩短60%。
                    </p>
                    <ul className="list-inside list-disc space-y-1">
                        <li>自动化回归：接口/E2E 用例沉淀，CI 触发</li>
                        <li>智能用例选择：按变更影响面筛选回归范围，减少无效执行</li>
                    </ul>
                    <p className="pt-4 text-slate-500">
                        轻量化阶段：可结合
                        <Link href="/rules" className="mx-1 text-primary-600 hover:underline">
                            规则知识库
                        </Link>
                        与
                        <Link href="/problem-scenarios" className="mx-1 text-primary-600 hover:underline">
                            问题场景 Top 10
                        </Link>
                        定义必测集与优先级。
                    </p>
                </div>
            </div>
        </div>
    );
}
