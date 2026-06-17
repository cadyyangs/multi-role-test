import Link from 'next/link';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

function statusLabel(status: string) {
    if (status === 'done') return '已完成';
    if (status === 'archived') return '已归档';
    return '进行中';
}

function statusClass(status: string) {
    if (status === 'done') return 'bg-emerald-50 text-emerald-700';
    if (status === 'archived') return 'bg-slate-100 text-slate-600';
    return 'bg-sky-50 text-sky-700';
}

function decisionForRuns(runs: Array<{
    contractExecutions: Array<{
        conclusion: string;
        reviewStatus: string;
        defectStatus: string | null;
    }>;
}>) {
    const executions = runs.flatMap((run) => run.contractExecutions);
    const activeBugs = executions.filter(
        (item) =>
            item.reviewStatus === 'bug_confirmed' &&
            !['fixed', 'closed', 'rejected'].includes(item.defectStatus || '')
    );
    if (activeBugs.length > 0) {
        return { label: 'No-Go', className: 'bg-red-50 text-red-700', note: `${activeBugs.length} 个缺陷未闭环` };
    }
    const pending = executions.filter(
        (item) =>
            item.reviewStatus === 'pending' &&
            ['fail', 'uncertain'].includes(item.conclusion)
    );
    if (pending.length > 0) {
        return { label: 'Needs Review', className: 'bg-amber-50 text-amber-700', note: `${pending.length} 项待确认` };
    }
    if (executions.length === 0) {
        return { label: '未验证', className: 'bg-slate-100 text-slate-600', note: '还没有契约执行结果' };
    }
    return { label: 'Go', className: 'bg-emerald-50 text-emerald-700', note: '当前验证无阻塞' };
}

function compactText(text: string | null | undefined, fallback = '暂无需求正文') {
    const value = text?.trim();
    if (!value) return fallback;
    return value.length > 140 ? `${value.slice(0, 140)}...` : value;
}

export default async function RequirementsPage() {
    const requirements = await prisma.requirement.findMany({
        orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
        take: 100,
        include: {
            qualityContracts: {
                orderBy: [{ level: 'asc' }, { updatedAt: 'desc' }],
                select: {
                    id: true,
                    code: true,
                    title: true,
                    level: true,
                    status: true,
                    isActive: true,
                    _count: {
                        select: {
                            testCases: true,
                            executions: true,
                        },
                    },
                },
            },
            testRuns: {
                orderBy: { startTime: 'desc' },
                take: 5,
                include: {
                    contractExecutions: {
                        select: {
                            conclusion: true,
                            reviewStatus: true,
                            defectStatus: true,
                        },
                    },
                    _count: {
                        select: {
                            results: true,
                            contractExecutions: true,
                        },
                    },
                },
            },
            _count: {
                select: {
                    qualityContracts: true,
                    testRuns: true,
                },
            },
        },
    });

    const summary = {
        requirements: requirements.length,
        contracts: requirements.reduce((sum, item) => sum + item._count.qualityContracts, 0),
        runs: requirements.reduce((sum, item) => sum + item._count.testRuns, 0),
        blocked: requirements.filter((item) => decisionForRuns(item.testRuns).label !== 'Go').length,
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-slate-900">需求工作台</h1>
                    <p className="mt-1 text-slate-600">
                        以需求为主轴沉淀质量契约、测试任务、验证报告和发版结论。
                    </p>
                </div>
                <Link href="/quality-contracts" className="btn-primary">
                    从需求生成契约
                </Link>
            </div>

            <div className="grid gap-3 md:grid-cols-4">
                <div className="card p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">需求数</p>
                    <p className="mt-1 text-xl font-semibold text-slate-900">{summary.requirements}</p>
                </div>
                <div className="card p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">质量契约</p>
                    <p className="mt-1 text-xl font-semibold text-indigo-700">{summary.contracts}</p>
                </div>
                <div className="card p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">测试任务</p>
                    <p className="mt-1 text-xl font-semibold text-sky-700">{summary.runs}</p>
                </div>
                <div className="card p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">需关注</p>
                    <p className="mt-1 text-xl font-semibold text-amber-700">{summary.blocked}</p>
                </div>
            </div>

            {requirements.length === 0 ? (
                <div className="card p-5 text-sm text-slate-500">
                    还没有需求记录。先在质量契约页粘贴需求生成契约，导入时会自动沉淀到这里。
                </div>
            ) : (
                <div className="space-y-3">
                    {requirements.map((requirement) => {
                        const decision = decisionForRuns(requirement.testRuns);
                        const latestRun = requirement.testRuns[0];
                        const testRunHref = `/test-runs/create?requirementId=${encodeURIComponent(requirement.id)}&requirementTitle=${encodeURIComponent(requirement.title)}&taskName=${encodeURIComponent(requirement.title)}&taskDescription=${encodeURIComponent(requirement.content || requirement.source || requirement.title)}`;
                        const detailHref = `/requirements/${encodeURIComponent(requirement.id)}`;
                        const reportsHref = `/contract-reports?requirementId=${encodeURIComponent(requirement.id)}`;
                        const decisionHref = `/release-decisions?requirementId=${encodeURIComponent(requirement.id)}`;

                        return (
                            <section key={requirement.id} className="card p-4">
                                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                                    <div className="min-w-0 flex-1">
                                        <div className="mb-2 flex flex-wrap items-center gap-2">
                                            <span className="font-mono text-xs font-semibold text-indigo-700">
                                                {requirement.key}
                                            </span>
                                            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusClass(requirement.status)}`}>
                                                {statusLabel(requirement.status)}
                                            </span>
                                            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${decision.className}`}>
                                                {decision.label}
                                            </span>
                                            {requirement.platform && (
                                                <span className="badge-slate">{requirement.platform}</span>
                                            )}
                                        </div>
                                        <h2 className="text-lg font-semibold text-slate-900">
                                            <Link href={detailHref} className="hover:text-primary-700 hover:underline">
                                                {requirement.title}
                                            </Link>
                                        </h2>
                                        <p className="mt-1 max-w-4xl text-sm leading-6 text-slate-600">
                                            {compactText(requirement.content || requirement.source)}
                                        </p>
                                        <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-600">
                                            <span className="rounded-full bg-slate-100 px-2.5 py-1">
                                                契约 {requirement._count.qualityContracts}
                                            </span>
                                            <span className="rounded-full bg-slate-100 px-2.5 py-1">
                                                测试 {requirement._count.testRuns}
                                            </span>
                                            <span className="rounded-full bg-slate-100 px-2.5 py-1">
                                                {decision.note}
                                            </span>
                                            {latestRun && (
                                                <span className="rounded-full bg-slate-100 px-2.5 py-1">
                                                    最近运行 {latestRun.runId} · {latestRun.passRate.toFixed(1)}%
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                    <div className="flex shrink-0 flex-wrap gap-2">
                                        <Link href={detailHref} className="btn-primary px-3 py-2">
                                            详情
                                        </Link>
                                        <Link href={testRunHref} className="btn-secondary px-3 py-2">
                                            创建测试
                                        </Link>
                                        <Link href={reportsHref} className="btn-secondary px-3 py-2">
                                            验证报告
                                        </Link>
                                        <Link href={decisionHref} className="btn-secondary px-3 py-2">
                                            发版决策
                                        </Link>
                                    </div>
                                </div>
                            </section>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
