'use client';

/**
 * 质量分析：具体指标、资损/回滚/P1、图表；数据来自 /api/quality-report（PingCode 或演示）
 */
import { useCallback, useEffect, useRef, useState } from 'react';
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
import type { QualityReportPayload, QualityAnalysisSummary } from '@/lib/quality-report-types';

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
    const [compare, setCompare] = useState(false); // 默认不勾选同比对比
    const [loading, setLoading] = useState(false);
    const [data, setData] = useState<ApiResponse | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loadProgress, setLoadProgress] = useState('');
    const [cacheHit, setCacheHit] = useState(false);
    const [staleData, setStaleData] = useState<ApiResponse | null>(null); // 上一次的结果

    const load = useCallback(async (forceRefresh = false, showStaleFirst = false) => {
        // 如果有旧数据且用户选择先展示旧数据，立即展示
        if (showStaleFirst && staleData) {
            setData(staleData);
            setError(null);
        }
        
        setLoading(true);
        setError(null);
        setCacheHit(false);
        setLoadProgress(forceRefresh ? '正在刷新数据...' : '正在加载数据...');
        
        try {
            const q = new URLSearchParams({ period, compare: String(compare) });
            if (forceRefresh) {
                q.append('refresh', 'true');
            }
            
            const startTime = Date.now();
            const res = await fetch(`/api/quality-report?${q}`);
            const loadTime = Date.now() - startTime;
            
            if (!res.ok) {
                throw new Error('加载失败');
            }
            
            setLoadProgress('正在处理数据...');
            const json = (await res.json()) as ApiResponse;
            setData(json);
            
            // 保存为旧数据，供下次优先展示
            setStaleData(json);
            
            // 检测是否缓存命中（加载时间<500ms 视为缓存命中）
            if (loadTime < 500) {
                setCacheHit(true);
                setLoadProgress(`加载完成（缓存命中，${loadTime}ms）`);
            } else {
                setLoadProgress(`加载完成（${loadTime}ms）`);
            }
        } catch (err) {
            console.error('加载失败:', err);
            // 如果有旧数据，保持展示旧数据
            if (!staleData) {
                setError('无法加载质量报告，请稍后重试');
                setData(null);
            } else {
                setLoadProgress('数据刷新失败，显示上次缓存结果');
            }
        } finally {
            setLoading(false);
        }
    }, [period, compare, staleData]);

    // 首次渲染时优先展示缓存数据（如果有），然后后台刷新
    useEffect(() => {
        // 检查 sessionStorage 中是否有缓存数据
        const cached = sessionStorage.getItem(`quality-report-${period}-${compare}`);
        if (cached) {
            try {
                const parsed = JSON.parse(cached) as ApiResponse;
                setStaleData(parsed);
                setData(parsed); // 优先展示旧数据
                setCacheHit(true);
                setLoadProgress('显示缓存数据，后台刷新中...');
                // 后台静默刷新
                load(false, false);
                return;
            } catch (e) {
                console.error('缓存解析失败:', e);
            }
        }
        
        // 没有缓存时才加载
        if (!data && !loading) {
            load();
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // 保存数据到 sessionStorage
    useEffect(() => {
        if (data) {
            try {
                sessionStorage.setItem(`quality-report-${period}-${compare}`, JSON.stringify(data));
            } catch (e) {
                console.error('缓存保存失败:', e);
            }
        }
    }, [data, period, compare]);

    // 只在首次加载且无数据时显示 loading
    if (loading && !data && !staleData) {
        return (
            <div className="flex min-h-[40vh] flex-col items-center justify-center gap-4 p-8">
                <div className="h-12 w-12 animate-spin rounded-full border-3 border-primary-500 border-t-transparent" />
                <div className="text-center">
                    <p className="text-sm font-medium text-slate-700">{loadProgress}</p>
                </div>
            </div>
        );
    }
    
    // 无数据时显示提示
    if (!data && !loading) {
        return (
            <div className="flex min-h-[40vh] flex-col items-center justify-center gap-4 p-8">
                <div className="text-center">
                    <p className="text-sm text-slate-600">{loadProgress || '暂无数据'}</p>
                    <button
                        onClick={() => load()}
                        className="mt-4 rounded-lg bg-primary-600 px-6 py-2 text-sm font-medium text-white hover:bg-primary-700"
                    >
                        加载数据
                    </button>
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

    const prevPieData = {
        labels: charts.previousPriorityPie?.map((s) => s.label) || [],
        datasets: [{
            data: charts.previousPriorityPie?.map((s) => s.count) || [],
            backgroundColor: ['#fb923c', '#7dd3fc', '#f87171', '#86efac'],
        }],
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

    const prevProblemCategoryData = {
        labels: charts.previousProblemCategoryPie?.map((s) => s.label) || [],
        datasets: [{
            data: charts.previousProblemCategoryPie?.map((s) => s.count) || [],
            backgroundColor: ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#a78bfa', '#f472b6', '#9ca3af'],
        }],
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

    const prevDefectTypeData = {
        labels: charts.previousDefectTypePie?.map((s) => s.label) || [],
        datasets: [{
            data: charts.previousDefectTypePie?.map((s) => s.count) || [],
            backgroundColor: ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#a78bfa', '#f472b6', '#9ca3af', '#fb923c', '#2dd4bf', '#c084fc'],
        }],
    };

    const radarData = {
        labels: charts.platformRadar.map((p) => p.label),
        datasets: [
            {
                label: `本期 (${data.periodLabel})`,
                data: charts.platformRadar.map((p) => p.value),
                backgroundColor: 'rgba(99, 102, 241, 0.2)',
                borderColor: 'rgb(99, 102, 241)',
                borderWidth: 2,
            },
            ...(charts.previousPlatformRadar && charts.previousPlatformRadar.length > 0 ? [{
                label: `对比期 (${data.compareLabel})`,
                data: charts.previousPlatformRadar.map((p) => p.value),
                backgroundColor: 'rgba(244, 114, 182, 0.2)',
                borderColor: 'rgb(244, 114, 182)',
                borderWidth: 2,
            }] : []),
        ],
    };

    const lineData = {
        labels: charts.monthlyTrend.map((m) => `${data.periodLabel.slice(0, 4)}-${m.month}`),
        datasets: [
            {
                label: `本期 (${data.periodLabel})`,
                data: charts.monthlyTrend.map((m) => m.count),
                borderColor: 'rgb(59, 130, 246)',
                backgroundColor: 'rgba(59, 130, 246, 0.08)',
                fill: true,
                tension: 0.35,
            },
            ...(charts.previousMonthlyTrend && charts.previousMonthlyTrend.length > 0 ? [{
                label: `对比期 (${data.compareLabel})`,
                data: charts.previousMonthlyTrend.map((m) => m.count),
                borderColor: 'rgb(244, 114, 182)',
                backgroundColor: 'rgba(244, 114, 182, 0.08)',
                borderDash: [6, 4],
                fill: false,
                tension: 0.35,
            }] : []),
            {
                label: `警戒线 (${charts.warningLine})`,
                data: charts.monthlyTrend.map(() => charts.warningLine),
                borderColor: 'rgb(148, 163, 184)',
                borderDash: [4, 4],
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
                                // 切换周期时，只展示缓存（如果有），不自动刷新
                                const newPeriod = e.target.value;
                                const cached = sessionStorage.getItem(`quality-report-${newPeriod}-${compare}`);
                                if (cached) {
                                    try {
                                        const parsed = JSON.parse(cached) as ApiResponse;
                                        setStaleData(parsed);
                                        setData(parsed);
                                        setCacheHit(true);
                                        setLoadProgress('显示缓存数据');
                                        return;
                                    } catch (e) {
                                        console.error('缓存解析失败:', e);
                                    }
                                }
                                // 无缓存时清空数据，等待用户手动刷新
                                setData(null);
                                setStaleData(null);
                                setLoadProgress('请选择刷新按钮加载数据');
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
                                // 切换对比时，只展示缓存（如果有），不自动刷新
                                const newCompare = e.target.checked;
                                const cached = sessionStorage.getItem(`quality-report-${period}-${newCompare}`);
                                if (cached) {
                                    try {
                                        const parsed = JSON.parse(cached) as ApiResponse;
                                        setStaleData(parsed);
                                        setData(parsed);
                                        setCacheHit(true);
                                        setLoadProgress('显示缓存数据');
                                        return;
                                    } catch (e) {
                                        console.error('缓存解析失败:', e);
                                    }
                                }
                                // 无缓存时清空数据，等待用户手动刷新
                                setData(null);
                                setStaleData(null);
                                setLoadProgress('请选择刷新按钮加载数据');
                            }}
                            className="rounded border-slate-300"
                        />
                        同比对比
                    </label>
                    <button
                        type="button"
                        onClick={() => load(true, true)}
                        disabled={loading}
                        className={`flex items-center gap-2 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-70`}
                    >
                        {loading && (
                            <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                            </svg>
                        )}
                        {loading ? '刷新中...' : '刷新'}
                    </button>
                    {cacheHit && (
                        <span className="text-xs text-emerald-600 font-medium">✓ 缓存已命中</span>
                    )}
                </div>
            </header>

            {/* 3.1 具体指标 */}
            <section className="space-y-3">
                <h2 className="text-lg font-semibold text-slate-900">质量指标</h2>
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
                    <h2 className="mb-2 text-lg font-semibold text-slate-900">资损分析</h2>
                    <p className="mb-3 text-sm text-slate-600">{data.financialLosses.summary}</p>
                    <IncidentTable rows={data.financialLosses.rows} detailHeader="发生原因 & 赔偿情况" />
                </div>
                <div>
                    <h2 className="mb-2 text-lg font-semibold text-slate-900">回滚分析</h2>
                    <p className="mb-3 text-sm text-slate-600">{data.rollbacks.summary}</p>
                    <IncidentTable rows={data.rollbacks.rows} detailHeader="引入原因 (AI 分析) & 防患未然" />
                </div>
                <div>
                    <h2 className="mb-2 text-lg font-semibold text-slate-900">{data.p1PlusBugs.title}</h2>
                    {data.p1PlusBugs.rows.length > 0 && (
                        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
                            <table className="min-w-[1100px] w-full text-sm">
                                <thead>
                                    <tr className="border-b border-slate-200 bg-slate-50 text-left">
                                        <th className="px-3 py-2 font-semibold">序号</th>
                                        <th className="px-3 py-2 font-semibold">优先级</th>
                                        <th className="px-3 py-2 font-semibold">平台</th>
                                        <th className="px-3 py-2 font-semibold">问题工单</th>
                                        <th className="px-3 py-2 font-semibold">产生原因 & 防患未然</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.p1PlusBugs.rows.map((r) => (
                                        <tr key={r.id || r.index} className="border-b border-slate-100">
                                            <td className="px-3 py-2 tabular-nums">{r.index}</td>
                                            <td className="px-3 py-2">{r.priority}</td>
                                            <td className="px-3 py-2">{r.platform}</td>
                                            <td className="px-3 py-2 text-slate-800">
                                                {r.url && (r.id || r.title) ? (
                                                    <>
                                                        <a
                                                            href={r.url}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="text-primary-600 hover:underline"
                                                        >
                                                            {r.id} {r.title}
                                                        </a>
                                                        {r.state && (
                                                            <p className="mt-1 text-xs text-slate-500">
                                                                状态：{r.state}
                                                            </p>
                                                        )}
                                                    </>
                                                ) : (
                                                    <span>{r.description}</span>
                                                )}
                                            </td>
                                            <td className="px-3 py-2 text-slate-600">{r.rootCause}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </section>

            {/* 3.2 新引入 Bug 分析 */}
            <section className="space-y-3">
                <h2 className="text-lg font-semibold text-slate-900">新引入 Bug 分析</h2>
                <p className="text-sm text-slate-600">{data.newIntroBugs.summary}</p>
                {data.newIntroBugs.rows.length > 0 ? (
                    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
                        <table className="min-w-[1100px] w-full text-sm">
                            <thead>
                                <tr className="border-b border-slate-200 bg-slate-50 text-left">
                                    <th className="px-3 py-2 font-semibold">平台</th>
                                    <th className="px-3 py-2 font-semibold">问题工单</th>
                                    <th className="px-3 py-2 font-semibold">引入原因 (AI 分析)</th>
                                    <th className="px-3 py-2 font-semibold">防范未然 (AI 分析)</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.newIntroBugs.rows.map((bug) => (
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
                                        <td className="max-w-md px-3 py-2 text-slate-700">
                                            {bug.introductionReason ?? '—'}
                                        </td>
                                        <td className="max-w-md px-3 py-2 text-slate-600">
                                            {bug.preventionMeasure ?? '—'}
                                        </td>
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
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm chart-container">
                        <p className="mb-3 text-center text-sm font-medium text-slate-800">
                            线上问题修复率
                        </p>
                        {compare && charts.previousRepairRate !== null && charts.previousRepairRate !== undefined ? (
                            <>
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <p className="mb-2 text-center text-xs text-slate-600">本期 ({data.periodLabel})</p>
                                        <div className="relative mx-auto h-36 w-40">
                                            <Doughnut
                                                data={halfGaugeData(charts.repairRate, '#3b82f6')}
                                                options={halfGaugeOptions}
                                            />
                                            <div className="pointer-events-none absolute inset-0 flex items-end justify-center pb-2 text-xl font-bold text-slate-900">
                                                {charts.repairRate}%
                                            </div>
                                        </div>
                                    </div>
                                    <div>
                                        <p className="mb-2 text-center text-xs text-slate-600">对比期 ({data.compareLabel})</p>
                                        <div className="relative mx-auto h-36 w-40">
                                            <Doughnut
                                                data={halfGaugeData(charts.previousRepairRate, '#3b82f6')}
                                                options={halfGaugeOptions}
                                            />
                                            <div className="pointer-events-none absolute inset-0 flex items-end justify-center pb-2 text-xl font-bold text-slate-900">
                                                {charts.previousRepairRate}%
                                            </div>
                                        </div>
                                    </div>
                                </div>
                                <div className="mt-3 flex justify-center gap-2 text-xs">
                                    <span className={`flex items-center gap-1 font-semibold ${
                                        charts.repairRate >= (charts.previousRepairRate ?? 0) ? 'text-emerald-600' : 'text-rose-600'
                                    }`}>
                                        {charts.repairRate >= (charts.previousRepairRate ?? 0) ? '↑' : '↓'}{Math.abs(charts.repairRate - (charts.previousRepairRate ?? 0)).toFixed(1)}pp
                                    </span>
                                </div>
                            </>
                        ) : (
                            <div className="relative mx-auto h-44 w-56">
                                <Doughnut
                                    data={halfGaugeData(charts.repairRate, '#3b82f6')}
                                    options={halfGaugeOptions}
                                />
                                <div className="pointer-events-none absolute inset-0 flex items-end justify-center pb-2 text-2xl font-bold text-slate-900">
                                    {charts.repairRate}%
                                </div>
                            </div>
                        )}
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm chart-container">
                        <p className="mb-3 text-center text-sm font-medium text-slate-800">
                            线上问题新引入率（占比）
                        </p>
                        {compare && charts.previousNewIntroPercent !== null && charts.previousNewIntroPercent !== undefined ? (
                            <>
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <p className="mb-2 text-center text-xs text-slate-600">本期 ({data.periodLabel})</p>
                                        <div className="relative mx-auto h-36 w-40">
                                            <Doughnut
                                                data={halfGaugeData(
                                                    Math.min(100, charts.newIntroPercent),
                                                    '#fb7185',
                                                )}
                                                options={halfGaugeOptions}
                                            />
                                            <div className="pointer-events-none absolute inset-0 flex items-end justify-center pb-2 text-xl font-bold text-slate-900">
                                                {charts.newIntroPercent}%
                                            </div>
                                        </div>
                                    </div>
                                    <div>
                                        <p className="mb-2 text-center text-xs text-slate-600">对比期 ({data.compareLabel})</p>
                                        <div className="relative mx-auto h-36 w-40">
                                            <Doughnut
                                                data={halfGaugeData(
                                                    Math.min(100, charts.previousNewIntroPercent),
                                                    '#fb7185',
                                                )}
                                                options={halfGaugeOptions}
                                            />
                                            <div className="pointer-events-none absolute inset-0 flex items-end justify-center pb-2 text-xl font-bold text-slate-900">
                                                {charts.previousNewIntroPercent}%
                                            </div>
                                        </div>
                                    </div>
                                </div>
                                <div className="mt-3 flex justify-center gap-2 text-xs">
                                    <span className={`flex items-center gap-1 font-semibold ${
                                        charts.newIntroPercent <= (charts.previousNewIntroPercent ?? 100) ? 'text-emerald-600' : 'text-rose-600'
                                    }`}>
                                        {charts.newIntroPercent <= (charts.previousNewIntroPercent ?? 100) ? '↓' : '↑'}{Math.abs(charts.newIntroPercent - (charts.previousNewIntroPercent ?? 0)).toFixed(1)}pp
                                    </span>
                                </div>
                            </>
                        ) : (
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
                        )}
                    </div>
                </div>

                <div className="grid gap-6 lg:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm chart-container">
                        <p className="mb-2 text-sm font-medium text-slate-800">
                            线上问题优先级（不含已拒绝 & 不解决）
                        </p>
                        {compare && charts.previousPriorityPie && charts.previousPriorityPie.length > 0 ? (
                            <>
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <p className="mb-2 text-center text-xs text-slate-600">本期 ({data.periodLabel})</p>
                                        <div className="mx-auto h-48">
                                            <Pie 
                                                data={pieData} 
                                                options={{ 
                                                    maintainAspectRatio: false, 
                                                    plugins: { 
                                                        legend: { display: false },
                                                        // @ts-ignore - datalabels plugin
                                                        datalabels: {
                                                            display: true,
                                                            color: '#1e293b',
                                                            font: { weight: 'bold', size: 11 },
                                                            formatter: (value: number, context: any) => {
                                                                const total = context.dataset.data.reduce((a: number, b: number) => a + b, 0);
                                                                const percent = total > 0 ? ((value / total) * 100).toFixed(1) : '0';
                                                                return percent + '%';
                                                            },
                                                            anchor: 'center',
                                                            align: 'center',
                                                        }
                                                    } 
                                                }} 
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <p className="mb-2 text-center text-xs text-slate-600">对比期 ({data.compareLabel})</p>
                                        <div className="mx-auto h-48">
                                            <Pie 
                                                data={prevPieData} 
                                                options={{ 
                                                    maintainAspectRatio: false, 
                                                    plugins: { 
                                                        legend: { display: false },
                                                        // @ts-ignore - datalabels plugin
                                                        datalabels: {
                                                            display: true,
                                                            color: '#1e293b',
                                                            font: { weight: 'bold', size: 11 },
                                                            formatter: (value: number, context: any) => {
                                                                const total = context.dataset.data.reduce((a: number, b: number) => a + b, 0);
                                                                const percent = total > 0 ? ((value / total) * 100).toFixed(1) : '0';
                                                                return percent + '%';
                                                            },
                                                            anchor: 'center',
                                                            align: 'center',
                                                        }
                                                    } 
                                                }} 
                                            />
                                        </div>
                                    </div>
                                </div>
                                <div className="mt-3 flex justify-center gap-4 text-xs">
                                    <span className="flex items-center gap-1">
                                        <span className="h-3 w-3 rounded-full bg-[#fb923c]"></span> P0
                                    </span>
                                    <span className="flex items-center gap-1">
                                        <span className="h-3 w-3 rounded-full bg-[#7dd3fc]"></span> P1
                                    </span>
                                    <span className="flex items-center gap-1">
                                        <span className="h-3 w-3 rounded-full bg-[#f87171]"></span> P2
                                    </span>
                                    <span className="flex items-center gap-1">
                                        <span className="h-3 w-3 rounded-full bg-[#86efac]"></span> P3/P4
                                    </span>
                                </div>
                            </>
                        ) : (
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
                        )}
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm chart-container">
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

                    </div>
                </div>

                <div className="grid gap-6 lg:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                        <p className="mb-2 text-sm font-medium text-slate-800">问题分类分布</p>
                        {compare && charts.previousProblemCategoryPie && charts.previousProblemCategoryPie.length > 0 ? (
                            <>
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <p className="mb-2 text-center text-xs text-slate-600">本期 ({data.periodLabel})</p>
                                        <div className="mx-auto h-48">
                                            <Pie 
                                                data={problemCategoryData} 
                                                options={{ 
                                                    maintainAspectRatio: false, 
                                                    plugins: { 
                                                        legend: { display: false },
                                                        // @ts-ignore - datalabels plugin
                                                        datalabels: {
                                                            display: true,
                                                            color: '#1e293b',
                                                            font: { weight: 'bold', size: 11 },
                                                            formatter: (value: number, context: any) => {
                                                                const total = context.dataset.data.reduce((a: number, b: number) => a + b, 0);
                                                                const percent = total > 0 ? ((value / total) * 100).toFixed(1) : '0';
                                                                return percent + '%';
                                                            },
                                                            anchor: 'center',
                                                            align: 'center',
                                                        }
                                                    } 
                                                }} 
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <p className="mb-2 text-center text-xs text-slate-600">对比期 ({data.compareLabel})</p>
                                        <div className="mx-auto h-48">
                                            <Pie 
                                                data={prevProblemCategoryData} 
                                                options={{ 
                                                    maintainAspectRatio: false, 
                                                    plugins: { 
                                                        legend: { display: false },
                                                        // @ts-ignore - datalabels plugin
                                                        datalabels: {
                                                            display: true,
                                                            color: '#1e293b',
                                                            font: { weight: 'bold', size: 11 },
                                                            formatter: (value: number, context: any) => {
                                                                const total = context.dataset.data.reduce((a: number, b: number) => a + b, 0);
                                                                const percent = total > 0 ? ((value / total) * 100).toFixed(1) : '0';
                                                                return percent + '%';
                                                            },
                                                            anchor: 'center',
                                                            align: 'center',
                                                        }
                                                    } 
                                                }} 
                                            />
                                        </div>
                                    </div>
                                </div>
                                <div className="mt-3 flex justify-center gap-4 text-xs">
                                    <span className="flex items-center gap-1">
                                        <span className="h-3 w-3 rounded-full bg-[#f87171]"></span> 代码缺陷
                                    </span>
                                    <span className="flex items-center gap-1">
                                        <span className="h-3 w-3 rounded-full bg-[#fbbf24]"></span> 功能缺陷
                                    </span>
                                    <span className="flex items-center gap-1">
                                        <span className="h-3 w-3 rounded-full bg-[#34d399]"></span> 性能问题
                                    </span>
                                </div>
                            </>
                        ) : (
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
                        )}
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                        <p className="mb-2 text-sm font-medium text-slate-800">缺陷类别分布</p>
                        {compare && charts.previousDefectTypePie && charts.previousDefectTypePie.length > 0 ? (
                            <>
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <p className="mb-2 text-center text-xs text-slate-600">本期 ({data.periodLabel})</p>
                                        <div className="mx-auto h-48">
                                            <Pie 
                                                data={defectTypeData} 
                                                options={{ 
                                                    maintainAspectRatio: false, 
                                                    plugins: { 
                                                        legend: { display: false },
                                                        // @ts-ignore - datalabels plugin
                                                        datalabels: {
                                                            display: true,
                                                            color: '#1e293b',
                                                            font: { weight: 'bold', size: 11 },
                                                            formatter: (value: number, context: any) => {
                                                                const total = context.dataset.data.reduce((a: number, b: number) => a + b, 0);
                                                                const percent = total > 0 ? ((value / total) * 100).toFixed(1) : '0';
                                                                return percent + '%';
                                                            },
                                                            anchor: 'center',
                                                            align: 'center',
                                                        }
                                                    } 
                                                }} 
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <p className="mb-2 text-center text-xs text-slate-600">对比期 ({data.compareLabel})</p>
                                        <div className="mx-auto h-48">
                                            <Pie 
                                                data={prevDefectTypeData} 
                                                options={{ 
                                                    maintainAspectRatio: false, 
                                                    plugins: { 
                                                        legend: { display: false },
                                                        // @ts-ignore - datalabels plugin
                                                        datalabels: {
                                                            display: true,
                                                            color: '#1e293b',
                                                            font: { weight: 'bold', size: 11 },
                                                            formatter: (value: number, context: any) => {
                                                                const total = context.dataset.data.reduce((a: number, b: number) => a + b, 0);
                                                                const percent = total > 0 ? ((value / total) * 100).toFixed(1) : '0';
                                                                return percent + '%';
                                                            },
                                                            anchor: 'center',
                                                            align: 'center',
                                                        }
                                                    } 
                                                }} 
                                            />
                                        </div>
                                    </div>
                                </div>
                            </>
                        ) : (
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
                        )}
                    </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm chart-container">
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

            {/* LLM 智能分析总结 */}
            {data.llmSummary && (
                <section className="space-y-6">
                    <div className="flex items-center justify-between">
                        <h2 className="text-lg font-semibold text-slate-900">🤖 AI 智能分析总结</h2>
                        <div className="flex items-center gap-3">
                            <div className="flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-1.5">
                                <span className="text-xs text-slate-600">综合评分</span>
                                <span className={`text-lg font-bold ${
                                    data.llmSummary.overallScore >= 90 ? 'text-emerald-600' :
                                    data.llmSummary.overallScore >= 75 ? 'text-blue-600' :
                                    data.llmSummary.overallScore >= 60 ? 'text-amber-600' : 'text-rose-600'
                                }`}>
                                    {data.llmSummary.overallScore}
                                </span>
                            </div>
                            <span className={`rounded-md px-2.5 py-1 text-sm font-semibold ${
                                data.llmSummary.overallRating === '优秀' ? 'bg-emerald-100 text-emerald-800' :
                                data.llmSummary.overallRating === '良好' ? 'bg-blue-100 text-blue-800' :
                                data.llmSummary.overallRating === '一般' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
                            }`}>
                                {data.llmSummary.overallRating}
                            </span>
                        </div>
                    </div>

                    {/* 核心发现问题 */}
                    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                        <h3 className="mb-3 flex items-center gap-2 text-base font-semibold text-slate-900">
                            <svg className="h-5 w-5 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                            </svg>
                            核心发现问题
                        </h3>
                        <ul className="space-y-2">
                            {data.llmSummary.keyFindings.map((finding, i) => (
                                <li key={i} className="flex items-start gap-2 text-sm text-slate-700">
                                    <span className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-semibold text-blue-700">
                                        {i + 1}
                                    </span>
                                    <span>{finding}</span>
                                </li>
                            ))}
                        </ul>
                    </div>

                    {/* 风险识别 */}
                    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                        <h3 className="mb-3 flex items-center gap-2 text-base font-semibold text-slate-900">
                            <svg className="h-5 w-5 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                            </svg>
                            风险识别
                        </h3>
                        <div className="space-y-2">
                            {data.llmSummary.risks.map((risk, i) => (
                                <div
                                    key={i}
                                    className={`flex items-start gap-3 rounded-lg border p-3 ${
                                        risk.level === '高' ? 'border-rose-200 bg-rose-50' :
                                        risk.level === '中' ? 'border-amber-200 bg-amber-50' : 'border-blue-200 bg-blue-50'
                                    }`}
                                >
                                    <span className={`shrink-0 rounded px-2 py-0.5 text-xs font-semibold ${
                                        risk.level === '高' ? 'bg-rose-200 text-rose-800' :
                                        risk.level === '中' ? 'bg-amber-200 text-amber-800' : 'bg-blue-200 text-blue-800'
                                    }`}>
                                        {risk.level}风险
                                    </span>
                                    <span className="text-sm text-slate-700">{risk.description}</span>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* 改进建议 */}
                    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                        <h3 className="mb-3 flex items-center gap-2 text-base font-semibold text-slate-900">
                            <svg className="h-5 w-5 text-emerald-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                            </svg>
                            改进建议
                        </h3>
                        <ul className="space-y-2">
                            {data.llmSummary.recommendations.map((rec, i) => (
                                <li key={i} className="flex items-start gap-2 text-sm text-slate-700">
                                    <span className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-semibold text-emerald-700">
                                        {String.fromCharCode(65 + i)}
                                    </span>
                                    <span>{rec}</span>
                                </li>
                            ))}
                        </ul>
                    </div>

                    {/* 行动计划 */}
                    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                        <h3 className="mb-3 flex items-center gap-2 text-base font-semibold text-slate-900">
                            <svg className="h-5 w-5 text-violet-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
                            </svg>
                            行动计划
                        </h3>
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="border-b border-slate-200 bg-slate-50 text-left">
                                        <th className="px-3 py-2 font-semibold text-slate-700">优先级</th>
                                        <th className="px-3 py-2 font-semibold text-slate-700">行动项</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.llmSummary.actionPlan.map((action, i) => (
                                        <tr key={i} className="border-b border-slate-100">
                                            <td className="px-3 py-3">
                                                <span className={`rounded px-2 py-1 text-xs font-semibold ${
                                                    action.priority === 'P0' ? 'bg-rose-100 text-rose-800' :
                                                    action.priority === 'P1' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'
                                                }`}>
                                                    {action.priority}
                                                </span>
                                            </td>
                                            <td className="px-3 py-3 text-slate-700">{action.action}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </section>
            )}
        </div>
    );
}

function IncidentTable({
    rows,
    detailHeader,
}: {
    rows: Array<{
        time: string;
        detail: string;
        description?: string;
        id?: string;
        title?: string;
        url?: string;
        priority?: string;
        state?: string;
        platform?: string;
    }>;
    detailHeader: string;
}) {
    // 无数据时不展示表头
    if (!rows || rows.length === 0) {
        return null;
    }
    
    return (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-[900px] w-full text-sm">
                <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left">
                        <th className="px-3 py-2 font-semibold">时间</th>
                        <th className="px-3 py-2 font-semibold">问题工单</th>
                        <th className="px-3 py-2 font-semibold">{detailHeader}</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((r, i) => (
                        <tr key={r.id || i} className="border-b border-slate-100">
                            <td className="whitespace-nowrap px-3 py-2 text-slate-700">{r.time}</td>
                            <td className="px-3 py-2 text-slate-800">
                                {r.url && (r.id || r.title) ? (
                                    <>
                                        <a
                                            href={r.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-primary-600 hover:underline"
                                        >
                                            {r.id} {r.title}
                                        </a>
                                        {(r.priority || r.state) && (
                                            <p className="mt-1 text-xs text-slate-500">
                                                {r.priority ? `优先级：${r.priority}` : ''}
                                                {r.priority && r.state ? ' · ' : ''}
                                                {r.state ? `状态：${r.state}` : ''}
                                            </p>
                                        )}
                                    </>
                                ) : (
                                    <span>{r.description || '-'}</span>
                                )}
                            </td>
                            <td className="px-3 py-2 text-slate-600">{r.detail}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
