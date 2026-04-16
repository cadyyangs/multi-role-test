'use client';

import { useEffect, useMemo, useState } from 'react';
import { buildPingCodeItemUrl } from '@/lib/pingcode-links';

type DefectAnalysisPayload = {
    summary: {
        totalDefects: number;
        linkedDefects: number;
        preparedDefects: number;
        activeDefects: number;
        resolvedDefects: number;
        avgClosureHours: number;
        linkedRate: number;
    };
    health: {
        missingPayloadCount: number;
        preparedNotLinkedCount: number;
        linkedNotSyncedCount: number;
        staleSyncCount: number;
        examples: {
            missingPayload: Array<{ id: string; contractCode: string; externalDefectKey: string | null }>;
            preparedNotLinked: Array<{ id: string; contractCode: string }>;
            linkedNotSynced: Array<{ id: string; contractCode: string; externalDefectKey: string | null }>;
            staleSync: Array<{ id: string; contractCode: string; externalDefectKey: string | null; defectStatusUpdatedAt: string | null }>;
        };
    };
    statusDistribution: Array<{
        status: string;
        label: string;
        count: number;
    }>;
    moduleDistribution: Array<{
        module: string;
        count: number;
    }>;
    dailyTrend: Array<{
        date: string;
        created: number;
        resolved: number;
        linked: number;
        active: number;
    }>;
    recentDefects: Array<{
        id: string;
        contractCode: string;
        contractTitle: string;
        module: string;
        level: string;
        runId: string;
        taskName: string;
        environment: string;
        platform: string;
        createdAt: string;
        reviewStatus: string;
        pingcodePreparedAt: string | null;
        externalDefectKey: string | null;
        defectStatus: string | null;
        defectStatusUpdatedAt: string | null;
        closureHours: number | null;
    }>;
};

function statusTone(status: string) {
    if (status === 'open') return 'bg-rose-100 text-rose-700';
    if (status === 'in_progress') return 'bg-amber-100 text-amber-700';
    if (status === 'fixed') return 'bg-emerald-100 text-emerald-700';
    if (status === 'closed') return 'bg-slate-200 text-slate-700';
    if (status === 'rejected') return 'bg-sky-100 text-sky-700';
    return 'bg-slate-100 text-slate-500';
}

export default function DefectAnalysisPage() {
    const [days, setDays] = useState(30);
    const [data, setData] = useState<DefectAnalysisPayload | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;

        async function load() {
            try {
                setLoading(true);
                const res = await fetch(`/api/defect-analysis?days=${days}`);
                const payload = await res.json();
                if (!res.ok) {
                    throw new Error(payload.error || '获取缺陷分析失败');
                }
                if (!cancelled) {
                    setData(payload);
                    setError(null);
                }
            } catch (err) {
                if (!cancelled) {
                    setError(err instanceof Error ? err.message : '获取缺陷分析失败');
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        }

        load();
        return () => {
            cancelled = true;
        };
    }, [days]);

    const maxTrendValue = useMemo(() => {
        if (!data) return 1;
        return Math.max(
            1,
            ...data.dailyTrend.flatMap((item) => [item.created, item.resolved, item.active])
        );
    }, [data]);

    if (loading) {
        return (
            <div className="min-h-[400px] flex items-center justify-center">
                <div className="text-center">
                    <div className="mx-auto h-12 w-12 animate-spin rounded-full border-b-2 border-blue-500" />
                    <p className="mt-4 text-sm text-gray-600">加载缺陷分析中...</p>
                </div>
            </div>
        );
    }

    if (error || !data) {
        return (
            <div className="min-h-[400px] flex items-center justify-center">
                <div className="text-center text-red-600">
                    <p className="text-lg font-semibold">加载失败</p>
                    <p className="mt-2 text-sm">{error || '暂无数据'}</p>
                </div>
            </div>
        );
    }

    return (
        <div className="p-4 sm:p-6 lg:p-8">
            <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900">缺陷分析</h1>
                    <p className="mt-1 text-sm text-slate-600">
                        基于质量契约执行、缺陷草稿和状态回流，查看闭环效率与风险分布。
                    </p>
                </div>
                <label className="block">
                    <span className="text-sm font-medium text-slate-700">统计周期</span>
                    <select
                        value={days}
                        onChange={(e) => setDays(Number(e.target.value))}
                        className="input-base mt-1.5 min-w-[140px]"
                    >
                        <option value={14}>最近 14 天</option>
                        <option value={30}>最近 30 天</option>
                        <option value={60}>最近 60 天</option>
                        <option value={90}>最近 90 天</option>
                    </select>
                </label>
            </div>

            <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
                <StatCard title="缺陷总量" value={String(data.summary.totalDefects)} color="text-slate-900" />
                <StatCard title="已准备载荷" value={String(data.summary.preparedDefects)} color="text-indigo-700" />
                <StatCard title="已关联单号" value={String(data.summary.linkedDefects)} color="text-fuchsia-700" />
                <StatCard title="阻塞中" value={String(data.summary.activeDefects)} color="text-rose-700" />
                <StatCard title="已修复/关闭" value={String(data.summary.resolvedDefects)} color="text-emerald-700" />
                <StatCard title="关联率" value={`${data.summary.linkedRate.toFixed(1)}%`} color="text-sky-700" />
                <StatCard title="平均闭环时长" value={`${data.summary.avgClosureHours.toFixed(1)}h`} color="text-amber-700" />
            </div>

            <section className="mb-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
                <h2 className="text-base sm:text-lg font-semibold text-slate-900">闭环健康检查</h2>
                <p className="mt-1 text-sm text-slate-500">
                    快速发现缺陷闭环链路中的断点，优先处理未准备载荷、未回填单号和未同步状态的记录。
                </p>
                <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                    <HealthCard
                        title="未准备载荷"
                        value={data.health.missingPayloadCount}
                        tone="amber"
                        examples={data.health.examples.missingPayload.map((item) => item.contractCode)}
                    />
                    <HealthCard
                        title="已准备未提单"
                        value={data.health.preparedNotLinkedCount}
                        tone="indigo"
                        examples={data.health.examples.preparedNotLinked.map((item) => item.contractCode)}
                    />
                    <HealthCard
                        title="已提单未同步"
                        value={data.health.linkedNotSyncedCount}
                        tone="rose"
                        examples={data.health.examples.linkedNotSynced.map(
                            (item) => `${item.contractCode} / ${item.externalDefectKey || '-'}`
                        )}
                    />
                    <HealthCard
                        title="同步过旧"
                        value={data.health.staleSyncCount}
                        tone="sky"
                        examples={data.health.examples.staleSync.map(
                            (item) =>
                                `${item.contractCode} / ${item.externalDefectKey || '-'}${item.defectStatusUpdatedAt ? ` / ${new Date(item.defectStatusUpdatedAt).toLocaleDateString('zh-CN')}` : ''}`
                        )}
                    />
                </div>
            </section>

            <div className="mb-6 grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
                <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
                    <h2 className="text-base sm:text-lg font-semibold text-slate-900">缺陷闭环趋势</h2>
                    <p className="mt-1 text-sm text-slate-500">按天查看新增、已闭环和仍在阻塞中的缺陷量。</p>
                    <div className="mt-5 space-y-3">
                        {data.dailyTrend.map((item) => (
                            <div key={item.date} className="grid gap-3 sm:grid-cols-[90px_1fr] sm:items-center">
                                <div className="text-xs text-slate-500">{item.date.slice(5)}</div>
                                <div className="space-y-2">
                                    <TrendBar label="新增" value={item.created} max={maxTrendValue} tone="slate" />
                                    <TrendBar label="闭环" value={item.resolved} max={maxTrendValue} tone="green" />
                                    <TrendBar label="阻塞" value={item.active} max={maxTrendValue} tone="red" />
                                </div>
                            </div>
                        ))}
                    </div>
                </section>

                <section className="space-y-6">
                    <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
                        <h2 className="text-base sm:text-lg font-semibold text-slate-900">状态分布</h2>
                        <div className="mt-4 space-y-3">
                            {data.statusDistribution.map((item) => (
                                <div key={item.status} className="flex items-center justify-between gap-3">
                                    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusTone(item.status)}`}>
                                        {item.label}
                                    </span>
                                    <span className="text-sm font-semibold text-slate-800">{item.count}</span>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
                        <h2 className="text-base sm:text-lg font-semibold text-slate-900">高频模块</h2>
                        <div className="mt-4 space-y-3">
                            {data.moduleDistribution.length > 0 ? (
                                data.moduleDistribution.map((item) => (
                                    <div key={item.module} className="flex items-center justify-between gap-3">
                                        <span className="text-sm text-slate-700">{item.module}</span>
                                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                                            {item.count}
                                        </span>
                                    </div>
                                ))
                            ) : (
                                <div className="text-sm text-slate-500">暂无模块分布数据</div>
                            )}
                        </div>
                    </div>
                </section>
            </div>

            <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
                <h2 className="text-base sm:text-lg font-semibold text-slate-900">最近缺陷闭环记录</h2>
                <p className="mt-1 text-sm text-slate-500">
                    观察最近确认缺陷的回流状态、闭环耗时和关联任务。
                </p>
                {data.recentDefects.length === 0 ? (
                    <div className="py-12 text-center text-sm text-slate-500">暂无缺陷闭环记录</div>
                ) : (
                    <div className="mt-4 overflow-x-auto">
                        <table className="w-full text-xs sm:text-sm">
                            <thead className="bg-slate-50">
                                <tr>
                                    <th className="p-2 text-left font-medium text-slate-600">契约</th>
                                    <th className="p-2 text-left font-medium text-slate-600">缺陷单</th>
                                    <th className="p-2 text-left font-medium text-slate-600">状态</th>
                                    <th className="p-2 text-left font-medium text-slate-600">闭环时长</th>
                                    <th className="p-2 text-left font-medium text-slate-600">任务</th>
                                    <th className="p-2 text-left font-medium text-slate-600">时间</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.recentDefects.map((item) => (
                                    <tr key={item.id} className="border-t border-slate-100">
                                        <td className="p-2">
                                            <div className="font-medium text-slate-800">{item.contractCode}</div>
                                            <div className="text-slate-500">{item.contractTitle}</div>
                                        </td>
                                        <td className="p-2 text-slate-700">
                                            {item.externalDefectKey ? (
                                                <a
                                                    href={buildPingCodeItemUrl(item.externalDefectKey) || '#'}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="text-blue-600 underline underline-offset-2"
                                                >
                                                    {item.externalDefectKey}
                                                </a>
                                            ) : (
                                                '-'
                                            )}
                                        </td>
                                        <td className="p-2">
                                            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusTone(item.defectStatus || 'unknown')}`}>
                                                {item.defectStatus || 'unknown'}
                                            </span>
                                        </td>
                                        <td className="p-2 text-slate-700">
                                            {item.closureHours === null ? '-' : `${item.closureHours}h`}
                                        </td>
                                        <td className="p-2 text-slate-600">
                                            <div>{item.taskName}</div>
                                            <div className="text-xs text-slate-400">
                                                {item.environment} / {item.platform || '-'}
                                            </div>
                                        </td>
                                        <td className="p-2 text-slate-600 whitespace-nowrap">
                                            {new Date(item.createdAt).toLocaleString('zh-CN')}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>
        </div>
    );
}

function StatCard({ title, value, color }: { title: string; value: string; color: string }) {
    return (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="mb-1 text-xs text-slate-500">{title}</div>
            <div className={`text-xl font-bold ${color}`}>{value}</div>
        </div>
    );
}

function HealthCard({
    title,
    value,
    tone,
    examples,
}: {
    title: string;
    value: number;
    tone: 'amber' | 'indigo' | 'rose' | 'sky';
    examples: string[];
}) {
    const toneMap = {
        amber: 'border-amber-200 bg-amber-50 text-amber-800',
        indigo: 'border-indigo-200 bg-indigo-50 text-indigo-800',
        rose: 'border-rose-200 bg-rose-50 text-rose-800',
        sky: 'border-sky-200 bg-sky-50 text-sky-800',
    } as const;

    return (
        <div className={`rounded-xl border p-4 ${toneMap[tone]}`}>
            <div className="text-sm font-medium">{title}</div>
            <div className="mt-2 text-3xl font-bold">{value}</div>
            <div className="mt-3 space-y-1 text-xs opacity-85">
                {examples.length > 0 ? (
                    examples.map((item, index) => <div key={`${item}-${index}`}>{item}</div>)
                ) : (
                    <div>当前无待处理样例</div>
                )}
            </div>
        </div>
    );
}

function TrendBar({
    label,
    value,
    max,
    tone,
}: {
    label: string;
    value: number;
    max: number;
    tone: 'slate' | 'green' | 'red';
}) {
    const toneMap = {
        slate: 'bg-slate-400',
        green: 'bg-emerald-500',
        red: 'bg-rose-500',
    } as const;

    const width = `${Math.max(4, (value / max) * 100)}%`;

    return (
        <div className="flex items-center gap-3">
            <div className="w-10 text-xs text-slate-500">{label}</div>
            <div className="h-2 flex-1 rounded-full bg-slate-100">
                <div className={`h-2 rounded-full ${toneMap[tone]}`} style={{ width }} />
            </div>
            <div className="w-8 text-right text-xs text-slate-600">{value}</div>
        </div>
    );
}
