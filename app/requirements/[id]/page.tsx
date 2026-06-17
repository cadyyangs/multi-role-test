import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

type DecisionStatus = 'GO' | 'NO_GO' | 'NEEDS_REVIEW';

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

function decisionText(status: DecisionStatus) {
    if (status === 'GO') return 'Go';
    if (status === 'NO_GO') return 'No-Go';
    return 'Needs Review';
}

function decisionClass(status: DecisionStatus) {
    if (status === 'GO') return 'border-emerald-200 bg-emerald-50 text-emerald-800';
    if (status === 'NO_GO') return 'border-red-200 bg-red-50 text-red-800';
    return 'border-amber-200 bg-amber-50 text-amber-800';
}

function runStatusClass(status: string) {
    if (status === 'success') return 'bg-emerald-50 text-emerald-700';
    if (status === 'failure') return 'bg-red-50 text-red-700';
    return 'bg-amber-50 text-amber-700';
}

function runStatusLabel(status: string) {
    if (status === 'success') return '成功';
    if (status === 'failure') return '失败';
    return '执行中';
}

function methodLabel(method: string) {
    if (method === 'code_review') return '代码走查';
    if (method === 'api_test') return '接口测试';
    if (method === 'ui_test') return 'UI测试';
    return method;
}

function parseMethods(raw: string): string[] {
    try {
        const parsed = JSON.parse(raw) as unknown;
        return Array.isArray(parsed)
            ? parsed.map((item) => String(item)).filter(Boolean)
            : [];
    } catch {
        return [];
    }
}

function compactText(value: string | null | undefined, max = 220) {
    const text = value?.trim();
    if (!text) return '暂无需求正文';
    return text.length > max ? `${text.slice(0, max)}...` : text;
}

function conclusionClass(conclusion: string) {
    if (conclusion === 'pass') return 'bg-emerald-50 text-emerald-700';
    if (conclusion === 'fail') return 'bg-red-50 text-red-700';
    if (conclusion === 'uncertain') return 'bg-amber-50 text-amber-700';
    return 'bg-slate-100 text-slate-600';
}

export default async function RequirementDetailPage({
    params,
}: {
    params: { id: string };
}) {
    const decodedId = decodeURIComponent(params.id);
    const requirement = await prisma.requirement.findFirst({
        where: {
            OR: [
                { id: decodedId },
                { key: decodedId },
            ],
        },
        include: {
            qualityContracts: {
                orderBy: [{ level: 'asc' }, { updatedAt: 'desc' }],
                include: {
                    testCases: {
                        orderBy: [{ priority: 'asc' }, { updatedAt: 'desc' }],
                        take: 6,
                        select: {
                            caseId: true,
                            title: true,
                            priority: true,
                        },
                    },
                    executions: {
                        orderBy: { createdAt: 'desc' },
                        take: 3,
                        select: {
                            conclusion: true,
                            verificationMethod: true,
                            confidence: true,
                            createdAt: true,
                            runId: true,
                        },
                    },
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
                take: 20,
                include: {
                    contractExecutions: {
                        orderBy: { createdAt: 'desc' },
                        include: {
                            contract: {
                                select: {
                                    code: true,
                                    title: true,
                                    module: true,
                                },
                            },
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

    if (!requirement) {
        notFound();
    }

    const executions = requirement.testRuns.flatMap((run) =>
        run.contractExecutions.map((execution) => ({
            ...execution,
            testRun: run,
        }))
    );
    const activeBugs = executions.filter(
        (item) =>
            item.reviewStatus === 'bug_confirmed' &&
            !['fixed', 'closed', 'rejected'].includes(item.defectStatus || '')
    );
    const pendingFails = executions.filter(
        (item) => item.reviewStatus === 'pending' && item.conclusion === 'fail'
    );
    const pendingUncertain = executions.filter(
        (item) => item.reviewStatus === 'pending' && item.conclusion === 'uncertain'
    );
    const passedExecutions = executions.filter((item) => item.conclusion === 'pass');
    const attentionItems = [...activeBugs, ...pendingFails, ...pendingUncertain].slice(0, 8);

    let decision: DecisionStatus = executions.length === 0 ? 'NEEDS_REVIEW' : 'GO';
    const rationale: string[] = [];
    if (executions.length === 0) {
        rationale.push('该需求还没有契约验证结果，不能给出 Go 结论。');
    }
    if (activeBugs.length > 0) {
        decision = 'NO_GO';
        rationale.push(`存在 ${activeBugs.length} 条已确认且尚未闭环的缺陷。`);
    }
    if (pendingFails.length > 0 && decision !== 'NO_GO') {
        decision = 'NEEDS_REVIEW';
        rationale.push(`存在 ${pendingFails.length} 条失败项尚未人工处理。`);
    }
    if (pendingUncertain.length > 0 && decision === 'GO') {
        decision = 'NEEDS_REVIEW';
        rationale.push(`存在 ${pendingUncertain.length} 条待确认项尚未处理。`);
    }
    if (rationale.length === 0) {
        rationale.push('当前没有已确认 Bug，且失败/待确认项已处理完毕。');
    }

    const activeContracts = requirement.qualityContracts.filter((item) => item.isActive).length;
    const linkedCaseCount = requirement.qualityContracts.reduce(
        (sum, item) => sum + item._count.testCases,
        0
    );
    const latestRun = requirement.testRuns[0];
    const createRunHref = `/test-runs/create?requirementId=${encodeURIComponent(requirement.id)}&requirementTitle=${encodeURIComponent(requirement.title)}&taskName=${encodeURIComponent(requirement.title)}&taskDescription=${encodeURIComponent(requirement.content || requirement.source || requirement.title)}`;
    const reportHref = `/contract-reports?requirementId=${encodeURIComponent(requirement.id)}`;
    const releaseHref = `/release-decisions?requirementId=${encodeURIComponent(requirement.id)}`;

    return (
        <div className="space-y-6">
            <div>
                <Link href="/requirements" className="text-sm font-medium text-primary-700 hover:underline">
                    返回需求工作台
                </Link>
            </div>

            <section className="card p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1">
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-indigo-700">
                                {requirement.key}
                            </span>
                            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusClass(requirement.status)}`}>
                                {statusLabel(requirement.status)}
                            </span>
                            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${decisionClass(decision)}`}>
                                {decisionText(decision)}
                            </span>
                            {requirement.platform && <span className="badge-slate">{requirement.platform}</span>}
                        </div>
                        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                            {requirement.title}
                        </h1>
                        <p className="mt-2 max-w-4xl whitespace-pre-wrap text-sm leading-6 text-slate-600">
                            {compactText(requirement.content || requirement.source)}
                        </p>
                        {requirement.source && (
                            <p className="mt-2 text-xs text-slate-500">来源：{requirement.source}</p>
                        )}
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                        <Link href={createRunHref} className="btn-primary px-3 py-2">
                            创建测试
                        </Link>
                        <Link href={reportHref} className="btn-secondary px-3 py-2">
                            验证报告
                        </Link>
                        <Link href={releaseHref} className="btn-secondary px-3 py-2">
                            发版决策
                        </Link>
                    </div>
                </div>
            </section>

            <div className="grid gap-3 md:grid-cols-4">
                <Metric label="质量契约" value={requirement._count.qualityContracts} />
                <Metric label="已启用契约" value={activeContracts} tone="green" />
                <Metric label="关联用例" value={linkedCaseCount} tone="sky" />
                <Metric label="测试任务" value={requirement._count.testRuns} tone="indigo" />
            </div>

            <section className={`rounded-lg border p-5 ${decisionClass(decision)}`}>
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                        <p className="text-xs font-medium uppercase tracking-wide">Release Decision</p>
                        <h2 className="mt-1 text-2xl font-bold">{decisionText(decision)}</h2>
                        <div className="mt-3 space-y-1 text-sm">
                            {rationale.map((item, index) => (
                                <p key={`${item}-${index}`}>{item}</p>
                            ))}
                        </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <DecisionMetric label="通过验证" value={passedExecutions.length} />
                        <DecisionMetric label="未闭环 Bug" value={activeBugs.length} />
                        <DecisionMetric label="失败待处理" value={pendingFails.length} />
                        <DecisionMetric label="待确认项" value={pendingUncertain.length} />
                    </div>
                </div>
            </section>

            {attentionItems.length > 0 && (
                <section className="space-y-3">
                    <div>
                        <h2 className="text-lg font-semibold text-slate-900">待处理验证项</h2>
                        <p className="mt-1 text-sm text-slate-500">
                            优先闭环这些项，再回到发版决策。
                        </p>
                    </div>
                    <div className="grid gap-3">
                        {attentionItems.map((item) => (
                            <div key={item.id} className="card p-4">
                                <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="font-mono text-xs font-semibold text-indigo-700">
                                                {item.contract?.code || '-'}
                                            </span>
                                            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${conclusionClass(item.conclusion)}`}>
                                                {item.conclusion}
                                            </span>
                                            <span className="badge-slate">{methodLabel(item.verificationMethod)}</span>
                                            <span className="badge-slate">{item.testRun.runId}</span>
                                        </div>
                                        <h3 className="mt-2 text-sm font-semibold text-slate-900">
                                            {item.contract?.title || '未命名契约'}
                                        </h3>
                                        <p className="mt-1 text-sm text-slate-600">
                                            {item.evidence || '暂无证据摘要'}
                                        </p>
                                    </div>
                                    <Link
                                        href={`/test-runs/${encodeURIComponent(item.testRun.runId)}`}
                                        className="btn-secondary shrink-0 px-3 py-2"
                                    >
                                        打开报告
                                    </Link>
                                </div>
                            </div>
                        ))}
                    </div>
                </section>
            )}

            <section className="space-y-3">
                <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
                    <div>
                        <h2 className="text-lg font-semibold text-slate-900">质量契约</h2>
                        <p className="mt-1 text-sm text-slate-500">
                            该需求沉淀的规则、用例覆盖和最近验证。
                        </p>
                    </div>
                    <Link href="/quality-contracts" className="btn-secondary px-3 py-2">
                        管理契约
                    </Link>
                </div>

                {requirement.qualityContracts.length === 0 ? (
                    <div className="card p-4 text-sm text-slate-500">该需求还没有质量契约。</div>
                ) : (
                    <div className="grid gap-3">
                        {requirement.qualityContracts.map((contract) => {
                            const latestExecution = contract.executions[0];
                            return (
                                <div key={contract.id} className="card p-4">
                                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                                        <div className="min-w-0">
                                            <div className="mb-2 flex flex-wrap items-center gap-2">
                                                <span className="font-mono text-xs font-semibold text-indigo-700">
                                                    {contract.code}
                                                </span>
                                                <span className="badge-slate">{contract.level}</span>
                                                <span className="badge-slate">{contract.status}</span>
                                                <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                                                    contract.isActive
                                                        ? 'bg-emerald-50 text-emerald-700'
                                                        : 'bg-slate-100 text-slate-600'
                                                }`}>
                                                    {contract.isActive ? '自动执行' : '未启用'}
                                                </span>
                                            </div>
                                            <h3 className="text-base font-semibold text-slate-900">
                                                {contract.title}
                                            </h3>
                                            <p className="mt-1 text-sm text-slate-500">{contract.module}</p>
                                            <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-600">
                                                {parseMethods(contract.verificationMethods).map((method) => (
                                                    <span key={method} className="rounded-full bg-primary-50 px-2.5 py-1 font-medium text-primary-700">
                                                        {methodLabel(method)}
                                                    </span>
                                                ))}
                                                <span className="rounded-full bg-slate-100 px-2.5 py-1">
                                                    用例 {contract._count.testCases}
                                                </span>
                                                <span className="rounded-full bg-slate-100 px-2.5 py-1">
                                                    执行 {contract._count.executions}
                                                </span>
                                                {latestExecution && (
                                                    <span className={`rounded-full px-2.5 py-1 font-medium ${conclusionClass(latestExecution.conclusion)}`}>
                                                        最近 {latestExecution.conclusion} · {methodLabel(latestExecution.verificationMethod)}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                        <div className="flex shrink-0 flex-wrap gap-2">
                                            {contract.testCases.slice(0, 4).map((testCase) => (
                                                <span key={testCase.caseId} className="rounded bg-slate-50 px-2 py-1 font-mono text-xs text-slate-600">
                                                    {testCase.caseId}
                                                </span>
                                            ))}
                                            {contract._count.testCases > 4 && (
                                                <span className="rounded bg-slate-50 px-2 py-1 text-xs text-slate-500">
                                                    +{contract._count.testCases - 4}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </section>

            <section className="space-y-3">
                <div>
                    <h2 className="text-lg font-semibold text-slate-900">测试任务</h2>
                    <p className="mt-1 text-sm text-slate-500">
                        最近一次运行决定当前需求报告的默认判断。
                    </p>
                </div>
                {requirement.testRuns.length === 0 ? (
                    <div className="card p-4 text-sm text-slate-500">该需求还没有测试任务。</div>
                ) : (
                    <div className="grid gap-3">
                        {requirement.testRuns.map((run) => (
                            <div key={run.id} className="card p-4">
                                <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                                    <div className="min-w-0">
                                        <div className="mb-2 flex flex-wrap items-center gap-2">
                                            <span className="font-mono text-xs text-slate-600">{run.runId}</span>
                                            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${runStatusClass(run.status)}`}>
                                                {runStatusLabel(run.status)}
                                            </span>
                                            <span className="badge-slate">{run.environment}</span>
                                            <span className="badge-slate">{run.testType}</span>
                                            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">
                                                契约执行 {run._count.contractExecutions}
                                            </span>
                                        </div>
                                        <h3 className="text-base font-semibold text-slate-900">
                                            {run.taskName || '未命名任务'}
                                        </h3>
                                        <p className="mt-1 text-sm text-slate-500">
                                            {new Date(run.startTime).toLocaleString('zh-CN')} · 通过率 {run.passRate.toFixed(1)}%
                                        </p>
                                    </div>
                                    <Link href={`/test-runs/${encodeURIComponent(run.runId)}`} className="btn-secondary shrink-0 px-3 py-2">
                                        打开报告
                                    </Link>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </section>
        </div>
    );
}

function Metric({
    label,
    value,
    tone = 'slate',
}: {
    label: string;
    value: number;
    tone?: 'slate' | 'green' | 'sky' | 'indigo';
}) {
    const toneMap = {
        slate: 'text-slate-900',
        green: 'text-emerald-700',
        sky: 'text-sky-700',
        indigo: 'text-indigo-700',
    } as const;

    return (
        <div className="card p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
            <p className={`mt-1 text-xl font-semibold ${toneMap[tone]}`}>{value}</p>
        </div>
    );
}

function DecisionMetric({ label, value }: { label: string; value: number }) {
    return (
        <div className="rounded-lg border border-white/50 bg-white/50 p-4">
            <div className="text-xs opacity-70">{label}</div>
            <div className="mt-1 text-2xl font-semibold">{value}</div>
        </div>
    );
}
