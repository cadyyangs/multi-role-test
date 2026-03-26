'use client';

/**
 * 质量分析：具体指标、资损/回滚/P1、图表；数据来自 /api/quality-report（PingCode 或演示）
 */
import { useCallback, useEffect, useState } from 'react';
import {
    Chart as ChartJS,
    RadialLinearScale,
    PointElement,
    LineElement,
    Filler,
    Legend,
    Tooltip,
    CategoryScale,
    LinearScale,
    ArcElement,
    Title,
} from 'chart.js';
import { Line, Pie, Doughnut, Radar } from 'react-chartjs-2';
import ChartDataLabels from 'chartjs-plugin-datalabels';
import type { QualityReportPayload } from '@/lib/quality-report-types';

// @ts-ignore - chartjs-plugin-datalabels types

ChartJS.register(
    RadialLinearScale,
    PointElement,
    LineElement,
    Filler,
    Legend,
    Tooltip,
    CategoryScale,
    LinearScale,
    ArcElement,
    Title,
    ChartDataLabels,
);

type ApiResponse = QualityReportPayload & {
    meta?: {
        pingcodeConfigured?: boolean;
        itemCounts?: { current: number; previous: number };
        pingcodeSourceUrl?: string;
        pingcodeQueryId?: string;
        pingcodeIssueTypeFilter?: string | null;
        pingcodeInsightUrl?: string;
        pingcodeFetchMode?: string;
        pingcodeDefectViewId?: string;
        pingcodeAgileProjectId?: string;
        insightFeedbackReportId?: string;
        insightFeedbackCounts?: { current: number | null; previous: number | null };
    };
};

const PERIOD_PRESETS = [
    { value: '2026', label: '2026 年度' },
    { value: '2026-Q1', label: '2026 Q1' },
    { value: '2026-Q2', label: '2026 Q2' },
    { value: '2026-Q3', label: '2026 Q3' },
    { value: '2026-Q4', label: '2026 Q4' },
    { value: '2026-H1', label: '2026 上半年' },
    { value: '2026-H2', label: '2026 下半年' },
    { value: '2025', label: '2025 年度' },
    { value: '2025-Q1', label: '2025 Q1' },
    { value: '2025-Q2', label: '2025 Q2' },
    { value: '2025-Q3', label: '2025 Q3' },
    { value: '2025-Q4', label: '2025 Q4' },
    { value: '2025-H1', label: '2025 上半年' },
    { value: '2025-H2', label: '2025 下半年' },
    { value: '2024', label: '2024 年度' },
];

function halfGaugeData(value: number, color: string) {
    const rest = Math.max(0, 100 - value);
    return {
        labels: ['值', '其余'],
        datasets: [
            {
                data: [value, rest],
                backgroundColor: [color, '#e2e8f0'],
                borderWidth: 0,
            },
        ],
    };
}

const halfGaugeOptions = {
    rotation: -90,
    circumference: 180,
    cutout: '72%',
    plugins: { 
        legend: { display: false }, 
        tooltip: { enabled: true },
        datalabels: { display: false }
    },
    maintainAspectRatio: false,
};

export function QualityAnalysisClient() {
    const [period, setPeriod] = useState('2026');
    const [compare, setCompare] = useState(true);
    const [loading, setLoading] = useState(false); // 初始不加载
    const [data, setData] = useState<ApiResponse | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loadProgress, setLoadProgress] = useState('');

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        setLoadProgress('正在连接 PingCode...');
        try {
            const q = new URLSearchParams({ period, compare: String(compare) });
            // 使用 Promise.race 显示加载进度
            const fetchPromise = fetch(`/api/quality-report?${q}`);
            const timeoutPromise = new Promise<Response>((resolve) => {
                setTimeout(() => {
                    setLoadProgress('数据量较大，请耐心等待...');
                }, 5000);
                // 永远不会 resolve，只是用来显示提示
            });
            
            const res = await fetchPromise;
            if (!res.ok) {
                throw new Error('加载失败');
            }
            setLoadProgress('正在处理数据...');
            const json = (await res.json()) as ApiResponse;
            setData(json);
            setLoadProgress('加载完成');
        } catch {
            setError('无法加载质量报告，请稍后重试');
            setData(null);
        } finally {
            setLoading(false);
        }
    }, [period, compare]);

    // 只在首次渲染时加载默认数据（2026 年）
    useEffect(() => {
        if (!data && !loading) {
            load();
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    if (loading && !data) {
        return (
            <div className="flex min-h-[40vh] flex-col items-center justify-center gap-4 p-8">
                <div className="h-12 w-12 animate-spin rounded-full border-3 border-primary-500 border-t-transparent" />
                <div className="text-center">
                    <p className="text-sm font-medium text-slate-700">{loadProgress}</p>
                    <p className="mt-1 text-xs text-slate-500">首次加载约需 10-20 秒，后续访问会使用缓存（5 分钟）</p>
                </div>
            </div>
        );
    }

    if (error || !data) {
        return (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-800">
                {error || '无数据'}
            </div>
        );
    }

    // 防御性检查：确保 charts 存在
    if (!data.charts) {
        console.error('[QualityAnalysisClient] API 返回数据缺少 charts 字段:', data);
        return (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-800">
                <p>数据格式异常：缺少 charts 字段</p>
                <p className="mt-2 text-xs opacity-70">请刷新页面或清除缓存后重试</p>
                <button
                    onClick={() => window.location.reload()}
                    className="mt-4 rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700"
                >
                    刷新页面
                </button>
            </div>
        );
    }

    const { charts } = data;
    const pieData = {
        labels: charts.priorityPie.map((s) => s.label),
        datasets: [
            {
                data: charts.priorityPie.map((s) => s.count),
                backgroundColor: ['#fb923c', '#7dd3fc', '#f87171', '#86efac'],
            },
        ],
    };

    const problemCategoryData = {
        labels: charts.problemCategoryPie.map((s) => s.label),
        datasets: [
            {
                data: charts.problemCategoryPie.map((s) => s.count),
                backgroundColor: ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#a78bfa', '#f472b6', '#9ca3af'],
            },
        ],
    };

    const defectTypeData = {
        labels: charts.defectTypePie.map((s) => s.label),
        datasets: [
            {
                data: charts.defectTypePie.map((s) => s.count),
                backgroundColor: ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#a78bfa', '#f472b6', '#9ca3af', '#fb923c', '#2dd4bf', '#c084fc'],
            },
        ],
    };

    const radarData = {
        labels: charts.platformRadar.map((p) => p.label),
        datasets: [
            {
                label: '工作项数量',
                data: charts.platformRadar.map((p) => p.value),
                backgroundColor: 'rgba(99, 102, 241, 0.2)',
                borderColor: 'rgb(99, 102, 241)',
                borderWidth: 2,
            },
        ],
    };

    const lineData = {
        labels: charts.monthlyTrend.map((m) => `${data.periodLabel.slice(0, 4)}-${m.month}`),
        datasets: [
            {
                label: '线上问题数',
                data: charts.monthlyTrend.map((m) => m.count),
                borderColor: 'rgb(59, 130, 246)',
                backgroundColor: 'rgba(59, 130, 246, 0.08)',
                fill: true,
                tension: 0.35,
            },
            {
                label: `警戒线 (${charts.warningLine})`,
                data: charts.monthlyTrend.map(() => charts.warningLine),
                borderColor: 'rgb(244, 114, 182)',
                borderDash: [6, 4],
                pointRadius: 0,
                fill: false,
            },
        ],
    };

    return (
        <div className="space-y-8 pb-12">
            <header className="flex flex-col gap-4 border-b border-slate-200 pb-6">
                <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-2 text-sm text-slate-700">
                        <span>统计周期</span>
                        <select
                            value={period}
                            onChange={(e) => {
                                setPeriod(e.target.value);
                                // 切换周期时重新加载数据
                                setTimeout(() => load(), 0);
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        >
                            {PERIOD_PRESETS.map((o) => (
                                <option key={o.value} value={o.value}>
                                    {o.label}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                        <input
                            type="checkbox"
                            checked={compare}
                            onChange={(e) => {
                                setCompare(e.target.checked);
                                // 切换对比时重新加载数据
                                setTimeout(() => load(), 0);
                            }}
                            className="rounded border-slate-300"
                        />
                        同比对比
                    </label>
                    <button
                        type="button"
                        onClick={() => load()}
                        className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700"
                    >
                        刷新
                    </button>
                </div>
            </header>

            {/* 3.1 具体指标 */}
            <section className="space-y-3">
                <h2 className="text-lg font-semibold text-slate-900">具体指标</h2>
                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
                    <table className="min-w-[800px] w-full text-sm">
                        <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-left">
                                <th className="px-4 py-3 font-semibold text-slate-800">具体指标</th>
                                <th className="px-4 py-3 font-semibold text-slate-800">
                                    本期结果值
                                    <span className="ml-2 text-xs font-normal text-slate-500">（{data.periodLabel}）</span>
                                </th>
                                <th className="px-4 py-3 font-semibold text-slate-800">
                                    对比期结果值
                                    {data.compareLabel && (
                                        <span className="ml-2 text-xs font-normal text-slate-500">（{data.compareLabel}）</span>
                                    )}
                                </th>
                                <th className="px-4 py-3 font-semibold text-slate-800">对比说明</th>
                                <th className="px-4 py-3 font-semibold text-slate-800">是否达预期</th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.indicators.map((row) => (
                                <tr key={row.name} className="border-b border-slate-100">
                                    <td className="px-4 py-3 text-slate-800">{row.name}</td>
                                    <td className="px-4 py-3 tabular-nums text-slate-700">{row.currentValue}</td>
                                    <td className="px-4 py-3 tabular-nums text-slate-700">{row.previousValue}</td>
                                    <td className="px-4 py-3 text-slate-600">{row.compareNote}</td>
                                    <td className="px-4 py-3">
                                        <span
                                            className={`inline-flex rounded px-2 py-0.5 text-xs font-semibold ${
                                                row.status === 'GREEN'
                                                    ? 'bg-emerald-100 text-emerald-800'
                                                    : 'bg-rose-100 text-rose-800'
                                            }`}
                                        >
                                            {row.status}
                                        </span>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </section>

            {/* 3.2 资损、回滚、P1 */}
            <section className="grid gap-8 lg:grid-cols-1">
                <div>
                    <h2 className="mb-2 text-lg font-semibold text-slate-900">资损状况</h2>
                    <p className="mb-3 text-sm text-slate-600">{data.financialLosses.summary}</p>
                    <IncidentTable rows={data.financialLosses.rows} detailHeader="发生原因 & 赔偿情况" />
                </div>
                <div>
                    <h2 className="mb-2 text-lg font-semibold text-slate-900">回滚状况</h2>
                    <p className="mb-3 text-sm text-slate-600">{data.rollbacks.summary}</p>
                    <IncidentTable rows={data.rollbacks.rows} detailHeader="引入原因 & 防患未然" />
                </div>
                <div>
                    <h2 className="mb-2 text-lg font-semibold text-slate-900">{data.p1PlusBugs.title}</h2>
                    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
                        <table className="min-w-[900px] w-full text-sm">
                            <thead>
                                <tr className="border-b border-slate-200 bg-slate-50 text-left">
                                    <th className="px-3 py-2 font-semibold">序号</th>
                                    <th className="px-3 py-2 font-semibold">优先级</th>
                                    <th className="px-3 py-2 font-semibold">平台</th>
                                    <th className="px-3 py-2 font-semibold">问题描述</th>
                                    <th className="px-3 py-2 font-semibold">产生原因 & 防患未然</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.p1PlusBugs.rows.map((r) => (
                                    <tr key={r.index} className="border-b border-slate-100">
                                        <td className="px-3 py-2 tabular-nums">{r.index}</td>
                                        <td className="px-3 py-2">{r.priority}</td>
                                        <td className="px-3 py-2">{r.platform}</td>
                                        <td className="px-3 py-2 text-slate-700">{r.description}</td>
                                        <td className="px-3 py-2 text-slate-600">{r.rootCause}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </section>

            {/* 3.2 新引入 Bug 共性问题 */}
            <section className="space-y-3">
                <h2 className="text-lg font-semibold text-slate-900">新引入 Bug 共性问题</h2>
                <p className="text-sm text-slate-600">{data.newIntroBugs.summary}</p>
                {data.newIntroBugs.rows.length > 0 ? (
                    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
                        <table className="min-w-[900px] w-full text-sm">
                            <thead>
                                <tr className="border-b border-slate-200 bg-slate-50 text-left">
                                    <th className="px-3 py-2 font-semibold">平台</th>
                                    <th className="px-3 py-2 font-semibold">共性问题</th>
                                    <th className="px-3 py-2 font-semibold">防患未然</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.newIntroBugs.rows.map((bug, idx) => (
                                    <tr key={bug.id} className="border-b border-slate-100">
                                        <td className="px-3 py-2 text-slate-700">{bug.platform}</td>
                                        <td className="px-3 py-2 text-slate-800">
                                            <a
                                                href={bug.url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="text-primary-600 hover:underline"
                                            >
                                                {bug.id} {bug.title}
                                            </a>
                                            <p className="mt-1 text-xs text-slate-500">
                                                优先级：{bug.priority} · 状态：{bug.state}
                                            </p>
                                        </td>
                                        <td className="px-3 py-2 text-slate-600">待补充</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <p className="text-sm text-slate-500">本期无新引入问题</p>
                )}
            </section>

            {/* 3.3 图表 */}
            <section className="space-y-4">
                <h2 className="text-lg font-semibold text-slate-900">数据展示说明</h2>
                <div className="grid gap-6 lg:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                        <p className="mb-2 text-center text-sm font-medium text-slate-800">
                            线上问题修复率
                        </p>
                        <div className="relative mx-auto h-44 w-56">
                            <Doughnut
                                data={halfGaugeData(charts.repairRate, '#3b82f6')}
                                options={halfGaugeOptions}
                            />
                            <div className="pointer-events-none absolute inset-0 flex items-end justify-center pb-2 text-2xl font-bold text-slate-900">
                                {charts.repairRate}%
                            </div>
                        </div>
                        <p className="mt-2 text-center text-xs text-slate-600">{charts.chartNotes.repair}</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                        <p className="mb-2 text-center text-sm font-medium text-slate-800">
                            线上问题新引入率（占比）
                        </p>
                        <div className="relative mx-auto h-44 w-56">
                            <Doughnut
                                data={halfGaugeData(
                                    Math.min(100, charts.newIntroPercent),
                                    '#fb7185',
                                )}
                                options={halfGaugeOptions}
                            />
                            <div className="pointer-events-none absolute inset-0 flex items-end justify-center pb-2 text-2xl font-bold text-slate-900">
                                {charts.newIntroPercent}%
                            </div>
                        </div>
                        <p className="mt-2 text-center text-xs text-slate-600">{charts.chartNotes.newIntro}</p>
                    </div>
                </div>

                <div className="grid gap-6 lg:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                        <p className="mb-2 text-sm font-medium text-slate-800">
                            线上问题优先级（不含已拒绝 & 不解决）
                        </p>
                        <div className="mx-auto h-64 max-w-sm">
                            <Pie 
                                data={pieData} 
                                options={{ 
                                    maintainAspectRatio: false, 
                                    plugins: { 
                                        legend: { position: 'right' },
                                        // @ts-ignore - datalabels plugin
                                        datalabels: {
                                            display: true,
                                            color: '#1e293b',
                                            font: { weight: 'bold', size: 13 },
                                            formatter: (value: number, context: any) => {
                                                const total = context.dataset.data.reduce((a: number, b: number) => a + b, 0);
                                                const percent = total > 0 ? ((value / total) * 100).toFixed(1) : '0';
                                                return percent + '%';
                                            },
                                            anchor: 'end',
                                            align: 'start',
                                            offset: 8,
                                        }
                                    } 
                                }} 
                            />
                        </div>
                        <p className="mt-2 text-xs text-slate-600">{charts.chartNotes.priority}</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                        <p className="mb-2 text-sm font-medium text-slate-800">平台线上 bug 分布</p>
                        <div className="mx-auto h-72 max-w-md">
                            <Radar
                                data={radarData}
                                options={{
                                    maintainAspectRatio: false,
                                    scales: {
                                        r: {
                                            beginAtZero: true,
                                            ticks: { display: true, stepSize: 1 },
                                            pointLabels: {
                                                font: { size: 11 },
                                                color: '#475569',
                                            }
                                        },
                                    },
                                    plugins: {
                                        legend: { display: false },
                                        // @ts-ignore - datalabels plugin
                                        datalabels: {
                                            display: true,
                                            color: '#1e293b',
                                            font: { weight: 'bold', size: 11 },
                                            formatter: (value: number) => value.toString(),
                                            anchor: 'end',
                                            align: 'end',
                                            offset: 4,
                                        }
                                    }
                                }}
                            />
                        </div>
                        <p className="mt-2 text-xs text-slate-600">{charts.chartNotes.platform}</p>
                    </div>
                </div>

                <div className="grid gap-6 lg:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                        <p className="mb-2 text-sm font-medium text-slate-800">问题分类分布</p>
                        <div className="mx-auto h-64 max-w-sm">
                            <Pie 
                                data={problemCategoryData} 
                                options={{ 
                                    maintainAspectRatio: false, 
                                    plugins: { 
                                        legend: { position: 'right' },
                                        // @ts-ignore - datalabels plugin
                                        datalabels: {
                                            display: true,
                                            color: '#1e293b',
                                            font: { weight: 'bold', size: 12 },
                                            formatter: (value: number, context: any) => {
                                                const total = context.dataset.data.reduce((a: number, b: number) => a + b, 0);
                                                const percent = total > 0 ? ((value / total) * 100).toFixed(1) : '0';
                                                return percent + '%';
                                            },
                                            anchor: 'end',
                                            align: 'start',
                                            offset: 8,
                                        }
                                    } 
                                }} 
                            />
                        </div>
                        <p className="mt-2 text-xs text-slate-600">{charts.chartNotes.problemCategory}</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                        <p className="mb-2 text-sm font-medium text-slate-800">缺陷类别分布</p>
                        <div className="mx-auto h-64 max-w-sm">
                            <Pie 
                                data={defectTypeData} 
                                options={{ 
                                    maintainAspectRatio: false, 
                                    plugins: { 
                                        legend: { position: 'right' },
                                        // @ts-ignore - datalabels plugin
                                        datalabels: {
                                            display: true,
                                            color: '#1e293b',
                                            font: { weight: 'bold', size: 12 },
                                            formatter: (value: number, context: any) => {
                                                const total = context.dataset.data.reduce((a: number, b: number) => a + b, 0);
                                                const percent = total > 0 ? ((value / total) * 100).toFixed(1) : '0';
                                                return percent + '%';
                                            },
                                            anchor: 'end',
                                            align: 'start',
                                            offset: 8,
                                        }
                                    } 
                                }} 
                            />
                        </div>
                        <p className="mt-2 text-xs text-slate-600">{charts.chartNotes.defectType}</p>
                    </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <p className="mb-2 text-sm font-medium text-slate-800">
                        线上问题月趋势（不含已拒绝 & 不解决）
                    </p>
                    <div className="h-80">
                        <Line
                            data={lineData}
                            options={{
                                maintainAspectRatio: false,
                                scales: { 
                                    y: { 
                                        beginAtZero: true,
                                        ticks: { stepSize: 1 }
                                    } 
                                },
                                plugins: { 
                                    legend: { position: 'top' },
                                    // @ts-ignore - datalabels plugin
                                    datalabels: {
                                        display: true,
                                        anchor: 'end',
                                        align: 'top',
                                        color: '#64748b',
                                        font: { size: 10 },
                                        formatter: (value: number) => value.toString(),
                                    }
                                },
                            }}
                        />
                    </div>
                    <p className="mt-2 text-xs text-slate-600">{charts.chartNotes.trend}</p>
                </div>
            </section>

            <section className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-6">
                <h2 className="text-base font-semibold text-slate-900">{data.narrative.title}</h2>
                <p className="mt-2 text-sm text-slate-700">{data.narrative.summary}</p>
                <ul className="mt-3 list-inside list-disc space-y-1 text-sm text-slate-700">
                    {data.narrative.bullets.map((b) => (
                        <li key={b}>{b}</li>
                    ))}
                </ul>
            </section>
        </div>
    );
}

function IncidentTable({
    rows,
    detailHeader,
}: {
    rows: { time: string; description: string; detail: string }[];
    detailHeader: string;
}) {
    return (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-[720px] w-full text-sm">
                <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left">
                        <th className="px-3 py-2 font-semibold">时间</th>
                        <th className="px-3 py-2 font-semibold">问题描述</th>
                        <th className="px-3 py-2 font-semibold">{detailHeader}</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((r, i) => (
                        <tr key={i} className="border-b border-slate-100">
                            <td className="whitespace-nowrap px-3 py-2 text-slate-700">{r.time}</td>
                            <td className="px-3 py-2 text-slate-800">{r.description}</td>
                            <td className="px-3 py-2 text-slate-600">{r.detail}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
