import Link from 'next/link';
import { prisma } from '@/lib/db';
import { countCursorAgents } from '@/lib/cursor-agents';

export const dynamic = 'force-dynamic';

const modules = [
    {
        title: '测试资产',
        desc: '测试用例、问题SOP、平台规则等资产',
        href: 'https://doc.huanleguang.com/pages/viewpage.action?pageId=113776761',
        icon: 'asset',
        external: true,
    },
    { title: '平台知识库', desc: '淘宝、天猫、抖音、京东、微信小店、拼多多、快手', href: '/rules', icon: 'rules' },
    { title: '智能生成测试用例', desc: '接入 Cursor /test-case，导入入库，模块筛选', href: '/test-cases', icon: 'case' },
    { title: '问题SOP', desc: '用户支持反馈问题收集录入', href: '/problem-scenarios', icon: 'sop' },
    { title: '我的agent', desc: '本机 Cursor Subagent（~/.cursor/agents）', href: '/my-agents', icon: 'agent' },
    { title: '智能排查', desc: '基于问题SOP的 AI 匹配排查', href: '/service-agent', icon: 'agent' },
    { title: '缺陷分析', desc: '线上bug分析、质量大盘', href: '/defect-analysis', icon: 'defect' },
    { title: '自动化回归', desc: '核心功能自动化回归', href: '/automation-regression', icon: 'auto' },
    { title: '排查工具', desc: 'schema 查询、CSV 导入定位等快捷工具', href: '/troubleshoot-tools', icon: 'tools' },
];

export default async function DashboardPage() {
    let ruleCount = 0;
    let scenarioCount = 0;
    let caseCount = 0;
    let inAgentCount = 0;
    let myAgentCount = 0;
    try {
        [ruleCount, scenarioCount, caseCount, inAgentCount] = await Promise.all([
            prisma.rule.count(),
            prisma.problemScenario.count(),
            prisma.testCase.count(),
            prisma.problemScenario.count({ where: { inAgent: true } }),
        ]);
    } catch {
        // 未执行 db push 时忽略
    }
    try {
        myAgentCount = await countCursorAgents();
    } catch {
        // 读本地 agent 目录失败时忽略
    }
    const counts = [0, ruleCount, caseCount, scenarioCount, myAgentCount, inAgentCount, 0, 0, 0];

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                    智能测试管理
                </h1>
            </div>

            <div>
                <h2 className="mb-4 text-lg font-semibold text-slate-900">功能模块</h2>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {modules.map((m, i) => {
                        const cardClass =
                            'group card flex flex-col overflow-hidden p-5 transition-all hover:shadow-card-hover';
                        const content = (
                            <>
                                <div className="mb-3 flex items-center justify-between">
                                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-100 text-primary-600">
                                        <svg
                                            className="h-4 w-4"
                                            fill="none"
                                            stroke="currentColor"
                                            viewBox="0 0 24 24"
                                        >
                                            <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                strokeWidth={2}
                                                d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
                                            />
                                        </svg>
                                    </span>
                                    <span className="text-xl font-bold tabular-nums text-slate-900 group-hover:text-primary-600">
                                        {counts[i] ?? 0}
                                    </span>
                                </div>
                                <h3 className="font-semibold text-slate-900">{m.title}</h3>
                                <p className="mt-1 text-sm text-slate-500">{m.desc}</p>
                            </>
                        );
                        return (m as { external?: boolean }).external ? (
                            <a
                                key={m.href}
                                href={m.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={cardClass}
                            >
                                {content}
                            </a>
                        ) : (
                            <Link key={m.href} href={m.href} className={cardClass}>
                                {content}
                            </Link>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
