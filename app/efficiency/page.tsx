import Link from 'next/link';

/**
 * 提效规划主入口 - 对应 Q1 业务痛点与提效机会
 */
const painPoints = [
    {
        title: '多平台对接',
        desc: '抖音、1688、淘宝等',
        challenge: '接口依赖多，联调成本高',
        opportunity: '智能Mock + 契约测试',
        href: '/efficiency/mock-contract',
    },
    {
        title: '高频迭代',
        desc: '电商节奏快',
        challenge: '回归测试压力大',
        opportunity: '自动化回归 + 智能用例选择',
        href: '/efficiency/automation',
    },
    {
        title: '数据敏感',
        desc: '商品信息、价格',
        challenge: '造数复杂，数据污染风险',
        opportunity: '智能造数 + 数据隔离',
        href: '/efficiency/test-data',
    },
    {
        title: 'UI交互复杂',
        desc: '富文本编辑、批量操作',
        challenge: '手工测试耗时',
        opportunity: '视觉AI测试 + 流量回放',
        href: '/efficiency/visual-playback',
    },
];

export default function EfficiencyPage() {
    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                    提效规划
                </h1>
                <p className="mt-1 text-slate-600">
                    业务痛点与提效能力映射，点击进入各模块
                </p>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-sm">
                    <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/80">
                            <th className="px-4 py-3 font-medium text-slate-700">
                                业务特性
                            </th>
                            <th className="px-4 py-3 font-medium text-slate-700">
                                测试挑战
                            </th>
                            <th className="px-4 py-3 font-medium text-slate-700">
                                提效机会
                            </th>
                            <th className="px-4 py-3 font-medium text-slate-700">
                                操作
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {painPoints.map((p) => (
                            <tr
                                key={p.href}
                                className="border-b border-slate-100 transition-colors hover:bg-slate-50/50"
                            >
                                <td className="px-4 py-4">
                                    <Link
                                        href={p.href}
                                        className="font-medium text-slate-900 hover:text-primary-600"
                                    >
                                        {p.title}
                                    </Link>
                                    <p className="mt-0.5 text-xs text-slate-500">
                                        {p.desc}
                                    </p>
                                </td>
                                <td className="px-4 py-4 text-slate-600">{p.challenge}</td>
                                <td className="px-4 py-4 font-medium text-primary-600">
                                    {p.opportunity}
                                </td>
                                <td className="px-4 py-4">
                                    <Link
                                        href={p.href}
                                        className="text-primary-600 hover:underline"
                                    >
                                        进入 →
                                    </Link>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
