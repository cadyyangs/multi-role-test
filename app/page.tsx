import Link from 'next/link';
import { prisma } from '@/lib/db';
import { countSkills } from '@/lib/skills';

export const dynamic = 'force-dynamic';

type ModuleIconKey =
    | 'rules'
    | 'contract'
    | 'report'
    | 'decision'
    | 'case'
    | 'sop'
    | 'agent'
    | 'auto'
    | 'trend'
    | 'defect'
    | 'troubleshoot';

const modules: {
    title: string;
    desc: string;
    href: string;
    icon: ModuleIconKey;
    metricKey?: string;
    accent: {
        iconWrap: string;
        glow: string;
    };
}[] = [
    {
        title: '我的 skill',
        desc: '本机 Cursor Subagent（~/.cursor/agents）',
        href: '/my-agents',
        icon: 'agent',
        metricKey: 'skillCount',
        accent: { iconWrap: 'bg-cyan-100 text-cyan-700', glow: 'group-hover:shadow-cyan-500/25' },
    },
    {
        title: '质量契约',
        desc: '管理业务规则、验证方案与边界提示',
        href: '/quality-contracts',
        icon: 'contract',
        metricKey: 'contractCount',
        accent: { iconWrap: 'bg-teal-100 text-teal-700', glow: 'group-hover:shadow-teal-500/25' },
    },
    {
        title: '验证报告',
        desc: '按运行聚合查看契约验证结论与审查重点',
        href: '/contract-reports',
        icon: 'report',
        metricKey: 'contractExecutionRunCount',
        accent: { iconWrap: 'bg-lime-100 text-lime-700', glow: 'group-hover:shadow-lime-500/25' },
    },
    {
        title: '发版决策',
        desc: '聚合阻塞项、待确认项并输出 Go / No-Go 建议',
        href: '/release-decisions',
        icon: 'decision',
        metricKey: 'pendingDecisionCount',
        accent: { iconWrap: 'bg-rose-100 text-rose-700', glow: 'group-hover:shadow-rose-500/25' },
    },
    {
        title: 'AI 用例',
        desc: '接入 Cursor /test-case，智能生成测试用例',
        href: '/test-cases',
        icon: 'case',
        metricKey: 'caseCount',
        accent: { iconWrap: 'bg-violet-100 text-violet-600', glow: 'group-hover:shadow-violet-500/25' },
    },
    {
        title: 'AI-test',
        desc: '核心功能自动化回归测试',
        href: '/test-runs',
        icon: 'auto',
        metricKey: 'testRunTotal',
        accent: { iconWrap: 'bg-emerald-100 text-emerald-700', glow: 'group-hover:shadow-emerald-500/25' },
    },
    {
        title: '趋势分析',
        desc: '测试质量趋势图表',
        href: '/test-trends',
        icon: 'trend',
        metricKey: 'testRunsLast30Days',
        accent: { iconWrap: 'bg-sky-100 text-sky-700', glow: 'group-hover:shadow-sky-500/25' },
    },
    {
        title: '质量分析',
        desc: 'PingCode 缺陷与质量指标，季度/年度与同比',
        href: '/quality-analysis',
        icon: 'defect',
        accent: { iconWrap: 'bg-rose-100 text-rose-700', glow: 'group-hover:shadow-rose-500/20' },
    },
    {
        title: '知识库',
        desc: '淘宝、天猫、抖音、小红书、京东、微信小店、拼多多、快手',
        href: '/rules',
        icon: 'rules',
        metricKey: 'ruleCount',
        accent: { iconWrap: 'bg-indigo-100 text-indigo-600', glow: 'group-hover:shadow-indigo-500/25' },
    },
    {
        title: '逛答答',
        desc: '粘贴钉钉问题原文，自动解析字段、生成回复，并支持高级分析',
        href: '/guangdada',
        icon: 'troubleshoot',
        metricKey: 'knowledgeCoverage',
        accent: { iconWrap: 'bg-fuchsia-100 text-fuchsia-700', glow: 'group-hover:shadow-fuchsia-500/20' },
    },
];

function ModuleGlyph({ name }: { name: ModuleIconKey }) {
    const common = 'h-4 w-4';
    switch (name) {
        case 'rules':
            return (
                <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
                    />
                </svg>
            );
        case 'case':
            return (
                <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"
                    />
                </svg>
            );
        case 'contract':
            return (
                <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M8 7h8M8 11h8M8 15h5M7 3h10a2 2 0 012 2v14l-4-2-4 2-4-2-4 2V5a2 2 0 012-2h2z"
                    />
                </svg>
            );
        case 'report':
            return (
                <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M9 17v-6m3 6V7m3 10v-3m4 5H5a2 2 0 01-2-2V5a2 2 0 012-2h14a2 2 0 012 2v12a2 2 0 01-2 2z"
                    />
                </svg>
            );
        case 'sop':
            return (
                <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01"
                    />
                </svg>
            );
        case 'agent':
            return (
                <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z"
                    />
                </svg>
            );
        case 'auto':
            return (
                <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"
                    />
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                </svg>
            );
        case 'trend':
            return (
                <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"
                    />
                </svg>
            );
        case 'decision':
            return (
                <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M9 12l2 2 4-4m6-1a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                </svg>
            );
        case 'defect':
            return (
                <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                    />
                </svg>
            );
        case 'troubleshoot':
            return (
                <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                    />
                </svg>
            );
        default:
            return null;
    }
}

export default async function DashboardPage() {
    let ruleCount = 0;
    let contractCount = 0;
    let contractExecutionRunCount = 0;
    let pendingDecisionCount = 0;
    let caseCount = 0;
    let skillCount = 0;
    let testRunTotal = 0;
    /** 近 30 天测试运行次数（与趋势分析页默认统计窗口一致） */
    let testRunsLast30Days = 0;

    try {
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        [ruleCount, contractCount, contractExecutionRunCount, pendingDecisionCount, caseCount, testRunTotal, testRunsLast30Days] =
            await Promise.all([
                prisma.rule.count(),
                prisma.qualityContract.count(),
                prisma.testRun.count({
                    where: {
                        contractExecutions: {
                            some: {},
                        },
                    },
                }),
                prisma.qualityContractExecution.count({
                    where: {
                        reviewStatus: 'pending',
                        conclusion: { in: ['fail', 'uncertain'] },
                    },
                }),
                prisma.testCase.count(),
                prisma.testRun.count(),
                prisma.testRun.count({
                    where: { startTime: { gte: thirtyDaysAgo } },
                }),
            ]);
    } catch {
        // 未执行 db push 等异常时保持 0
    }
    try {
        skillCount = await countSkills();
    } catch {
        // 扫描 skill 目录失败时忽略
    }

    const metrics: Record<string, number> = {
        ruleCount,
        contractCount,
        contractExecutionRunCount,
        pendingDecisionCount,
        caseCount,
        skillCount,
        testRunTotal,
        testRunsLast30Days,
        knowledgeCoverage: ruleCount,
    };

    return (
        <div className="space-y-8">
            <div className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-gradient-to-br from-white via-indigo-50/[0.35] to-slate-50 px-5 py-8 shadow-sm sm:px-8 sm:py-10">
                <div
                    className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-primary-400/10 blur-3xl"
                    aria-hidden
                />
                <div
                    className="pointer-events-none absolute -bottom-20 -left-16 h-56 w-56 rounded-full bg-violet-400/10 blur-3xl"
                    aria-hidden
                />
                <div className="relative">
                    <p className="text-xs font-medium uppercase tracking-wider text-primary-600">Dashboard</p>
                    <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                        QA 工作室
                    </h1>
                    <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-600">
                        集中管理知识库、AI 用例、回归与质量分析，一站式完成测试工作流。
                    </p>
                </div>
            </div>

            <section className="space-y-4">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                        <h2 className="text-lg font-semibold tracking-tight text-slate-900">功能模块</h2>

                    </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5">
                    {modules.map((m, i) => {
                        const cardClass =
                            'group relative flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-5 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-primary-200/80 hover:shadow-card-hover';
                        const content = (
                            <>
                                <div className="mb-4 flex items-start justify-between gap-3">
                                    <span
                                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl shadow-sm ring-1 ring-black/5 transition-shadow duration-200 ${m.accent.iconWrap} ${m.accent.glow}`}
                                    >
                                        <ModuleGlyph name={m.icon} />
                                    </span>
                                    {m.title !== '质量分析' && (
                                        <span className="text-2xl font-bold tabular-nums leading-none text-slate-900 transition-colors group-hover:text-primary-600">
                                            {(m.metricKey ? metrics[m.metricKey] : 0) ?? 0}
                                        </span>
                                    )}
                                </div>
                                <h3 className="text-[0.9375rem] font-semibold leading-snug text-slate-900">
                                    {m.title}
                                </h3>
                                <p className="mt-1.5 text-xs leading-relaxed text-slate-500">{m.desc}</p>
                                <span className="mt-4 inline-flex items-center text-xs font-medium text-primary-600 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                                    进入
                                    <svg
                                        className="ml-0.5 h-3.5 w-3.5 translate-x-0 transition-transform group-hover:translate-x-0.5"
                                        fill="none"
                                        stroke="currentColor"
                                        viewBox="0 0 24 24"
                                        aria-hidden
                                    >
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth={2}
                                            d="M9 5l7 7-7 7"
                                        />
                                    </svg>
                                </span>
                            </>
                        );
                        return (
                            <Link key={m.href} href={m.href} className={cardClass}>
                                {content}
                            </Link>
                        );
                    })}
                </div>
            </section>
        </div>
    );
}
