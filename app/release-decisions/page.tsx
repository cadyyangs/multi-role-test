import Link from 'next/link';
import { prisma } from '@/lib/db';
import { ENVIRONMENTS } from '@/lib/test-run-options';
import { syncPingCodeDefectStatuses } from '@/lib/pingcode-defect-sync';

export const dynamic = 'force-dynamic';

type DecisionStatus = 'GO' | 'NO_GO' | 'NEEDS_REVIEW';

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

export default async function ReleaseDecisionsPage({
    searchParams,
}: {
    searchParams?: {
        environment?: string;
        q?: string;
        scope?: string;
        sync?: string;
        pingcodeDays?: string;
        requirementId?: string;
    };
}) {
    const environment = searchParams?.environment?.trim() || '';
    const q = searchParams?.q?.trim() || '';
    const requirementId = searchParams?.requirementId?.trim() || '';
    const sync = searchParams?.sync?.trim() === '1';
    const pingcodeDaysRaw = searchParams?.pingcodeDays?.trim() || '120';
    const pingcodeDays = Number.isFinite(Number(pingcodeDaysRaw))
        ? Math.max(30, Math.min(365, Number(pingcodeDaysRaw)))
        : 120;
    const scopeRaw = searchParams?.scope?.trim() || '20';
    const scope = Number.isFinite(Number(scopeRaw)) ? Math.max(1, Math.min(100, Number(scopeRaw))) : 20;

    const syncResult = sync
        ? await syncPingCodeDefectStatuses({ days: pingcodeDays })
        : null;

    const [selectedRequirement, runs] = await Promise.all([
        requirementId
            ? prisma.requirement.findUnique({
                  where: { id: requirementId },
                  select: { id: true, key: true, title: true, source: true },
              })
            : Promise.resolve(null),
        prisma.testRun.findMany({
            where: {
                ...(requirementId ? { requirementId } : {}),
                ...(environment ? { environment } : {}),
                ...(q
                    ? {
                          OR: [
                              { runId: { contains: q } },
                              { taskName: { contains: q } },
                              { taskDescription: { contains: q } },
                          ],
                      }
                    : {}),
            },
            orderBy: { startTime: 'desc' },
            take: scope,
            include: {
                requirement: {
                    select: {
                        id: true,
                        key: true,
                        title: true,
                        source: true,
                    },
                },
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
            },
        }),
    ]);

    const relevantRuns = runs.filter((run) => run.contractExecutions.length > 0);
    const allExecutions = relevantRuns.flatMap((run) => run.contractExecutions);

    const activeConfirmedBugs = allExecutions.filter(
        (item) =>
            item.reviewStatus === 'bug_confirmed' &&
            !['fixed', 'closed', 'rejected'].includes(item.defectStatus || '')
    );
    const fixedOrClosedBugs = allExecutions.filter(
        (item) =>
            item.reviewStatus === 'bug_confirmed' &&
            ['fixed', 'closed'].includes(item.defectStatus || '')
    );
    const pendingFails = allExecutions.filter(
        (item) => item.reviewStatus === 'pending' && item.conclusion === 'fail'
    );
    const pendingUncertain = allExecutions.filter(
        (item) => item.reviewStatus === 'pending' && item.conclusion === 'uncertain'
    );

    let overallDecision: DecisionStatus = relevantRuns.length === 0 ? 'NEEDS_REVIEW' : 'GO';
    const rationale: string[] = [];

    if (relevantRuns.length === 0) {
        rationale.push('当前范围还没有契约验证报告，不能给出 Go 结论。');
    }
    if (activeConfirmedBugs.length > 0) {
        overallDecision = 'NO_GO';
        rationale.push(`存在 ${activeConfirmedBugs.length} 条已确认且尚未闭环的缺陷。`);
    }
    if (pendingFails.length > 0 && overallDecision !== 'NO_GO') {
        overallDecision = 'NEEDS_REVIEW';
        rationale.push(`存在 ${pendingFails.length} 条失败项尚未人工处理。`);
    }
    if (pendingUncertain.length > 0 && overallDecision === 'GO') {
        overallDecision = 'NEEDS_REVIEW';
        rationale.push(`存在 ${pendingUncertain.length} 条待确认项尚未处理。`);
    }
    if (rationale.length === 0) {
        rationale.push('当前没有已确认 Bug，且失败/待确认项已处理完毕。');
    }
    if (fixedOrClosedBugs.length > 0) {
        rationale.push(`有 ${fixedOrClosedBugs.length} 条已确认缺陷已回流为修复或关闭状态。`);
    }

    const latestRuns = relevantRuns.slice(0, 8).map((run) => {
        const confirmed = run.contractExecutions.filter(
            (item) =>
                item.reviewStatus === 'bug_confirmed' &&
                !['fixed', 'closed', 'rejected'].includes(item.defectStatus || '')
        );
        const resolved = run.contractExecutions.filter(
            (item) =>
                item.reviewStatus === 'bug_confirmed' &&
                ['fixed', 'closed'].includes(item.defectStatus || '')
        );
        const pending = run.contractExecutions.filter(
            (item) => item.reviewStatus === 'pending' && ['fail', 'uncertain'].includes(item.conclusion)
        );
        const failed = run.contractExecutions.filter((item) => item.conclusion === 'fail');
        const uncertain = run.contractExecutions.filter((item) => item.conclusion === 'uncertain');

        let decision: DecisionStatus = 'GO';
        if (confirmed.length > 0) decision = 'NO_GO';
        else if (pending.length > 0 || failed.length > 0 || uncertain.length > 0) decision = 'NEEDS_REVIEW';

        return {
            ...run,
            decision,
            confirmedCount: confirmed.length,
            resolvedCount: resolved.length,
            pendingCount: pending.length,
            failedCount: failed.length,
            uncertainCount: uncertain.length,
        };
    });

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">发版决策中心</h1>
                <p className="mt-1 text-slate-600">
                    {selectedRequirement
                        ? `需求 ${selectedRequirement.key}：${selectedRequirement.title}`
                        : '聚合契约执行状态和人工处理结果，输出透明的 Go / No-Go 建议。'}
                </p>
            </div>

            <form className="card grid gap-3 p-4 md:grid-cols-[160px_minmax(0,1fr)_140px_auto] md:items-end">
                {requirementId && <input type="hidden" name="requirementId" value={requirementId} />}
                <label className="block">
                    <span className="text-sm font-medium text-slate-700">环境</span>
                    <select
                        name="environment"
                        defaultValue={environment}
                        className="input-base mt-1.5"
                    >
                        <option value="">全部</option>
                        {ENVIRONMENTS.map((item) => (
                            <option key={item.value} value={item.value}>
                                {item.label}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="block">
                    <span className="text-sm font-medium text-slate-700">运行 ID / 任务关键词</span>
                    <input
                        name="q"
                        defaultValue={q}
                        className="input-base mt-1.5"
                        placeholder="如 20260409 / 优惠券 / 抖音"
                    />
                </label>
                <label className="block">
                    <span className="text-sm font-medium text-slate-700">范围</span>
                    <select
                        name="scope"
                        defaultValue={String(scope)}
                        className="input-base mt-1.5"
                    >
                        <option value="1">最近 1 条</option>
                        <option value="5">最近 5 条</option>
                        <option value="10">最近 10 条</option>
                        <option value="20">最近 20 条</option>
                        <option value="50">最近 50 条</option>
                    </select>
                </label>
                <div className="flex gap-3">
                    <button type="submit" className="btn-primary">
                        应用筛选
                    </button>
                    <Link
                        href={requirementId ? `/release-decisions?requirementId=${encodeURIComponent(requirementId)}` : '/release-decisions'}
                        className="btn-secondary"
                    >
                        重置
                    </Link>
                </div>
            </form>

            <details className="card p-4">
                <summary className="cursor-pointer text-sm font-semibold text-slate-900">
                    发版前同步 PingCode
                    <span className="ml-2 text-xs font-normal text-slate-500">
                        按已关联缺陷单号回流最新状态
                    </span>
                </summary>
                <div className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                    <div className="min-w-0 flex-1">
                        <h2 className="text-base font-semibold text-slate-900">发版前同步 PingCode</h2>
                        <p className="mt-1 text-sm text-slate-500">
                            用已关联缺陷单号拉取 PingCode 最新状态，再重新计算当前页面的发版建议。
                        </p>
                        {syncResult && (
                            <p className="mt-2 text-sm text-slate-600">
                                本次同步：匹配 {syncResult.matched} 条，更新 {syncResult.updated} 条
                                {syncResult.unmatched.length > 0
                                    ? `；未匹配：${syncResult.unmatched.join('、')}`
                                    : ''}
                            </p>
                        )}
                    </div>
                    <form className="flex flex-wrap items-end gap-3">
                        <input type="hidden" name="environment" value={environment} />
                        <input type="hidden" name="requirementId" value={requirementId} />
                        <input type="hidden" name="q" value={q} />
                        <input type="hidden" name="scope" value={String(scope)} />
                        <input type="hidden" name="sync" value="1" />
                        <label className="block">
                            <span className="text-sm font-medium text-slate-700">回溯天数</span>
                            <select
                                name="pingcodeDays"
                                defaultValue={String(pingcodeDays)}
                                className="input-base mt-1.5 min-w-[120px]"
                            >
                                <option value="30">最近 30 天</option>
                                <option value="60">最近 60 天</option>
                                <option value="120">最近 120 天</option>
                                <option value="180">最近 180 天</option>
                            </select>
                        </label>
                        <button type="submit" className="btn-primary">
                            同步后重算
                        </button>
                    </form>
                </div>
            </details>

            <section className={`rounded-lg border p-5 ${decisionClass(overallDecision)}`}>
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                        <p className="text-xs font-medium uppercase tracking-wide">Release Decision</p>
                        <h2 className="mt-1 text-2xl font-bold">{decisionText(overallDecision)}</h2>
                        <div className="mt-3 space-y-1 text-sm">
                            {rationale.map((item, index) => (
                                <p key={`${item}-${index}`}>{item}</p>
                            ))}
                        </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <DecisionMetric label="确认 Bug" value={activeConfirmedBugs.length} />
                        <DecisionMetric label="已修复/关闭" value={fixedOrClosedBugs.length} />
                        <DecisionMetric label="待处理失败" value={pendingFails.length} />
                        <DecisionMetric label="待确认项" value={pendingUncertain.length} />
                        <DecisionMetric label="当前范围报告" value={relevantRuns.length} />
                    </div>
                </div>
            </section>

            <section className="space-y-4">
                <div>
                    <h2 className="text-lg font-semibold text-slate-900">最近报告</h2>
                    <p className="mt-1 text-sm text-slate-500">
                        可直接打开报告，继续处理失败项、误报和忽略项。
                    </p>
                </div>
                {latestRuns.length === 0 ? (
                    <div className="card p-4 text-sm text-slate-500">还没有可以参与发版决策的契约报告。</div>
                ) : (
                    <div className="space-y-3">
                        {latestRuns.map((run) => (
                            <div key={run.id} className="card p-4">
                                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                                    <div className="min-w-0 flex-1">
                                        <div className="mb-2 flex flex-wrap items-center gap-2">
                                            <span className="badge-slate">{run.runId}</span>
                                            {run.requirement && (
                                                <span className="rounded-full bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-700">
                                                    {run.requirement.key}
                                                </span>
                                            )}
                                            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${decisionClass(run.decision)}`}>
                                                {decisionText(run.decision)}
                                            </span>
                                            <span className="badge-slate">{run.environment}</span>
                                            <span className="badge-slate">{run.testType}</span>
                                            <span className="rounded-full bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700">
                                                Bug {run.confirmedCount}
                                            </span>
                                            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700">
                                                待处理 {run.pendingCount}
                                            </span>
                                            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                                                已修复 {run.resolvedCount}
                                            </span>
                                        </div>
                                        <h3 className="text-lg font-semibold text-slate-900">
                                            {run.taskName || '未命名任务'}
                                        </h3>
                                        {run.requirement && (
                                            <p className="mt-1 truncate text-sm text-violet-700">
                                                需求：{run.requirement.title}
                                            </p>
                                        )}
                                        <p className="mt-1 text-sm text-slate-500">
                                            {new Date(run.startTime).toLocaleString('zh-CN')}
                                        </p>
                                        <details className="mt-3">
                                            <summary className="cursor-pointer text-xs font-medium text-slate-500">
                                                展开指标
                                            </summary>
                                            <div className="mt-3 grid gap-3 md:grid-cols-4">
                                                <MiniStat label="确认 Bug" value={run.confirmedCount} tone="red" />
                                                <MiniStat label="已修复" value={run.resolvedCount} tone="green" />
                                                <MiniStat label="失败项" value={run.failedCount} tone="red" />
                                                <MiniStat label="待处理" value={run.pendingCount} tone="sky" />
                                            </div>
                                        </details>
                                    </div>
                                    <div className="shrink-0">
                                        <Link href={`/test-runs/${encodeURIComponent(run.runId)}`} className="btn-secondary">
                                            打开报告
                                        </Link>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </section>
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

function MiniStat({
    label,
    value,
    tone,
}: {
    label: string;
    value: number;
    tone: 'red' | 'amber' | 'sky' | 'green';
}) {
    const toneMap = {
        red: 'text-red-700 bg-red-50 border-red-100',
        amber: 'text-amber-700 bg-amber-50 border-amber-100',
        sky: 'text-sky-700 bg-sky-50 border-sky-100',
        green: 'text-emerald-700 bg-emerald-50 border-emerald-100',
    } as const;

    return (
        <div className={`rounded-lg border p-4 ${toneMap[tone]}`}>
            <div className="text-xs">{label}</div>
            <div className="mt-1 text-xl font-semibold">{value}</div>
        </div>
    );
}
