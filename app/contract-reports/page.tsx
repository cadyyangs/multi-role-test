'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { buildPingCodeDefectBoardUrl, buildPingCodeItemUrl } from '@/lib/pingcode-links';

type ContractExecutionSummary = {
    id: string;
    conclusion: string;
    reviewStatus: string;
    reviewNote: string | null;
    defectDraftTitle: string | null;
    defectPriority: string | null;
    defectDraftCreatedAt: string | null;
    externalDefectKey: string | null;
    defectStatus: string | null;
    defectStatusNote: string | null;
    defectStatusUpdatedAt: string | null;
    pingcodePreparedAt: string | null;
    pingcodeDraftPayload: string | null;
    verificationMethod: string;
    contract: {
        code: string;
        title: string;
    } | null;
};

type TestRunRow = {
    id: string;
    runId: string;
    requirement: {
        id: string;
        key: string;
        title: string;
        source: string | null;
    } | null;
    platform: string | null;
    taskName: string | null;
    environment: string;
    testType: string;
    status: string;
    startTime: string;
    passRate: number;
    contractExecutions: ContractExecutionSummary[];
    _count: {
        results: number;
        contractExecutions: number;
    };
};

function methodLabel(method: string) {
    if (method === 'code_review') return '代码走查';
    if (method === 'api_test') return '接口测试';
    if (method === 'ui_test') return 'UI测试';
    return method;
}

function defectStatusLabel(status: string | null | undefined) {
    if (status === 'open') return '已打开';
    if (status === 'in_progress') return '处理中';
    if (status === 'fixed') return '已修复';
    if (status === 'closed') return '已关闭';
    if (status === 'rejected') return '已拒绝';
    return '未回流';
}

function defectStatusClass(status: string | null | undefined) {
    if (status === 'open') return 'bg-rose-100 text-rose-700';
    if (status === 'in_progress') return 'bg-amber-100 text-amber-700';
    if (status === 'fixed') return 'bg-emerald-100 text-emerald-700';
    if (status === 'closed') return 'bg-slate-200 text-slate-700';
    if (status === 'rejected') return 'bg-sky-100 text-sky-700';
    return 'bg-slate-100 text-slate-500';
}

export default function ContractReportsPage() {
    const [runs, setRuns] = useState<TestRunRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [actingId, setActingId] = useState<string | null>(null);
    const [bulkSyncInput, setBulkSyncInput] = useState('');
    const [bulkSyncMessage, setBulkSyncMessage] = useState<string | null>(null);
    const [pingCodeSyncDays, setPingCodeSyncDays] = useState('120');
    const [expandedRunId, setExpandedRunId] = useState<string | null>(null);

    async function copyText(text: string, successMessage: string) {
        try {
            await navigator.clipboard.writeText(text);
            setBulkSyncMessage(successMessage);
        } catch {
            setBulkSyncMessage('复制失败，请检查浏览器权限');
        }
    }

    async function loadRuns() {
        try {
            const params = new URLSearchParams({ limit: '50' });
            if (typeof window !== 'undefined') {
                const requirementId = new URLSearchParams(window.location.search).get('requirementId');
                if (requirementId) params.set('requirementId', requirementId);
            }
            const res = await fetch(`/api/test-runs?${params.toString()}`);
            const data = await res.json();
            setRuns(Array.isArray(data.runs) ? data.runs : []);
        } catch {
            setRuns([]);
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadRuns();
    }, []);

    const reportRuns = useMemo(
        () => runs.filter((run) => run._count?.contractExecutions > 0),
        [runs]
    );

    const summary = useMemo(() => {
        const allExecutions = reportRuns.flatMap((run) => run.contractExecutions || []);
        return {
            runs: reportRuns.length,
            executions: allExecutions.length,
            failed: allExecutions.filter((item) => item.conclusion === 'fail').length,
            uncertain: allExecutions.filter((item) => item.conclusion === 'uncertain').length,
        };
    }, [reportRuns]);
    const currentRequirement = reportRuns.find((run) => run.requirement)?.requirement || null;

    async function handleReviewAction(
        executionId: string,
        reviewStatus: 'bug_confirmed' | 'false_positive' | 'ignored'
    ) {
        const reviewNote =
            reviewStatus === 'bug_confirmed'
                ? 'QA 确认该执行结果需要跟进缺陷'
                : reviewStatus === 'false_positive'
                  ? 'QA 标记为误报'
                  : 'QA 忽略本次执行结果';

        setActingId(executionId);
        try {
            await fetch(`/api/quality-contract-executions/${executionId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reviewStatus, reviewNote }),
            });
            await loadRuns();
        } finally {
            setActingId(null);
        }
    }

    async function handleGenerateBugDraft(executionId: string) {
        setActingId(executionId);
        try {
            await fetch(`/api/quality-contract-executions/${executionId}/draft-bug`, {
                method: 'POST',
            });
            await loadRuns();
        } finally {
            setActingId(null);
        }
    }

    async function handlePreparePingCodeDraft(executionId: string) {
        setActingId(executionId);
        try {
            const res = await fetch(`/api/quality-contract-executions/${executionId}/prepare-pingcode`, {
                method: 'POST',
            });
            const data = await res.json();
            if (!res.ok) {
                setBulkSyncMessage(data.error || '准备 PingCode 创建载荷失败');
                return;
            }
            setBulkSyncMessage('已准备 PingCode 创建载荷，可在 PingCode 缺陷列表中继续提单。');
            await loadRuns();
        } finally {
            setActingId(null);
        }
    }

    async function handleLinkDefect(executionId: string, currentKey?: string | null) {
        const externalDefectKey = window.prompt('请输入缺陷单号，例如 BUG-2026-001', currentKey || '');
        if (externalDefectKey === null) {
            return;
        }

        setActingId(executionId);
        try {
            await fetch(`/api/quality-contract-executions/${executionId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ externalDefectKey }),
            });
            await loadRuns();
        } finally {
            setActingId(null);
        }
    }

    async function handleDefectStatusSync(
        executionId: string,
        currentStatus?: string | null,
        currentNote?: string | null
    ) {
        const defectStatus = window.prompt(
            '请输入缺陷状态：open / in_progress / fixed / closed / rejected',
            currentStatus || 'open'
        );
        if (defectStatus === null) {
            return;
        }

        const defectStatusNote = window.prompt(
            '可选：补充缺陷状态说明',
            currentNote || ''
        );

        setActingId(executionId);
        try {
            await fetch(`/api/quality-contract-executions/${executionId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ defectStatus, defectStatusNote: defectStatusNote || null }),
            });
            await loadRuns();
        } finally {
            setActingId(null);
        }
    }

    function reviewStatusLabel(status: string) {
        if (status === 'bug_confirmed') return '已确认 Bug';
        if (status === 'false_positive') return '已标记误报';
        if (status === 'ignored') return '已忽略';
        return '待处理';
    }

    function reviewStatusClass(status: string) {
        if (status === 'bug_confirmed') return 'bg-red-100 text-red-700';
        if (status === 'false_positive') return 'bg-sky-100 text-sky-700';
        if (status === 'ignored') return 'bg-slate-200 text-slate-700';
        return 'bg-amber-100 text-amber-700';
    }

    async function handleBulkDefectSync() {
        const items = bulkSyncInput
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => {
                const [externalDefectKey = '', defectStatus = '', ...rest] = line
                    .split(/[,\t]/)
                    .map((item) => item.trim());
                return {
                    externalDefectKey,
                    defectStatus,
                    defectStatusNote: rest.join(' ').trim() || null,
                };
            })
            .filter((item) => item.externalDefectKey && item.defectStatus);

        if (items.length === 0) {
            setBulkSyncMessage('没有解析到可同步的数据，请按“缺陷单号, 状态, 说明”逐行粘贴。');
            return;
        }

        setActingId('bulk-sync');
        setBulkSyncMessage(null);
        try {
            const res = await fetch('/api/quality-contract-executions/sync-defects', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ items }),
            });
            const data = await res.json();
            if (!res.ok) {
                setBulkSyncMessage(data.error || '批量同步失败');
                return;
            }

            const unmatchedText =
                Array.isArray(data.unmatched) && data.unmatched.length > 0
                    ? `；未匹配：${data.unmatched.join('、')}`
                    : '';
            setBulkSyncMessage(`已回流 ${data.updatedCount} 条执行记录${unmatchedText}`);
            await loadRuns();
        } finally {
            setActingId(null);
        }
    }

    async function handlePingCodeSync() {
        setActingId('pingcode-sync');
        setBulkSyncMessage(null);
        try {
            const res = await fetch('/api/quality-contract-executions/sync-pingcode', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ days: Number(pingCodeSyncDays || '120') }),
            });
            const data = await res.json();
            if (!res.ok) {
                setBulkSyncMessage(data.error || 'PingCode 同步失败');
                return;
            }
            const unmatchedText =
                Array.isArray(data.unmatched) && data.unmatched.length > 0
                    ? `；未匹配：${data.unmatched.join('、')}`
                    : '';
            setBulkSyncMessage(
                `PingCode 已匹配 ${data.matched} 条，更新 ${data.updated} 条${unmatchedText}`
            );
            await loadRuns();
        } finally {
            setActingId(null);
        }
    }

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">验证报告中心</h1>
                <p className="mt-1 text-slate-600">
                    {currentRequirement
                        ? `需求 ${currentRequirement.key}：${currentRequirement.title}`
                        : '按需求查看契约验证结论，优先审查失败项和待确认项。'}
                </p>
            </div>

            <div className="mb-4 grid gap-3 md:grid-cols-4">
                <div className="card p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">报告数</p>
                    <p className="mt-1 text-xl font-semibold text-slate-900">{summary.runs}</p>
                </div>
                <div className="card p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">契约执行</p>
                    <p className="mt-1 text-xl font-semibold text-slate-900">{summary.executions}</p>
                </div>
                <div className="card p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">失败项</p>
                    <p className="mt-1 text-xl font-semibold text-red-700">{summary.failed}</p>
                </div>
                <div className="card p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">待确认</p>
                    <p className="mt-1 text-xl font-semibold text-amber-700">{summary.uncertain}</p>
                </div>
            </div>

            <details className="card mb-5 p-4">
                <summary className="cursor-pointer text-sm font-semibold text-slate-900">
                    缺陷状态同步
                    <span className="ml-2 text-xs font-normal text-slate-500">
                        批量回流和 PingCode 实时同步
                    </span>
                </summary>
                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                        <div className="text-sm font-semibold text-slate-900">批量回流</div>
                        <p className="mt-1 text-xs text-slate-500">
                            每行一条：缺陷单号, 状态, 说明。状态支持 open / in_progress / fixed / closed / rejected。
                        </p>
                        <textarea
                            value={bulkSyncInput}
                            onChange={(e) => setBulkSyncInput(e.target.value)}
                            rows={4}
                            placeholder={'BUG-2026-001, fixed, 已修复待回归\nBUG-2026-002, in_progress, 开发处理中'}
                            className="input-base mt-3 min-h-[96px] w-full font-mono text-sm"
                        />
                        <button
                            type="button"
                            disabled={actingId === 'bulk-sync'}
                            onClick={handleBulkDefectSync}
                            className="btn-primary mt-3"
                        >
                            批量同步
                        </button>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                        <div className="text-sm font-semibold text-slate-900">PingCode 同步</div>
                        <p className="mt-1 text-xs text-slate-500">
                            按已关联缺陷单号回流真实状态。
                        </p>
                        <div className="mt-3 flex flex-wrap items-end gap-3">
                            <label className="block">
                                <span className="text-sm font-medium text-slate-700">回溯天数</span>
                                <select
                                    value={pingCodeSyncDays}
                                    onChange={(e) => setPingCodeSyncDays(e.target.value)}
                                    className="input-base mt-1.5 min-w-[120px]"
                                >
                                    <option value="30">最近 30 天</option>
                                    <option value="60">最近 60 天</option>
                                    <option value="120">最近 120 天</option>
                                    <option value="180">最近 180 天</option>
                                </select>
                            </label>
                            <button
                                type="button"
                                disabled={actingId === 'pingcode-sync'}
                                onClick={handlePingCodeSync}
                                className="btn-primary"
                            >
                                从 PingCode 同步
                            </button>
                        </div>
                    </div>
                </div>
                {bulkSyncMessage && (
                    <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
                        {bulkSyncMessage}
                    </div>
                )}
            </details>

            {loading ? (
                <div className="card p-4 text-sm text-slate-500">加载中...</div>
            ) : reportRuns.length === 0 ? (
                <div className="card p-4 text-sm text-slate-500">还没有生成过契约验证报告。</div>
            ) : (
                <div className="space-y-4">
                    {reportRuns.map((run) => {
                        const failed = run.contractExecutions.filter((item) => item.conclusion === 'fail');
                        const uncertain = run.contractExecutions.filter((item) => item.conclusion === 'uncertain');
                        const passed = run.contractExecutions.filter((item) => item.conclusion === 'pass');
                        const isExpanded = expandedRunId === run.id;
                        const focusText =
                            failed.length > 0
                                ? `优先关注 ${failed[0].contract?.code || '失败契约'}`
                                : uncertain.length > 0
                                  ? `优先确认 ${uncertain[0].contract?.code || '待确认契约'}`
                                  : '当前以通过项为主';

                        return (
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
                                            <span className="badge-slate">{run.environment}</span>
                                            <span className="badge-slate">{run.testType}</span>
                                            <span className="rounded-full bg-red-100 px-2.5 py-1 text-xs font-medium text-red-700">
                                                失败 {failed.length}
                                            </span>
                                            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-700">
                                                待确认 {uncertain.length}
                                            </span>
                                            <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-700">
                                                通过 {passed.length}
                                            </span>
                                        </div>
                                        <h2 className="text-lg font-semibold text-slate-900">
                                            {run.taskName || '未命名任务'}
                                        </h2>
                                        {run.requirement && (
                                            <p className="mt-1 truncate text-sm text-violet-700">
                                                需求：{run.requirement.title}
                                            </p>
                                        )}
                                        <p className="mt-1 text-sm text-slate-500">
                                            {new Date(run.startTime).toLocaleString('zh-CN')}
                                        </p>
                                        <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-600">
                                            <span className="rounded-full bg-slate-100 px-2.5 py-1">
                                                {focusText}
                                            </span>
                                            <span className="rounded-full bg-slate-100 px-2.5 py-1">
                                                契约 {run._count.contractExecutions}
                                            </span>
                                            <span className="rounded-full bg-slate-100 px-2.5 py-1">
                                                通过率 {run.passRate.toFixed(1)}%
                                            </span>
                                        </div>
                                        {isExpanded && (
                                            <>
                                        <div className="mt-4 grid gap-3 md:grid-cols-3">
                                            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                                                <div className="text-xs text-slate-500">审查重点</div>
                                                <div className="mt-2 text-sm text-slate-700">
                                                    {focusText}
                                                </div>
                                            </div>
                                            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                                                <div className="text-xs text-slate-500">契约覆盖</div>
                                                <div className="mt-2 text-sm text-slate-700">
                                                    {run._count.contractExecutions} 条执行记录
                                                </div>
                                            </div>
                                            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                                                <div className="text-xs text-slate-500">运行通过率</div>
                                                <div className="mt-2 text-sm text-slate-700">
                                                    {run.passRate.toFixed(1)}%
                                                </div>
                                            </div>
                                        </div>

                                        {(failed.length > 0 || uncertain.length > 0) && (
                                            <div className="mt-4 space-y-2">
                                                {[...failed, ...uncertain].slice(0, 5).map((item) => (
                                                    <div
                                                        key={item.id}
                                                        className="rounded-lg border border-slate-200 bg-white p-3"
                                                    >
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            <span className="font-medium text-slate-800">
                                                                {item.contract?.code || '-'}
                                                            </span>
                                                            <span
                                                                className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                                                                    item.conclusion === 'fail'
                                                                        ? 'bg-red-100 text-red-700'
                                                                        : 'bg-amber-100 text-amber-700'
                                                                }`}
                                                            >
                                                                {item.conclusion}
                                                            </span>
                                                            <span className="text-xs text-slate-500">
                                                                {methodLabel(item.verificationMethod)}
                                                            </span>
                                                            <span
                                                                className={`rounded-full px-2.5 py-1 text-xs font-medium ${reviewStatusClass(item.reviewStatus)}`}
                                                            >
                                                                {reviewStatusLabel(item.reviewStatus)}
                                                            </span>
                                                        </div>
                                                        <div className="mt-1 text-sm text-slate-600">
                                                            {item.contract?.title || '-'}
                                                        </div>
                                                        {item.reviewNote && (
                                                            <div className="mt-1 text-xs text-slate-500">
                                                                备注：{item.reviewNote}
                                                            </div>
                                                        )}
                                                        {item.defectDraftTitle && (
                                                            <div className="mt-2 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs text-violet-800">
                                                                <div className="font-medium">
                                                                    缺陷草稿：{item.defectDraftTitle}
                                                                </div>
                                                                <div className="mt-1 text-violet-700">
                                                                    优先级 {item.defectPriority || '-'}
                                                                    {item.defectDraftCreatedAt
                                                                        ? ` · ${new Date(item.defectDraftCreatedAt).toLocaleString('zh-CN')}`
                                                                        : ''}
                                                                    {item.externalDefectKey
                                                                        ? ` · 已关联 ${item.externalDefectKey}`
                                                                        : ''}
                                                                </div>
                                                                {item.externalDefectKey && buildPingCodeItemUrl(item.externalDefectKey) && (
                                                                    <a
                                                                        href={buildPingCodeItemUrl(item.externalDefectKey) || '#'}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        className="mt-2 inline-flex text-xs font-medium text-violet-700 underline underline-offset-2"
                                                                    >
                                                                        打开 PingCode 工单
                                                                    </a>
                                                                )}
                                                                {!item.externalDefectKey && item.pingcodePreparedAt && (
                                                                    <div className="mt-2 text-xs text-violet-700">
                                                                        已准备 PingCode 载荷 · {new Date(item.pingcodePreparedAt).toLocaleString('zh-CN')}
                                                                    </div>
                                                                )}
                                                                {item.pingcodeDraftPayload && (
                                                                    <div className="mt-2 rounded-lg border border-indigo-200 bg-white/80 p-3">
                                                                        <div className="flex items-center justify-between gap-3">
                                                                            <div className="text-xs font-medium text-indigo-800">
                                                                                PingCode 创建载荷
                                                                            </div>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() =>
                                                                                    copyText(
                                                                                        item.pingcodeDraftPayload || '',
                                                                                        '已复制 PingCode 创建载荷'
                                                                                    )
                                                                                }
                                                                                className="text-xs font-medium text-indigo-700 underline underline-offset-2"
                                                                            >
                                                                                复制载荷
                                                                            </button>
                                                                        </div>
                                                                        <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap text-[11px] leading-5 text-slate-700">
                                                                            {item.pingcodeDraftPayload}
                                                                        </pre>
                                                                    </div>
                                                                )}
                                                                {item.externalDefectKey && (
                                                                    <div className="mt-2 flex flex-wrap items-center gap-2">
                                                                        <span
                                                                            className={`rounded-full px-2 py-0.5 text-xs font-medium ${defectStatusClass(item.defectStatus)}`}
                                                                        >
                                                                            {defectStatusLabel(item.defectStatus)}
                                                                        </span>
                                                                        {item.defectStatusUpdatedAt && (
                                                                            <span className="text-xs text-violet-700">
                                                                                {new Date(item.defectStatusUpdatedAt).toLocaleString('zh-CN')}
                                                                            </span>
                                                                        )}
                                                                        {item.defectStatusNote && (
                                                                            <span className="text-xs text-violet-700">
                                                                                说明：{item.defectStatusNote}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}
                                                        <div className="mt-3 flex flex-wrap gap-2">
                                                            <button
                                                                type="button"
                                                                disabled={actingId === item.id}
                                                                onClick={() => handleReviewAction(item.id, 'bug_confirmed')}
                                                                className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                                                            >
                                                                确认 Bug
                                                            </button>
                                                            <button
                                                                type="button"
                                                                disabled={actingId === item.id}
                                                                onClick={() => handleReviewAction(item.id, 'false_positive')}
                                                                className="rounded-lg border border-sky-200 px-3 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-50 disabled:opacity-50"
                                                            >
                                                                标记误报
                                                            </button>
                                                            <button
                                                                type="button"
                                                                disabled={actingId === item.id}
                                                                onClick={() => handleReviewAction(item.id, 'ignored')}
                                                                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                                            >
                                                                忽略本次
                                                            </button>
                                                            {item.reviewStatus === 'bug_confirmed' && (
                                                                <>
                                                                    <button
                                                                        type="button"
                                                                        disabled={actingId === item.id}
                                                                        onClick={() => handleGenerateBugDraft(item.id)}
                                                                        className="rounded-lg border border-violet-200 px-3 py-1.5 text-xs font-medium text-violet-700 hover:bg-violet-50 disabled:opacity-50"
                                                                    >
                                                                        {item.defectDraftTitle ? '刷新缺陷草稿' : '生成缺陷草稿'}
                                                                    </button>
                                                                    <a
                                                                        href={buildPingCodeDefectBoardUrl()}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        className="rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50"
                                                                    >
                                                                        打开 PingCode 缺陷列表
                                                                    </a>
                                                                    <button
                                                                        type="button"
                                                                        disabled={actingId === item.id}
                                                                        onClick={() => handlePreparePingCodeDraft(item.id)}
                                                                        className="rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
                                                                    >
                                                                        {item.pingcodePreparedAt ? '刷新创建载荷' : '准备创建载荷'}
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        disabled={actingId === item.id}
                                                                        onClick={() =>
                                                                            handleLinkDefect(
                                                                                item.id,
                                                                                item.externalDefectKey
                                                                            )
                                                                        }
                                                                        className="rounded-lg border border-fuchsia-200 px-3 py-1.5 text-xs font-medium text-fuchsia-700 hover:bg-fuchsia-50 disabled:opacity-50"
                                                                    >
                                                                        {item.externalDefectKey ? '更新缺陷单号' : '关联缺陷单'}
                                                                    </button>
                                                                    {item.externalDefectKey && (
                                                                        <button
                                                                            type="button"
                                                                            disabled={actingId === item.id}
                                                                            onClick={() =>
                                                                                handleDefectStatusSync(
                                                                                    item.id,
                                                                                    item.defectStatus,
                                                                                    item.defectStatusNote
                                                                                )
                                                                            }
                                                                            className="rounded-lg border border-emerald-200 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                                                                        >
                                                                            回流缺陷状态
                                                                        </button>
                                                                    )}
                                                                </>
                                                            )}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                            </>
                                        )}
                                    </div>
                                    <div className="flex shrink-0 flex-wrap gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setExpandedRunId(isExpanded ? null : run.id)}
                                            className="btn-secondary px-3 py-2"
                                        >
                                            {isExpanded ? '收起' : '审查明细'}
                                        </button>
                                        <Link
                                            href={`/test-runs/${encodeURIComponent(run.runId)}`}
                                            className="btn-secondary px-3 py-2"
                                        >
                                            打开报告
                                        </Link>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
