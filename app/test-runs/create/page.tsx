'use client';

/**
 * 新建自动化测试任务页（表单提交后创建 TestRun 并触发执行）
 * 路径使用 /test-runs/create，避免与动态路由 [runId] 下字面量 "new" 冲突
 * 可选从 /api/test-cases 勾选 caseId；不勾选时按测试类型执行内置 Playwright 用例
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { formatNewTestRunId } from '@/lib/test-run-id';
import { PLATFORMS, ENVIRONMENTS, TEST_TYPES, withAll } from '@/lib/test-run-options';

const PAGE_SIZE = 20;

const platforms = withAll(PLATFORMS);
const environments = ENVIRONMENTS;
const testTypes = TEST_TYPES;

type TestCaseRow = {
    caseId: string;
    title: string;
    module: string;
};

export default function CreateTestRunPage() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const urlCaseIdsApplied = useRef(false);
    const [submitting, setSubmitting] = useState(false);
    const [casesLoading, setCasesLoading] = useState(true);
    const [casesError, setCasesError] = useState<string | null>(null);
    const [caseList, setCaseList] = useState<TestCaseRow[]>([]);
    const [selectedCaseIds, setSelectedCaseIds] = useState<Set<string>>(new Set());
    const [caseSearch, setCaseSearch] = useState('');
    const [casePage, setCasePage] = useState(1);
    const [formData, setFormData] = useState({
        platform: '',
        taskName: '',
        environment: 'dev',
        testType: 'ui',
    });

    useEffect(() => {
        let cancelled = false;
        (async () => {
            setCasesLoading(true);
            setCasesError(null);
            try {
                const res = await fetch('/api/test-cases');
                if (!res.ok) {
                    throw new Error('加载用例列表失败');
                }
                const data = (await res.json()) as TestCaseRow[];
                if (!cancelled) {
                    setCaseList(Array.isArray(data) ? data : []);
                }
            } catch (e) {
                if (!cancelled) {
                    setCasesError(e instanceof Error ? e.message : '加载失败');
                }
            } finally {
                if (!cancelled) {
                    setCasesLoading(false);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        if (urlCaseIdsApplied.current || caseList.length === 0) return;
        const raw = searchParams.get('caseIds');
        if (!raw) return;
        const ids = raw.split(',').filter(Boolean);
        const validIds = new Set(ids.filter((id) => caseList.some((c) => c.caseId === id)));
        if (validIds.size > 0) {
            setSelectedCaseIds(validIds);
            urlCaseIdsApplied.current = true;
        }
    }, [caseList, searchParams]);

    /* 搜索关键词变更时重置到第一页 */
    useEffect(() => {
        setCasePage(1);
    }, [caseSearch]);

    const filteredCases = useMemo(() => {
        if (!caseSearch.trim()) return caseList;
        const kw = caseSearch.trim().toLowerCase();
        return caseList.filter(
            (c) =>
                c.caseId.toLowerCase().includes(kw) ||
                c.title.toLowerCase().includes(kw) ||
                c.module.toLowerCase().includes(kw),
        );
    }, [caseList, caseSearch]);

    const totalPages = Math.max(1, Math.ceil(filteredCases.length / PAGE_SIZE));
    const pagedCases = filteredCases.slice((casePage - 1) * PAGE_SIZE, casePage * PAGE_SIZE);

    /** 提取所有不重复的模块名，用于搜索提示 */
    const moduleNames = useMemo(
        () => [...new Set(caseList.map((c) => c.module).filter(Boolean))],
        [caseList],
    );

    const toggleCase = (caseId: string) => {
        setSelectedCaseIds((prev) => {
            const next = new Set(prev);
            if (next.has(caseId)) {
                next.delete(caseId);
            } else {
                next.add(caseId);
            }
            return next;
        });
    };

    /** 全选当前筛选结果（而非全部） */
    const selectAllFiltered = () => {
        setSelectedCaseIds((prev) => {
            const next = new Set(prev);
            filteredCases.forEach((c) => next.add(c.caseId));
            return next;
        });
    };

    const clearCaseSelection = () => {
        setSelectedCaseIds(new Set());
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSubmitting(true);

        try {
            const runId = formatNewTestRunId();

            const res = await fetch('/api/test-runs', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    runId,
                    platform: formData.platform || null,
                    taskName: formData.taskName || null,
                    environment: formData.environment,
                    testType: formData.testType,
                    triggerType: 'manual',
                }),
            });

            if (!res.ok) {
                throw new Error('创建失败');
            }

            const startRes = await fetch(`/api/test-runs/${encodeURIComponent(runId)}/start`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    platform: formData.platform || null,
                    taskName: formData.taskName || null,
                    environment: formData.environment,
                    testType: formData.testType,
                    selectedCaseIds:
                        selectedCaseIds.size > 0 ? Array.from(selectedCaseIds) : undefined,
                }),
            });

            if (!startRes.ok) {
                throw new Error('启动测试失败');
            }

            router.push(`/test-runs/${encodeURIComponent(runId)}`);
        } catch (error) {
            console.error('Failed to create test run:', error);
            alert('创建测试失败，请重试');
            setSubmitting(false);
        }
    };

    return (
        <div className="p-4 sm:p-6 lg:p-8">
            <div className="mb-6">
                <Link href="/test-runs" className="text-blue-600 hover:underline text-sm">
                    ← 返回测试列表
                </Link>
            </div>

            <h1 className="text-2xl font-bold mb-6">新建测试</h1>

            <form onSubmit={handleSubmit}>
                <div className="bg-white rounded-lg shadow-sm border border-gray-100 p-6 mb-6">
                    <h2 className="text-lg font-semibold mb-4">测试配置</h2>

                    {/* 第一行：平台 / 环境 / 测试类型 三列并排 */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                平台
                            </label>
                            <select
                                value={formData.platform}
                                onChange={(e) => setFormData({ ...formData, platform: e.target.value })}
                                className="w-full border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                            >
                                {platforms.map((p) => (
                                    <option key={p.value} value={p.value}>
                                        {p.label}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                环境
                            </label>
                            <select
                                value={formData.environment}
                                onChange={(e) => setFormData({ ...formData, environment: e.target.value })}
                                className="w-full border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                            >
                                {environments.map((env) => (
                                    <option key={env.value} value={env.value}>
                                        {env.label}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                测试类型
                            </label>
                            <select
                                value={formData.testType}
                                onChange={(e) => setFormData({ ...formData, testType: e.target.value })}
                                className="w-full border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                            >
                                {testTypes.map((t) => (
                                    <option key={t.value} value={t.value}>
                                        {t.label}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {/* 第二行：任务名称 独占一行 */}
                    <div className="mb-4">
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                            任务名称
                        </label>
                        <input
                            type="text"
                            value={formData.taskName}
                            onChange={(e) => setFormData({ ...formData, taskName: e.target.value })}
                            placeholder="例如：批量改标题、批量改价"
                            className="w-full border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                    </div>

                    {/* 测试用例区域 */}
                    <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                            <label className="block text-sm font-medium text-gray-700">
                                测试用例（可选）
                            </label>
                            {caseList.length > 0 && (
                                <div className="flex items-center gap-3 text-xs">
                                    {selectedCaseIds.size > 0 && (
                                        <span className="text-blue-600">
                                            已选 {selectedCaseIds.size} 条
                                        </span>
                                    )}
                                    <button
                                        type="button"
                                        onClick={selectAllFiltered}
                                        className="text-blue-600 hover:underline"
                                    >
                                        全选
                                    </button>
                                    <button
                                        type="button"
                                        onClick={clearCaseSelection}
                                        className="text-gray-600 hover:underline"
                                    >
                                        清空
                                    </button>
                                </div>
                            )}
                        </div>
                        <p className="text-xs text-gray-500 mb-2">
                            不勾选时按「测试类型」执行内置自动化；勾选后仅跑所选 caseId（库内用例需在 steps
                            中配置 JSON：{' '}
                            <code className="bg-gray-100 px-1 rounded">
                                {`{"automation":{"path":"/your/path"}}`}
                            </code>
                            ，或与内置键如 HOME-001 一致）
                        </p>

                        {/* 搜索框 */}
                        {!casesLoading && caseList.length > 0 && (
                            <div className="relative mb-2">
                                <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                                </svg>
                                <input
                                    type="text"
                                    value={caseSearch}
                                    onChange={(e) => setCaseSearch(e.target.value)}
                                    placeholder={`搜索用例 ID、标题或模块（${moduleNames.slice(0, 3).join('、')}${moduleNames.length > 3 ? '…' : ''}）`}
                                    className="w-full border rounded-md pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                                />
                                {caseSearch && (
                                    <button
                                        type="button"
                                        onClick={() => setCaseSearch('')}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                                    >
                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                        </svg>
                                    </button>
                                )}
                            </div>
                        )}

                        {casesLoading && (
                            <p className="text-sm text-gray-500">加载用例列表中…</p>
                        )}
                        {casesError && (
                            <p className="text-sm text-red-600">{casesError}</p>
                        )}
                        {!casesLoading && !casesError && caseList.length === 0 && (
                            <p className="text-sm text-gray-500">
                                暂无库内用例，请先在「测试用例」页导入；留空将使用内置用例。
                            </p>
                        )}

                        {/* 用例列表 */}
                        {!casesLoading && caseList.length > 0 && (
                            <>
                                {filteredCases.length === 0 ? (
                                    <div className="border rounded-md p-6 text-center text-sm text-gray-400">
                                        没有匹配「{caseSearch}」的用例
                                    </div>
                                ) : (
                                    <div className="border rounded-md divide-y divide-gray-100 text-sm">
                                        {pagedCases.map((c) => (
                                            <label
                                                key={c.caseId}
                                                className="flex items-start gap-3 cursor-pointer hover:bg-blue-50/40 transition px-3 py-2.5"
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={selectedCaseIds.has(c.caseId)}
                                                    onChange={() => toggleCase(c.caseId)}
                                                    className="mt-0.5 shrink-0 h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                                />
                                                <span className="min-w-0">
                                                    <span className="font-mono text-xs text-gray-500">
                                                        {c.caseId}
                                                    </span>
                                                    <span className="mx-1.5 text-gray-300">·</span>
                                                    <span className="text-gray-800">{c.title}</span>
                                                    <span className="ml-2 inline-block px-1.5 py-0.5 bg-gray-100 text-gray-500 text-xs rounded">
                                                        {c.module}
                                                    </span>
                                                </span>
                                            </label>
                                        ))}
                                    </div>
                                )}

                                {/* 分页 */}
                                {filteredCases.length > PAGE_SIZE && (
                                    <div className="flex items-center justify-between mt-3 text-xs text-gray-500">
                                        <span>
                                            共 {filteredCases.length} 条，第 {casePage}/{totalPages} 页
                                        </span>
                                        <div className="flex items-center gap-1">
                                            <button
                                                type="button"
                                                disabled={casePage <= 1}
                                                onClick={() => setCasePage((p) => p - 1)}
                                                className="px-2.5 py-1 rounded border border-gray-200 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                                            >
                                                上一页
                                            </button>
                                            {Array.from({ length: totalPages }, (_, i) => i + 1)
                                                .filter((p) => p === 1 || p === totalPages || Math.abs(p - casePage) <= 2)
                                                .reduce<(number | 'dot')[]>((acc, p, idx, arr) => {
                                                    if (idx > 0 && p - (arr[idx - 1] as number) > 1) acc.push('dot');
                                                    acc.push(p);
                                                    return acc;
                                                }, [])
                                                .map((item, idx) =>
                                                    item === 'dot' ? (
                                                        <span key={`dot-${idx}`} className="px-1">…</span>
                                                    ) : (
                                                        <button
                                                            key={item}
                                                            type="button"
                                                            onClick={() => setCasePage(item)}
                                                            className={`px-2.5 py-1 rounded border ${
                                                                casePage === item
                                                                    ? 'bg-blue-500 text-white border-blue-500'
                                                                    : 'border-gray-200 hover:bg-gray-50'
                                                            }`}
                                                        >
                                                            {item}
                                                        </button>
                                                    ),
                                                )}
                                            <button
                                                type="button"
                                                disabled={casePage >= totalPages}
                                                onClick={() => setCasePage((p) => p + 1)}
                                                className="px-2.5 py-1 rounded border border-gray-200 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                                            >
                                                下一页
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                </div>

                <div className="flex gap-3">
                    <button
                        type="submit"
                        disabled={submitting}
                        className="px-6 py-2 bg-blue-500 text-white rounded-md text-sm font-medium hover:bg-blue-600 transition disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {submitting ? '创建中...' : '开始测试'}
                    </button>
                    <button
                        type="button"
                        onClick={() => router.back()}
                        className="px-6 py-2 bg-gray-100 text-gray-700 rounded-md text-sm font-medium hover:bg-gray-200 transition"
                    >
                        取消
                    </button>
                </div>
            </form>
        </div>
    );
}
