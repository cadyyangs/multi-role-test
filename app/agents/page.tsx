'use client';

import { useEffect, useMemo, useState } from 'react';
import type {
    QualityAgentActionId,
    QualityAgentCapability,
    QualityAgentDefinition,
    QualityAgentDispatchResult,
    QualityAgentId,
} from '@/lib/quality-agents';

type AgentsResponse = {
    agents: QualityAgentDefinition[];
};

type DispatchResponse = QualityAgentDispatchResult & {
    success: boolean;
    error?: string;
};

const DEFAULT_GOAL = '补齐质量契约关联用例';

function riskLabel(risk: string) {
    if (risk === 'write') return '写入';
    if (risk === 'run') return '执行';
    return '只读';
}

function riskClassName(risk: string) {
    if (risk === 'write') return 'bg-amber-50 text-amber-700';
    if (risk === 'run') return 'bg-rose-50 text-rose-700';
    return 'bg-emerald-50 text-emerald-700';
}

function formatActionLabel(action: QualityAgentActionId) {
    const map: Record<QualityAgentActionId, string> = {
        'scheduler.route_goal': '目标路由',
        'quality_contract.inspect': '契约检查',
        'test_case.link_quality_contracts': '契约用例补齐',
        'execution.inspect_runs': '执行记录检查',
    };
    return map[action] || action;
}

function asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
}

function ResultPanel({ result }: { result: DispatchResponse | null }) {
    if (!result) {
        return (
            <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-500">
                暂无执行结果
            </div>
        );
    }

    const data = asRecord(result.data);
    const suggestedAction = data.suggestedAction as string | undefined;
    const recentRuns = Array.isArray(data.recentRuns) ? data.recentRuns.slice(0, 5) : [];
    const contracts = Array.isArray(data.contracts) ? data.contracts.slice(0, 8) : [];

    return (
        <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                    <div className="text-sm font-semibold text-slate-900">{result.summary}</div>
                    <div className="mt-1 text-xs text-slate-500">
                        {result.agent.name} · {formatActionLabel(result.action)}
                    </div>
                </div>
                <span className="self-start rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-600">
                    {result.status}
                </span>
            </div>

            {suggestedAction && (
                <div className="mt-4 rounded-lg bg-slate-50 p-3 text-sm">
                    <div className="font-medium text-slate-900">
                        推荐：{data.suggestedAgentName as string} / {formatActionLabel(suggestedAction as QualityAgentActionId)}
                    </div>
                    <div className="mt-1 text-slate-600">
                        置信度 {Math.round(Number(data.confidence || 0) * 100)}%
                    </div>
                </div>
            )}

            {typeof data.total === 'number' && (
                <div className="mt-4 grid gap-3 sm:grid-cols-4">
                    <div className="rounded-lg bg-slate-50 p-3">
                        <div className="text-xs text-slate-500">契约总数</div>
                        <div className="mt-1 text-lg font-semibold text-slate-900">{data.total as number}</div>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3">
                        <div className="text-xs text-slate-500">激活</div>
                        <div className="mt-1 text-lg font-semibold text-emerald-700">{data.activeCount as number}</div>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3">
                        <div className="text-xs text-slate-500">无用例</div>
                        <div className="mt-1 text-lg font-semibold text-amber-700">
                            {Array.isArray(data.withoutCases) ? data.withoutCases.length : 0}
                        </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3">
                        <div className="text-xs text-slate-500">无落库配置</div>
                        <div className="mt-1 text-lg font-semibold text-indigo-700">
                            {data.withoutAutomationOverrideCount as number}
                        </div>
                    </div>
                </div>
            )}

            {contracts.length > 0 && (
                <div className="mt-4 overflow-hidden rounded-lg border border-slate-100">
                    <table className="w-full text-sm">
                        <thead className="bg-slate-50 text-left text-xs font-medium text-slate-500">
                            <tr>
                                <th className="p-2">编号</th>
                                <th className="p-2">标题</th>
                                <th className="p-2">状态</th>
                                <th className="p-2">用例</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {contracts.map((item) => {
                                const row = asRecord(item);
                                return (
                                    <tr key={String(row.id)}>
                                        <td className="p-2 font-mono text-xs text-slate-600">{String(row.code)}</td>
                                        <td className="p-2 text-slate-800">{String(row.title)}</td>
                                        <td className="p-2 text-slate-600">{String(row.status)}</td>
                                        <td className="p-2 text-slate-600">{String(row.testCaseCount)}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {recentRuns.length > 0 && (
                <div className="mt-4 space-y-2">
                    {recentRuns.map((item) => {
                        const row = asRecord(item);
                        return (
                            <div key={String(row.runId)} className="rounded-lg bg-slate-50 p-3 text-sm">
                                <div className="font-medium text-slate-900">{String(row.taskName || row.runId)}</div>
                                <div className="mt-1 text-xs text-slate-500">
                                    {String(row.status)} · 用例 {String(row.totalCases)} · 通过率 {String(row.passRate)}%
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            <details className="mt-4">
                <summary className="cursor-pointer text-xs font-medium text-slate-500">原始结果</summary>
                <pre className="mt-2 max-h-[360px] overflow-auto rounded-lg bg-slate-950 p-3 text-xs text-slate-100">
                    {JSON.stringify(result.data, null, 2)}
                </pre>
            </details>
        </div>
    );
}

export default function AgentsPage() {
    const [agents, setAgents] = useState<QualityAgentDefinition[]>([]);
    const [loading, setLoading] = useState(true);
    const [selectedAgentId, setSelectedAgentId] = useState<QualityAgentId>('scheduler-agent');
    const [selectedAction, setSelectedAction] = useState<QualityAgentActionId>('scheduler.route_goal');
    const [goal, setGoal] = useState(DEFAULT_GOAL);
    const [contractId, setContractId] = useState('');
    const [dryRun, setDryRun] = useState(true);
    const [generateMissing, setGenerateMissing] = useState(true);
    const [maxMatches, setMaxMatches] = useState(5);
    const [runLimit, setRunLimit] = useState(5);
    const [running, setRunning] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [result, setResult] = useState<DispatchResponse | null>(null);

    useEffect(() => {
        fetch('/api/agents')
            .then((res) => res.json())
            .then((data: AgentsResponse) => {
                setAgents(Array.isArray(data.agents) ? data.agents : []);
            })
            .catch((err) => setError(String(err)))
            .finally(() => setLoading(false));
    }, []);

    const selectedAgent = useMemo(
        () => agents.find((agent) => agent.id === selectedAgentId) || agents[0],
        [agents, selectedAgentId]
    );
    const selectedCapability = useMemo(
        () => selectedAgent?.capabilities.find((item) => item.id === selectedAction),
        [selectedAgent, selectedAction]
    );

    const selectAgent = (agent: QualityAgentDefinition) => {
        setSelectedAgentId(agent.id);
        setSelectedAction(agent.capabilities[0]?.id || 'scheduler.route_goal');
        setError(null);
    };

    const dispatch = async () => {
        setRunning(true);
        setError(null);
        try {
            const payload: Record<string, unknown> = {};
            if (selectedAction === 'test_case.link_quality_contracts') {
                payload.dryRun = dryRun;
                payload.generateMissing = generateMissing;
                payload.maxMatchesPerContract = maxMatches;
                if (contractId.trim()) payload.contractId = contractId.trim();
            }
            if (selectedAction === 'execution.inspect_runs') {
                payload.limit = runLimit;
            }

            const res = await fetch('/api/agents/dispatch', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    agentId: selectedAgent?.id,
                    action: selectedAction,
                    goal: selectedAction === 'scheduler.route_goal' ? goal : undefined,
                    payload,
                }),
            });
            const data = (await res.json()) as DispatchResponse;
            if (!res.ok || !data.success) {
                throw new Error(data.error || 'Agent 调度失败');
            }
            setResult(data);
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setRunning(false);
        }
    };

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">多 Agent 控制台</h1>
                <p className="mt-1 text-slate-600">
                    查看项目内置质量 Agent，发起目标路由、覆盖检查、用例补齐预演和执行记录检查。
                </p>
            </div>

            <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
                <aside className="space-y-3">
                    {loading && (
                        <div className="card p-4 text-sm text-slate-500">加载中...</div>
                    )}
                    {agents.map((agent) => (
                        <button
                            key={agent.id}
                            type="button"
                            onClick={() => selectAgent(agent)}
                            className={`w-full rounded-lg border bg-white p-4 text-left transition hover:border-primary-300 hover:bg-primary-50/40 ${
                                selectedAgent?.id === agent.id
                                    ? 'border-primary-300 ring-1 ring-primary-200'
                                    : 'border-slate-200'
                            }`}
                        >
                            <div className="flex items-start justify-between gap-3">
                                <div>
                                    <div className="text-sm font-semibold text-slate-900">{agent.name}</div>
                                    <div className="mt-1 text-xs text-slate-500">{agent.role}</div>
                                </div>
                                <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-600">
                                    {agent.capabilities.length}
                                </span>
                            </div>
                            <div className="mt-3 flex flex-wrap gap-1.5">
                                {agent.owns.map((item) => (
                                    <span key={item} className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-600">
                                        {item}
                                    </span>
                                ))}
                            </div>
                        </button>
                    ))}
                </aside>

                <section className="space-y-4">
                    <div className="card p-5">
                        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                            <div>
                                <h2 className="text-lg font-semibold text-slate-900">
                                    {selectedAgent?.name || 'Agent'}
                                </h2>
                                <p className="mt-1 max-w-3xl text-sm text-slate-600">
                                    {selectedAgent?.description || ''}
                                </p>
                            </div>
                            {selectedCapability && (
                                <span className={`self-start rounded-md px-2 py-1 text-xs font-medium ${riskClassName(selectedCapability.risk)}`}>
                                    {riskLabel(selectedCapability.risk)}
                                </span>
                            )}
                        </div>

                        <div className="mt-5 grid gap-4 lg:grid-cols-[240px_1fr]">
                            <label className="block">
                                <span className="text-sm font-medium text-slate-700">能力</span>
                                <select
                                    value={selectedAction}
                                    onChange={(e) => setSelectedAction(e.target.value as QualityAgentActionId)}
                                    className="input-base mt-1.5"
                                >
                                    {(selectedAgent?.capabilities || []).map((capability) => (
                                        <option key={capability.id} value={capability.id}>
                                            {capability.label}
                                        </option>
                                    ))}
                                </select>
                            </label>

                            {selectedAction === 'scheduler.route_goal' && (
                                <label className="block">
                                    <span className="text-sm font-medium text-slate-700">目标</span>
                                    <textarea
                                        value={goal}
                                        onChange={(e) => setGoal(e.target.value)}
                                        className="input-base mt-1.5 min-h-[96px]"
                                        rows={3}
                                    />
                                </label>
                            )}

                            {selectedAction === 'test_case.link_quality_contracts' && (
                                <div className="grid gap-4 sm:grid-cols-2">
                                    <label className="block">
                                        <span className="text-sm font-medium text-slate-700">契约 ID</span>
                                        <input
                                            value={contractId}
                                            onChange={(e) => setContractId(e.target.value)}
                                            className="input-base mt-1.5"
                                            placeholder="留空处理全部"
                                        />
                                    </label>
                                    <label className="block">
                                        <span className="text-sm font-medium text-slate-700">最大匹配数</span>
                                        <input
                                            type="number"
                                            min={0}
                                            max={20}
                                            value={maxMatches}
                                            onChange={(e) => setMaxMatches(Number(e.target.value))}
                                            className="input-base mt-1.5"
                                        />
                                    </label>
                                    <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                                        <input
                                            type="checkbox"
                                            checked={dryRun}
                                            onChange={(e) => setDryRun(e.target.checked)}
                                        />
                                        <span className="text-sm text-slate-700">Dry run</span>
                                    </label>
                                    <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                                        <input
                                            type="checkbox"
                                            checked={generateMissing}
                                            onChange={(e) => setGenerateMissing(e.target.checked)}
                                        />
                                        <span className="text-sm text-slate-700">补齐缺失用例</span>
                                    </label>
                                </div>
                            )}

                            {selectedAction === 'execution.inspect_runs' && (
                                <label className="block">
                                    <span className="text-sm font-medium text-slate-700">最近运行数</span>
                                    <input
                                        type="number"
                                        min={1}
                                        max={50}
                                        value={runLimit}
                                        onChange={(e) => setRunLimit(Number(e.target.value))}
                                        className="input-base mt-1.5 max-w-[200px]"
                                    />
                                </label>
                            )}
                        </div>

                        {selectedCapability && (
                            <div className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
                                {selectedCapability.description}
                            </div>
                        )}

                        {error && (
                            <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                                {error}
                            </div>
                        )}

                        <div className="mt-5 flex flex-wrap gap-3">
                            <button
                                type="button"
                                onClick={dispatch}
                                disabled={running || !selectedAgent}
                                className="btn-primary disabled:opacity-50"
                            >
                                {running ? '执行中...' : '执行能力'}
                            </button>
                            {result?.nextActions?.map((action: QualityAgentCapability) => (
                                <button
                                    key={action.id}
                                    type="button"
                                    onClick={() => {
                                        const agent = agents.find((item) =>
                                            item.capabilities.some((capability) => capability.id === action.id)
                                        );
                                        if (agent) {
                                            setSelectedAgentId(agent.id);
                                            setSelectedAction(action.id);
                                        }
                                    }}
                                    className="btn-secondary"
                                >
                                    {action.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <ResultPanel result={result} />
                </section>
            </div>
        </div>
    );
}
