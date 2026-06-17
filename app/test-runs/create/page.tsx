'use client';

/**
 * 新建自动化测试任务页（表单提交后创建 TestRun 并触发执行）
 * 路径使用 /test-runs/create，避免与动态路由 [runId] 下字面量 "new" 冲突
 * 任务描述支持本地上传图片/文件；与任务名称共同参与内置用例关键词匹配；库内用例区默认收起
 * multi-role-test 类型：本机调用 OpenClaw 工作区 scripts/orchestrate.js 执行编排（非内置 Chromium 用例循环）
 */
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { formatNewTestRunId } from '@/lib/test-run-id';
import {
    PLATFORMS,
    ENVIRONMENTS,
    TEST_TYPES,
    withAll,
    MULTI_ROLE_TEST_TYPE_VALUE,
    HERMES_BROWSER_TEST_TYPE_VALUE,
} from '@/lib/test-run-options';
import { getLocalTokenForPlatform } from '@/lib/local-playwright-tokens';
import { LocalPlaywrightTokenPanel } from '@/components/local-playwright-token-panel';
import {
    serializeTaskDescription,
    type TaskDescriptionFile,
} from '@/lib/task-description';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 20;

const platforms = withAll(PLATFORMS);
const environments = ENVIRONMENTS;
const testTypes = TEST_TYPES;

type TestCaseRow = {
    caseId: string;
    title: string;
    module: string;
};

function CreateTestRunPageContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const urlCaseIdsApplied = useRef(false);
    const urlPrefillApplied = useRef(false);
    const [submitting, setSubmitting] = useState(false);
    const [casesLoading, setCasesLoading] = useState(true);
    const [casesError, setCasesError] = useState<string | null>(null);
    const [caseList, setCaseList] = useState<TestCaseRow[]>([]);
    const [selectedCaseIds, setSelectedCaseIds] = useState<Set<string>>(new Set());
    const [caseSearch, setCaseSearch] = useState('');
    const [casePage, setCasePage] = useState(1);
    /** 测试用例列表区域默认收起，减少首屏干扰 */
    const [caseSectionOpen, setCaseSectionOpen] = useState(false);
    const [taskAttachments, setTaskAttachments] = useState<TaskDescriptionFile[]>([]);
    const [uploadingAttach, setUploadingAttach] = useState(false);
    const [uploadError, setUploadError] = useState<string | null>(null);
    const taskFileInputRef = useRef<HTMLInputElement>(null);
    const [formData, setFormData] = useState({
        platform: '',
        taskName: '',
        taskDescription: '',
        environment: 'dev',
        testType: 'ui',
    });
    /** multi-role-test 类型可选填，亦可在任务描述中写链接 */
    const [multiRoleTargetUrl, setMultiRoleTargetUrl] = useState('');
    /** Hermes 浏览器测试配置 */
    const [hermesTargetUrl, setHermesTargetUrl] = useState('');
    const [hermesCookie, setHermesCookie] = useState('');
    const [hermesScope, setHermesScope] = useState('');
    const sourceContractCode = searchParams.get('contractCode') || '';
    const sourceContractTitle = searchParams.get('contractTitle') || '';
    const sourceRequirementId = searchParams.get('requirementId') || '';
    const sourceRequirementTitle = searchParams.get('requirementTitle') || '';

    useEffect(() => {
        if (urlPrefillApplied.current) return;
        urlPrefillApplied.current = true;

        const platform = searchParams.get('platform') || '';
        const environment = searchParams.get('environment') || '';
        const testType = searchParams.get('testType') || '';
        const taskName = searchParams.get('taskName') || '';
        const taskDescription = searchParams.get('taskDescription') || '';

        const validPlatform = platform && platforms.some((item) => item.value === platform)
            ? platform
            : '';
        const validEnvironment = environment && environments.some((item) => item.value === environment)
            ? environment
            : '';
        const validTestType = testType && testTypes.some((item) => item.value === testType)
            ? testType
            : '';

        if (!validPlatform && !validEnvironment && !validTestType && !taskName && !taskDescription) {
            return;
        }

        setFormData((prev) => ({
            ...prev,
            ...(validPlatform ? { platform: validPlatform } : {}),
            ...(validEnvironment ? { environment: validEnvironment } : {}),
            ...(validTestType ? { testType: validTestType } : {}),
            ...(taskName ? { taskName } : {}),
            ...(taskDescription ? { taskDescription } : {}),
        }));
    }, [searchParams]);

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
            setCaseSectionOpen(true);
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
        () => Array.from(new Set(caseList.map((c) => c.module).filter(Boolean))),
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

    const removeAttachment = (url: string) => {
        setTaskAttachments((prev) => prev.filter((a) => a.url !== url));
    };

    const handleTaskFiles = async (files: FileList | null) => {
        if (!files?.length) {
            return;
        }
        setUploadError(null);
        setUploadingAttach(true);
        try {
            for (let i = 0; i < files.length; i++) {
                const file = files[i];
                const fd = new FormData();
                fd.set('file', file);
                const res = await fetch('/api/upload/task-description', {
                    method: 'POST',
                    body: fd,
                });
                const data = (await res.json()) as { error?: string; url?: string; name?: string; kind?: string };
                if (!res.ok) {
                    throw new Error(data.error || '上传失败');
                }
                if (data.url) {
                    const attachment: TaskDescriptionFile = {
                        name: data.name || file.name,
                        url: data.url,
                        kind: data.kind === 'image' || data.kind === 'file' ? data.kind : undefined,
                    };
                    setTaskAttachments((prev) => [
                        ...prev,
                        attachment,
                    ]);
                }
            }
        } catch (err) {
            setUploadError(err instanceof Error ? err.message : '上传失败');
        } finally {
            setUploadingAttach(false);
            if (taskFileInputRef.current) {
                taskFileInputRef.current.value = '';
            }
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSubmitting(true);

        try {
            const runId = formatNewTestRunId();
            const packedDescription = serializeTaskDescription(
                formData.taskDescription,
                taskAttachments,
            );
            const normalizedPackedDescription = packedDescription ?? '';
            const normalizedHermesScope = hermesScope.trim();
            const hermesTaskDescription = normalizedHermesScope
                ? [normalizedPackedDescription, `测试范围：${normalizedHermesScope}`]
                    .filter(Boolean)
                    .join('\n\n')
                : packedDescription;

            const res = await fetch('/api/test-runs', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    runId,
                    requirementId: sourceRequirementId || null,
                    platform: formData.platform || null,
                    taskName: formData.taskName || null,
                    taskDescription: packedDescription,
                    environment: formData.environment,
                    testType: formData.testType,
                    triggerType: 'manual',
                }),
            });

            if (!res.ok) {
                throw new Error('创建失败');
            }

            const platformKey = formData.platform?.trim() || 'douyin';
            const authToken = getLocalTokenForPlatform(platformKey);
            const isMultiRole = formData.testType === MULTI_ROLE_TEST_TYPE_VALUE;
            const isHermesBrowser = formData.testType === HERMES_BROWSER_TEST_TYPE_VALUE;
            const multiUrl = multiRoleTargetUrl.trim();
            const startRes = await fetch(`/api/test-runs/${encodeURIComponent(runId)}/start`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    platform: formData.platform || null,
                    taskName: formData.taskName || null,
                    taskDescription: packedDescription,
                    requirementId: sourceRequirementId || null,
                    environment: formData.environment,
                    testType: formData.testType,
                    selectedCaseIds:
                        selectedCaseIds.size > 0 ? Array.from(selectedCaseIds) : undefined,
                    ...(authToken ? { authToken } : {}),
                    ...(isMultiRole && multiUrl ? { multiRoleTargetUrl: multiUrl } : {}),
                    ...(isHermesBrowser ? {
                        // 即使 URL 为空也发送，避免导致 taskDescription 丢失
                        multiRoleTargetUrl: hermesTargetUrl.trim() || undefined,
                        authToken: hermesCookie || authToken,
                        taskDescription: hermesTaskDescription,
                        hermesScope: normalizedHermesScope || undefined,
                        hermesTestMode: normalizedHermesScope ? 'focused' : 'smoke',
                    } : {}),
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

            {(sourceContractCode || sourceContractTitle) && (
                <div className="mb-4 rounded-lg border border-indigo-100 bg-indigo-50/70 px-4 py-3 text-sm text-indigo-900">
                    <span className="font-semibold">来自质量契约</span>
                    <span className="ml-2 font-mono text-xs">{sourceContractCode}</span>
                    {sourceContractTitle && <span className="ml-2">{sourceContractTitle}</span>}
                    {selectedCaseIds.size > 0 && (
                        <span className="ml-2 text-indigo-700">已预选 {selectedCaseIds.size} 条关联用例</span>
                    )}
                </div>
            )}

            {(sourceRequirementId || sourceRequirementTitle) && (
                <div className="mb-4 rounded-lg border border-violet-100 bg-violet-50/70 px-4 py-3 text-sm text-violet-900">
                    <span className="font-semibold">来自需求</span>
                    {sourceRequirementTitle && <span className="ml-2">{sourceRequirementTitle}</span>}
                    {sourceRequirementId && <span className="ml-2 font-mono text-xs">{sourceRequirementId.slice(0, 10)}</span>}
                </div>
            )}

            {formData.testType !== MULTI_ROLE_TEST_TYPE_VALUE && formData.testType !== HERMES_BROWSER_TEST_TYPE_VALUE ? (
                <LocalPlaywrightTokenPanel />
            ) : formData.testType === HERMES_BROWSER_TEST_TYPE_VALUE ? (
                <div className="mb-4 rounded-lg border border-emerald-100 bg-emerald-50/50 px-3 py-2 text-xs text-emerald-900 leading-relaxed">
                    当前为 <strong>Hermes 浏览器测试</strong>：由 Hermes Agent 驱动浏览器进行探索式测试，无需配置 Playwright Token。认证 Cookie 可在上方表单中直接填写。
                </div>
            ) : (
                <div className="mb-4 rounded-lg border border-violet-100 bg-violet-50/50 px-3 py-2 text-xs text-violet-900 leading-relaxed">
                    当前为 <strong>multi-role-test</strong>：由本机{' '}
                    <code className="bg-white/70 px-1 rounded">~/.openclaw/workspace/multi-role-test</code>（或{' '}
                    <code className="bg-white/70 px-1 rounded">MULTI_ROLE_TEST_DIR</code>
                    ）下的 <code className="bg-white/70 px-1 rounded">orchestrate.js</code> 执行，无需配置上方 Playwright Token。
                </div>
            )}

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

                    {formData.testType === MULTI_ROLE_TEST_TYPE_VALUE ? (
                        <div className="mb-4 rounded-lg border border-violet-200 bg-violet-50/70 px-3 py-3 space-y-2">
                            <p className="text-sm text-gray-800">
                                <span className="font-semibold text-gray-900">multi-role-test</span>
                                <span className="block text-xs text-gray-600 mt-1 leading-relaxed">
                                    任务名称与任务描述会写入临时需求文件并传给编排脚本；与 <strong>ui</strong> / <strong>all</strong> 使用的内置 Chromium 冒烟循环不同。
                                </span>
                            </p>
                            <div>
                                <label className="block text-xs font-medium text-gray-600 mb-1">
                                    测试目标 URL（可选；亦可写在任务描述正文中）
                                </label>
                                <input
                                    type="url"
                                    value={multiRoleTargetUrl}
                                    onChange={(e) => setMultiRoleTargetUrl(e.target.value)}
                                    placeholder="https://…"
                                    className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500"
                                />
                            </div>
                        </div>
                    ) : null}

                    {formData.testType === HERMES_BROWSER_TEST_TYPE_VALUE ? (
                        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-3 space-y-3">
                            <p className="text-sm text-gray-800">
                                <span className="font-semibold text-gray-900">Hermes 浏览器（AI 探索式测试）</span>
                                <span className="block text-xs text-gray-600 mt-1 leading-relaxed">
                                    由 Hermes Agent 驱动浏览器进行探索式测试，自动导航、点击、检测错误并生成报告。适合发现意外 bug 和 UX 问题。
                                </span>
                            </p>
                            <div>
                                <label className="block text-xs font-medium text-gray-600 mb-1">
                                    测试目标 URL <span className="text-red-500">*</span>
                                </label>
                                <input
                                    type="url"
                                    value={hermesTargetUrl}
                                    onChange={(e) => setHermesTargetUrl(e.target.value)}
                                    placeholder="例如：http://10.1.66.192:5173/batch-update-category"
                                    className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-gray-600 mb-1">
                                    认证 Cookie（可选）
                                </label>
                                <input
                                    type="text"
                                    value={hermesCookie}
                                    onChange={(e) => setHermesCookie(e.target.value)}
                                    placeholder="eyJ0eXAiOiJKV1Qi..."
                                    className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-gray-600 mb-1">
                                    测试范围（可选）
                                </label>
                                <input
                                    type="text"
                                    value={hermesScope}
                                    onChange={(e) => setHermesScope(e.target.value)}
                                    placeholder="例如：全站 / 修改类目 / 通用卖点 / 落地配服务"
                                    className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                />
                            </div>
                        </div>
                    ) : null}

                    {formData.testType === 'all' && (
                        <div className="text-xs text-indigo-900 bg-indigo-50/90 border border-indigo-100 rounded-md px-3 py-2 mb-4 leading-relaxed space-y-2">
                            <p>
                                已选 <strong>all（内置全量）</strong>：未勾选库内用例时，本服务会跑满内置 Playwright 冒烟用例（HOME → 商品 → 批量 → 订单 → 素材），
                                <strong>不会</strong>按任务名称/描述关键词裁剪。
                            </p>
                            <p className="text-indigo-800/90 border-t border-indigo-100/80 pt-2">
                                <strong>与测试类型「multi-role-test」的区别：</strong>下拉框中的 multi-role-test 会调用 OpenClaw 工作区编排（
                                <code className="bg-white/80 px-1 rounded">orchestrate.js</code>
                                ）；本项「all」仅跑 QA 工作室内置 Playwright 页面用例全量。
                            </p>
                        </div>
                    )}

                    {/* 第二行：任务名称 */}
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

                    {/* 任务描述：与任务名称共同参与内置用例关键词匹配；支持本地上传图片/文件 */}
                    <div className="mb-4">
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                            任务描述（可选）
                        </label>
                        <textarea
                            value={formData.taskDescription}
                            onChange={(e) =>
                                setFormData({ ...formData, taskDescription: e.target.value })
                            }
                            rows={3}
                            placeholder="补充测试范围、验收点等；与任务名称一起用于自动匹配内置用例（如：批量改价、订单列表、素材主图…）"
                            className="w-full border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y min-h-[72px]"
                        />
                        <input
                            ref={taskFileInputRef}
                            type="file"
                            multiple
                            accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.zip,.txt,.md"
                            className="hidden"
                            onChange={(e) => handleTaskFiles(e.target.files)}
                        />
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                disabled={uploadingAttach}
                                onClick={() => taskFileInputRef.current?.click()}
                                className="text-sm px-3 py-1.5 rounded-md border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                            >
                                {uploadingAttach ? '上传中…' : '上传图片 / 文件'}
                            </button>
                            <span className="text-xs text-gray-500">单文件 ≤15MB，可多选</span>
                        </div>
                        {uploadError && (
                            <p className="text-xs text-red-600 mt-1">{uploadError}</p>
                        )}
                        {taskAttachments.length > 0 && (
                            <ul className="mt-3 flex flex-wrap gap-3">
                                {taskAttachments.map((a) => (
                                    <li
                                        key={a.url}
                                        className="relative border border-gray-200 rounded-lg p-2 bg-gray-50/80 max-w-[200px]"
                                    >
                                        {a.kind === 'image' ? (
                                            <img
                                                src={a.url}
                                                alt={a.name}
                                                className="max-h-24 w-auto rounded object-contain mx-auto"
                                            />
                                        ) : (
                                            <div className="text-xs text-gray-700 truncate" title={a.name}>
                                                📎 {a.name}
                                            </div>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => removeAttachment(a.url)}
                                            className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-500 text-white text-xs leading-5 hover:bg-rose-600"
                                            aria-label="移除"
                                        >
                                            ×
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                        <p className="text-xs text-gray-500 mt-1.5 leading-relaxed">
                            未勾选下方库内用例时，将根据<strong className="font-medium text-gray-600">任务名称 + 任务描述正文 + 附件文件名</strong>
                            中的关键词筛选内置页面用例；关键词过少时仍会按测试类型跑全套内置用例。附件保存在本机{' '}
                            <code className="bg-gray-100 px-1 rounded">public/uploads</code>。
                        </p>
                    </div>

                    {/* 测试用例区域（默认收起） */}
                    <div className="border border-gray-200 rounded-lg overflow-hidden">
                        <button
                            type="button"
                            onClick={() => setCaseSectionOpen((o) => !o)}
                            className="w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 bg-gray-50 hover:bg-gray-100/80 text-left transition"
                        >
                            <span className="text-sm font-medium text-gray-800">测试用例（可选）</span>
                            <div className="flex items-center gap-2 text-xs text-gray-600">
                                <span>
                                    {selectedCaseIds.size > 0
                                        ? `已选 ${selectedCaseIds.size} 条`
                                        : '未勾选库内用例'}
                                </span>
                                <span className="text-gray-400">{caseSectionOpen ? '▼' : '▶'}</span>
                            </div>
                        </button>
                        {!caseSectionOpen && (
                            <p className="px-3 py-2 text-xs text-gray-500 bg-white border-t border-gray-100">
                                展开后可搜索并勾选库内用例；不勾选则仅按上方任务名称与任务描述做内置自动化匹配。
                            </p>
                        )}
                        {caseSectionOpen && (
                            <div className="p-3 border-t border-gray-100 bg-white">
                                <div className="flex items-center justify-end gap-3 text-xs mb-2">
                                    {caseList.length > 0 && (
                                        <>
                                            <button
                                                type="button"
                                                onClick={selectAllFiltered}
                                                className="text-blue-600 hover:underline"
                                            >
                                                全选当前筛选
                                            </button>
                                            <button
                                                type="button"
                                                onClick={clearCaseSelection}
                                                className="text-gray-600 hover:underline"
                                            >
                                                清空
                                            </button>
                                        </>
                                    )}
                                </div>
                                <p className="text-xs text-gray-500 mb-2">
                                    勾选后仅跑所选 caseId（库内用例需在 steps 中配置 JSON：{' '}
                                    <code className="bg-gray-100 px-1 rounded">
                                        {`{"automation":{"path":"/your/path","textIncludes":["保存成功"]}}`}
                                    </code>
                                    ，API 可配置 responseIncludes；或与内置键如 HOME-001 一致）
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

export default function CreateTestRunPage() {
    return (
        <Suspense
            fallback={
                <div className="flex min-h-[300px] items-center justify-center text-sm text-slate-500">
                    加载创建页中...
                </div>
            }
        >
            <CreateTestRunPageContent />
        </Suspense>
    );
}
