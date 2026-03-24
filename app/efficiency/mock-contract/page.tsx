import Link from 'next/link';

/**
 * 智能Mock + 契约测试 - 多平台对接提效
 */
export default function MockContractPage() {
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
                    智能Mock + 契约测试
                </h1>
                <p className="mt-1 text-slate-600">
                    应对多平台对接（抖音、1688、淘宝等），接口依赖多、联调成本高
                </p>
            </div>

            <div className="card p-6">
                <div className="mb-4 flex items-center gap-2">
                    <span className="badge bg-blue-100 text-blue-800">规划中</span>
                </div>
                <div className="space-y-4 text-sm text-slate-600">
                    <p>
                        <strong>目标：</strong>通过 Mock 服务解耦依赖，通过契约测试保障接口兼容，降低联调成本。
                    </p>
                    <ul className="list-inside list-disc space-y-1">
                        <li>智能Mock：按平台/场景生成 Mock 数据，支持动态响应</li>
                        <li>契约测试：API 契约定义与校验，保障前后端/多端一致性</li>
                    </ul>
                    <p className="pt-4 text-slate-500">
                        轻量化阶段：待建设。可先沉淀各平台接口规范到
                        <Link href="/rules" className="mx-1 text-primary-600 hover:underline">
                            规则知识库
                        </Link>
                        。
                    </p>
                </div>
            </div>
        </div>
    );
}
