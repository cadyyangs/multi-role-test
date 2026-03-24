import Link from 'next/link';

/**
 * 智能造数 + 数据隔离 - 数据敏感提效
 */
export default function TestDataPage() {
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
                    智能造数 + 数据隔离
                </h1>
                <p className="mt-1 text-slate-600">
                    应对商品信息、价格等数据敏感，造数复杂、数据污染风险
                </p>
            </div>

            <div className="card p-6">
                <div className="mb-4 flex items-center gap-2">
                    <span className="badge bg-amber-100 text-amber-800">P1</span>
                    <span className="badge bg-slate-100 text-slate-600">规划中</span>
                </div>
                <div className="space-y-4 text-sm text-slate-600">
                    <p>
                        <strong>目标：</strong>测试数据准备效率提升70%（30min→9min）。
                    </p>
                    <ul className="list-inside list-disc space-y-1">
                        <li>智能造数：按场景/平台规则一键生成测试数据</li>
                        <li>数据隔离：独立测试环境、数据打标，避免污染生产</li>
                    </ul>
                    <p className="pt-4 text-slate-500">
                        轻量化阶段：待建设。可先在
                        <Link href="/rules" className="mx-1 text-primary-600 hover:underline">
                            规则知识库
                        </Link>
                        沉淀各平台数据规范（标题长度、价格精度等）。
                    </p>
                </div>
            </div>
        </div>
    );
}
