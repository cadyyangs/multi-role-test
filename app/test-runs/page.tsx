'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
    PLATFORMS, ENVIRONMENTS, TEST_TYPES, STATUSES,
    withAll,
} from '@/lib/test-run-options';
import { HeaderFilter } from '@/components/header-filter';
import { LocalPlaywrightTokenPanel } from '@/components/local-playwright-token-panel';
import { getLocalTokenForPlatform } from '@/lib/local-playwright-tokens';

interface TestRun {
    id: string;
    runId: string;
    platform: string | null;
    taskName: string | null;
    requirement: {
        id: string;
        key: string;
        title: string;
        source: string | null;
    } | null;
    environment: string;
    testType: string;
    status: string;
    passRate: number;
    startTime: string;
    durationMs: number | null;
    totalCases: number;
    passedCases: number;
    failedCases: number;
    _count: {
        results: number;
    };
}

const platformOptions = withAll(PLATFORMS);
const environmentOptions = withAll(ENVIRONMENTS);
const testTypeOptions = withAll(TEST_TYPES);
const statusOptions = withAll(STATUSES);

export default function TestRunsPage() {
    const [runs, setRuns] = useState<TestRun[]>([]);
    const [loading, setLoading] = useState(true);
    const [retryingRunId, setRetryingRunId] = useState<string | null>(null);
    const [filter, setFilter] = useState({
        platform: '',
        environment: '',
        testType: '',
        status: '',
    });

    useEffect(() => {
        loadRuns();
    }, [filter]);

    async function loadRuns() {
        setLoading(true);
        try {
            const params = new URLSearchParams();
            if (filter.platform) params.append('platform', filter.platform);
            if (filter.environment) params.append('environment', filter.environment);
            if (filter.testType) params.append('testType', filter.testType);
            if (filter.status) params.append('status', filter.status);

            const res = await fetch(`/api/test-runs?limit=50&${params.toString()}`);
            const data = await res.json();
            setRuns(data.runs);
        } catch (error) {
            console.error('Failed to load test runs:', error);
        } finally {
            setLoading(false);
        }
    }

    async function handleDelete(run: TestRun) {
        if (!confirm(`确定删除该测试任务？\n${run.runId}`)) {
            return;
        }
        try {
            const res = await fetch(`/api/test-runs/${encodeURIComponent(run.runId)}`, {
                method: 'DELETE',
            });
            if (!res.ok) {
                throw new Error('delete failed');
            }
            await loadRuns();
        } catch {
            alert('删除失败，请重试');
        }
    }

    async function handleRetry(run: TestRun) {
        if (!confirm(`确定重试该测试任务？\n${run.runId}\n将基于相同配置创建新的执行记录`)) {
            return;
        }
        setRetryingRunId(run.runId);
        try {
            const platformKey = run.platform?.trim() || 'douyin';
            const authToken = getLocalTokenForPlatform(platformKey);
            const res = await fetch(`/api/test-runs/${encodeURIComponent(run.runId)}/retry`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(authToken ? { authToken } : {}),
            });
            if (!res.ok) {
                const data = await res.json();
                throw new Error(data.error || '重试失败');
            }
            await loadRuns();
        } catch (err) {
            alert(err instanceof Error ? err.message : '重试失败，请稍后再试');
        } finally {
            setRetryingRunId(null);
        }
    }

    function getPlatformName(platform: string | null) {
        if (!platform) return '-';
        const found = platformOptions.find(p => p.value === platform);
        return found ? found.label : platform;
    }

    function getPlatformColor(platform: string | null) {
        const colors: Record<string, string> = {
            'douyin': 'bg-pink-100 text-pink-700',
            'xhs': 'bg-rose-100 text-rose-800',
            'jd': 'bg-red-100 text-red-700',
            'jd-micro': 'bg-orange-100 text-orange-700',
            'wechat': 'bg-green-100 text-green-700',
            'kuaishou': 'bg-blue-100 text-blue-700',
            'pinduoduo': 'bg-purple-100 text-purple-700',
        };
        return platform ? (colors[platform] || 'bg-gray-100 text-gray-700') : 'bg-gray-50 text-gray-400';
    }

    const getStatusDisplay = (status: string) => {
        if (status === 'success') return { bg: 'bg-green-100', text: 'text-green-800', label: '✅ 通过' };
        if (status === 'failure') return { bg: 'bg-red-100', text: 'text-red-800', label: '❌ 失败' };
        return { bg: 'bg-yellow-100', text: 'text-yellow-800', label: '⏳ 执行中' };
    };

    const hasActiveFilter = Object.values(filter).some(v => v !== '');

    return (
        <div className="p-4 sm:p-6 lg:p-8">
            {/* 标题和操作按钮 */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900">🤖 AI-test</h1>
                    <p className="text-sm text-slate-500 mt-1">自动化回归测试执行记录</p>
                </div>
                <Link
                    href="/test-runs/create"
                    className="w-full sm:w-auto bg-blue-500 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-600 transition text-center"
                >
                    + 新建测试
                </Link>
            </div>

            <LocalPlaywrightTokenPanel />

            {/* 统计卡片 */}
            {runs.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
                    <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4">
                        <div className="text-xs text-slate-500 mb-1">总执行次数</div>
                        <div className="text-xl font-bold text-slate-800">{runs.length}</div>
                    </div>
                    <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4">
                        <div className="text-xs text-slate-500 mb-1">成功</div>
                        <div className="text-xl font-bold text-green-600">{runs.filter((r: TestRun) => r.status === 'success').length}</div>
                    </div>
                    <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4">
                        <div className="text-xs text-slate-500 mb-1">失败</div>
                        <div className="text-xl font-bold text-red-600">{runs.filter((r: TestRun) => r.status === 'failure').length}</div>
                    </div>
                    <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4">
                        <div className="text-xs text-slate-500 mb-1">平均通过率</div>
                        <div className="text-xl font-bold text-blue-600">
                            {runs.length > 0
                                ? (runs.reduce((sum: number, r: TestRun) => sum + r.passRate, 0) / runs.length).toFixed(1)
                                : 0}%
                        </div>
                    </div>
                </div>
            )}

            {/* 表格 */}
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                {/* 筛选激活时显示重置入口 */}
                {hasActiveFilter && (
                    <div className="flex items-center gap-2 px-4 py-2 bg-blue-50 border-b border-blue-100 text-xs text-blue-700">
                        <span>已筛选</span>
                        <button
                            type="button"
                            onClick={() => setFilter({ platform: '', environment: '', testType: '', status: '' })}
                            className="underline hover:text-blue-900"
                        >
                            清除全部筛选
                        </button>
                    </div>
                )}
                <div className="overflow-x-auto">
                    <table className="w-full text-xs sm:text-sm">
                        <thead className="bg-slate-50">
                            <tr>
                                <th className="p-3 text-left font-medium text-slate-600">运行 ID</th>
                                <th className="p-3 text-left">
                                    <HeaderFilter
                                        label="平台"
                                        options={platformOptions}
                                        value={filter.platform}
                                        onChange={v => setFilter(prev => ({ ...prev, platform: v }))}
                                    />
                                </th>
                                <th className="p-3 text-left font-medium text-slate-600">任务名称</th>
                                <th className="p-3 text-left font-medium text-slate-600">时间</th>
                                <th className="p-3 text-left">
                                    <HeaderFilter
                                        label="环境"
                                        options={environmentOptions}
                                        value={filter.environment}
                                        onChange={v => setFilter(prev => ({ ...prev, environment: v }))}
                                    />
                                </th>
                                <th className="p-3 text-left">
                                    <HeaderFilter
                                        label="类型"
                                        options={testTypeOptions}
                                        value={filter.testType}
                                        onChange={v => setFilter(prev => ({ ...prev, testType: v }))}
                                    />
                                </th>
                                <th className="p-3 text-left">
                                    <HeaderFilter
                                        label="状态"
                                        options={statusOptions}
                                        value={filter.status}
                                        onChange={v => setFilter(prev => ({ ...prev, status: v }))}
                                    />
                                </th>
                                <th className="p-3 text-left font-medium text-slate-600">通过率</th>
                                <th className="p-3 text-left font-medium text-slate-600">用例数</th>
                                <th className="p-3 text-left font-medium text-slate-600">耗时</th>
                                <th className="p-3 text-left font-medium text-slate-600">操作</th>
                            </tr>
                        </thead>
                        <tbody>
                            {loading ? (
                                <tr>
                                    <td colSpan={11} className="p-8 text-center text-slate-500">加载中...</td>
                                </tr>
                            ) : runs.length === 0 ? (
                                <tr>
                                    <td colSpan={11} className="p-8 text-center text-slate-500">暂无测试记录</td>
                                </tr>
                            ) : (
                                runs.map((run: TestRun) => {
                                    const statusDisplay = getStatusDisplay(run.status);
                                    return (
                                        <tr key={run.id} className="border-t border-slate-100 hover:bg-slate-50">
                                            <td className="p-3 font-mono text-slate-700">{run.runId}</td>
                                            <td className="p-3">
                                                <span className={`px-2 py-1 rounded text-xs font-medium ${getPlatformColor(run.platform)}`}>
                                                    {getPlatformName(run.platform)}
                                                </span>
                                            </td>
                                            <td className="p-3 text-slate-700">
                                                <div>{run.taskName || '-'}</div>
                                                {run.requirement && (
                                                    <div className="mt-1 text-xs text-violet-700">
                                                        {run.requirement.key} · {run.requirement.title}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="p-3 text-slate-600 whitespace-nowrap">{new Date(run.startTime).toLocaleString('zh-CN')}</td>
                                            <td className="p-3">
                                                <span className={`px-2 py-1 rounded text-xs ${
                                                    run.environment === 'dev' ? 'bg-green-100 text-green-700' :
                                                        run.environment === 'stage' ? 'bg-purple-100 text-purple-700' :
                                                            run.environment === 'pro' ? 'bg-red-100 text-red-700' :
                                                                'bg-gray-100 text-gray-700'
                                                }`}>
                                                    {run.environment}
                                                </span>
                                            </td>
                                            <td className="p-3">
                                                <span className="px-2 py-1 bg-blue-50 text-blue-700 rounded text-xs">{run.testType}</span>
                                            </td>
                                            <td className="p-3">
                                                <span className={`px-2 py-1 rounded text-xs font-semibold ${statusDisplay.bg} ${statusDisplay.text}`}>
                                                    {statusDisplay.label}
                                                </span>
                                            </td>
                                            <td className="p-3">
                                                <span className={`font-bold ${run.passRate >= 90 ? 'text-green-600' : run.passRate >= 70 ? 'text-yellow-600' : 'text-red-600'}`}>
                                                    {run.passRate.toFixed(1)}%
                                                </span>
                                            </td>
                                            <td className="p-3 text-slate-600">
                                                {run.totalCases > 0 ? (
                                                    <div>
                                                        <span className="text-green-600">{run.passedCases}</span>
                                                        <span className="text-slate-400 mx-1">/</span>
                                                        <span className="text-red-600">{run.failedCases}</span>
                                                        <span className="text-slate-400 mx-1">/</span>
                                                        <span>{run.totalCases}</span>
                                                    </div>
                                                ) : '0'}
                                            </td>
                                            <td className="p-3 text-slate-600">
                                                {run.durationMs ? `${(run.durationMs / 1000).toFixed(2)}s` : '-'}
                                            </td>
                                            <td className="p-3">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <Link
                                                        href={`/test-runs/${encodeURIComponent(run.runId)}`}
                                                        className="text-blue-600 hover:underline text-xs"
                                                    >
                                                        详情
                                                    </Link>
                                                    {run.status === 'failure' && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleRetry(run)}
                                                            disabled={retryingRunId === run.runId}
                                                            className="text-xs text-amber-600 hover:underline disabled:opacity-50 disabled:cursor-not-allowed"
                                                        >
                                                            {retryingRunId === run.runId ? '重试中...' : '重试'}
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDelete(run)}
                                                        className="text-xs text-rose-600 hover:underline"
                                                    >
                                                        删除
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}
