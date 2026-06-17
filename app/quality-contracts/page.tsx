'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

const LEVEL_OPTIONS = ['P0', 'P1', 'P2'] as const;
const STATUS_OPTIONS = ['draft', 'reviewing', 'active', 'archived'] as const;
const STATUS_LABELS: Record<(typeof STATUS_OPTIONS)[number], string> = {
    draft: '草稿',
    reviewing: '审核中',
    active: '已激活',
    archived: '已归档',
};
const METHOD_OPTIONS = [
    { value: 'code_review', label: '代码走查', icon: '📖' },
    { value: 'api_test', label: '接口测试', icon: '🔌' },
    { value: 'ui_test', label: 'UI测试', icon: '🖥' },
] as const;

type QualityContract = {
    id: string;
    code: string;
    requirementId: string | null;
    title: string;
    module: string;
    level: string;
    rule: string;
    verificationMethods: string[];
    verificationReason: string | null;
    boundaryHints: string | null;
    source: string | null;
    relatedDefects: string | null;
    automationUiPath: string | null;
    automationApiPath: string | null;
    automationApiMethod: string | null;
    automationUiTextIncludes: string | null;
    automationUiTextExcludes: string | null;
    automationApiExpectStatus: string | null;
    automationApiResponseIncludes: string | null;
    automationCodeRoots: string | null;
    status: string;
    isActive: boolean;
    createdAt: string;
    updatedAt: string;
    requirement?: {
        id: string;
        key: string;
        title: string;
        source: string | null;
    } | null;
    executions?: Array<{
        conclusion: string;
        verificationMethod: string;
        confidence: number | null;
        createdAt: string;
        runId: string;
    }>;
    testCases?: Array<{
        id: string;
        caseId: string;
        title: string;
        priority: string;
    }>;
    _count?: {
        testCases: number;
        executions?: number;
    };
    automationConfig?: {
        envKeys: {
            uiPath: string;
            apiPath: string;
            apiMethod: string;
            defaultUiPath: string;
            defaultApiPath: string;
            defaultApiMethod: string;
            codeRoots: string;
            uiTextIncludes: string;
            uiTextExcludes: string;
            apiResponseIncludes: string;
            apiExpectStatus: string;
        };
        ui: {
            path: string;
            sourceKey: string | null;
            textIncludes: string[];
            textIncludesSourceKey: string | null;
            textExcludes: string[];
            textExcludesSourceKey: string | null;
        };
        api: {
            path: string;
            method: string;
            pathSourceKey: string | null;
            methodSourceKey: string | null;
            expectStatusBelow: number;
            expectStatus: number[];
            expectStatusSourceKey: string | null;
            responseIncludes: string[];
            responseIncludesSourceKey: string | null;
        };
        codeReview: {
            searchRoots: string[];
            sourceKey: string | null;
        };
    };
};

type LinkTestCaseResult = {
    contract: {
        id: string;
        code: string;
        title: string;
    };
    matched: Array<{
        caseId: string;
        title: string;
        score: number;
        reasons: string[];
    }>;
    generated: Array<{
        caseId: string;
        title: string;
        method: string;
    }>;
    normalized: Array<{
        caseId: string;
        title: string;
        method: string;
        reasons: string[];
    }>;
};

type LinkTestCasesFeedback = {
    scope: string;
    updatedCount: number;
    createdCount: number;
    normalizedCount: number;
    finishedAt: string;
    results: LinkTestCaseResult[];
};

type RequirementAttachment = {
    id: string;
    file: File;
    kind: 'image' | 'file';
    previewUrl?: string;
};

const emptyForm = {
    code: '',
    title: '',
    module: '',
    level: 'P1',
    rule: '',
    verificationMethods: ['code_review'] as string[],
    verificationReason: '',
    boundaryHints: '',
    requirementId: '',
    source: '',
    relatedDefects: '',
    automationUiPath: '',
    automationApiPath: '',
    automationApiMethod: '',
    automationUiTextIncludes: '',
    automationUiTextExcludes: '',
    automationApiExpectStatus: '',
    automationApiResponseIncludes: '',
    automationCodeRoots: '',
    status: 'draft',
    isActive: true,
};

function formatMethodLabel(method: string) {
    return METHOD_OPTIONS.find((item) => item.value === method)?.label || method;
}

function formatStatusLabel(status: string) {
    return STATUS_LABELS[status as keyof typeof STATUS_LABELS] || status;
}

function configSourceLabel(key: string | null) {
    return key ? `来自 ${key}` : '未配置，使用回退值';
}

function assertionListLabel(items: string[] | number[]) {
    return items.length > 0 ? items.join('、') : '未配置';
}

function nullableFormValue(value: string) {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
}

function formatFileSize(size: number) {
    if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)}MB`;
    if (size >= 1024) return `${(size / 1024).toFixed(1)}KB`;
    return `${size}B`;
}

function hasAutomationOverride(item: QualityContract) {
    return Boolean(
        item.automationUiPath ||
        item.automationApiPath ||
        item.automationApiMethod ||
        item.automationUiTextIncludes ||
        item.automationUiTextExcludes ||
        item.automationApiExpectStatus ||
        item.automationApiResponseIncludes ||
        item.automationCodeRoots
    );
}

function latestExecutionLabel(item: QualityContract) {
    const latest = item.executions?.[0];
    if (!latest) return '暂无验证';
    const confidence = latest.confidence !== null ? ` · ${latest.confidence}%` : '';
    return `${latest.conclusion} · ${formatMethodLabel(latest.verificationMethod)}${confidence}`;
}

function inferPlatformFromContract(item: QualityContract): string {
    const text = [
        item.code,
        item.title,
        item.module,
        item.rule,
        item.boundaryHints || '',
        item.source || '',
    ].join('\n');
    if (/京东微应用|京东微/.test(text)) return 'jd-micro';
    if (/京麦|京东|jd/i.test(text)) return 'jd';
    if (/小红书|xhs/i.test(text)) return 'xhs';
    if (/微信小店|wechat/i.test(text)) return 'wechat';
    if (/拼多多|pinduoduo|pdd/i.test(text)) return 'pinduoduo';
    if (/快手|kuaishou/i.test(text)) return 'kuaishou';
    if (/抖店|抖音|douyin/i.test(text)) return 'douyin';
    return '';
}

function AutomationConfigPreview({
    config,
}: {
    config: NonNullable<QualityContract['automationConfig']>;
}) {
    return (
        <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/50 p-3">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-sm font-medium text-indigo-900">自动化目标</span>
                <span className="text-xs text-indigo-700">补齐用例会同步这些配置</span>
            </div>
            <div className="mt-3 grid gap-2 text-xs text-slate-700 lg:grid-cols-3">
                <div className="rounded-lg bg-white/80 p-2">
                    <div className="font-medium text-slate-600">UI</div>
                    <div className="mt-1 break-all font-mono text-slate-900">{config.ui.path}</div>
                    <div className="mt-1 text-slate-500">{configSourceLabel(config.ui.sourceKey)}</div>
                    <div className="mt-1 break-all font-mono text-[11px] text-slate-400">{config.envKeys.uiPath}</div>
                    <div className="mt-2 border-t border-slate-100 pt-2 text-slate-500">
                        包含：{assertionListLabel(config.ui.textIncludes)}
                    </div>
                    <div className="mt-1 text-slate-500">
                        排除：{assertionListLabel(config.ui.textExcludes)}
                    </div>
                </div>
                <div className="rounded-lg bg-white/80 p-2">
                    <div className="font-medium text-slate-600">API</div>
                    <div className="mt-1 break-all font-mono text-slate-900">
                        {config.api.method} {config.api.path}
                    </div>
                    <div className="mt-1 text-slate-500">
                        {configSourceLabel(config.api.pathSourceKey)}
                    </div>
                    <div className="mt-1 break-all font-mono text-[11px] text-slate-400">
                        {config.envKeys.apiPath} / {config.envKeys.apiMethod}
                    </div>
                    <div className="mt-2 border-t border-slate-100 pt-2 text-slate-500">
                        状态：{config.api.expectStatus.length > 0 ? assertionListLabel(config.api.expectStatus) : `< ${config.api.expectStatusBelow}`}
                    </div>
                    <div className="mt-1 text-slate-500">
                        响应包含：{assertionListLabel(config.api.responseIncludes)}
                    </div>
                </div>
                <div className="rounded-lg bg-white/80 p-2">
                    <div className="font-medium text-slate-600">代码走查</div>
                    <div className="mt-1 break-all font-mono text-slate-900">
                        {config.codeReview.searchRoots.join(', ')}
                    </div>
                    <div className="mt-1 text-slate-500">{configSourceLabel(config.codeReview.sourceKey)}</div>
                    <div className="mt-1 break-all font-mono text-[11px] text-slate-400">
                        {config.envKeys.codeRoots}
                    </div>
                </div>
            </div>
        </div>
    );
}

function LinkTestCasesResultPanel({
    feedback,
    onClose,
}: {
    feedback: LinkTestCasesFeedback;
    onClose: () => void;
}) {
    const visibleResults = feedback.results
        .filter(
            (item) =>
                item.matched.length > 0 ||
                item.generated.length > 0 ||
                item.normalized.length > 0
        )
        .slice(0, 8);
    const hiddenCount = Math.max(0, feedback.results.length - visibleResults.length);

    return (
        <div className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div>
                    <div className="text-sm font-semibold text-emerald-900">
                        {feedback.scope}用例补齐完成
                    </div>
                    <div className="mt-1 text-xs text-emerald-700">
                        {feedback.finishedAt} · 页面数据已刷新
                    </div>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    className="self-start rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                >
                    收起结果
                </button>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg bg-white/80 p-3">
                    <div className="text-xs text-slate-500">新关联已有用例</div>
                    <div className="mt-1 text-xl font-semibold text-slate-900">{feedback.updatedCount}</div>
                </div>
                <div className="rounded-lg bg-white/80 p-3">
                    <div className="text-xs text-slate-500">生成基础用例</div>
                    <div className="mt-1 text-xl font-semibold text-slate-900">{feedback.createdCount}</div>
                </div>
                <div className="rounded-lg bg-white/80 p-3">
                    <div className="text-xs text-slate-500">同步结构化配置</div>
                    <div className="mt-1 text-xl font-semibold text-slate-900">{feedback.normalizedCount}</div>
                </div>
            </div>
            {visibleResults.length > 0 ? (
                <div className="mt-4 space-y-3">
                    {visibleResults.map((item) => (
                        <div key={item.contract.id} className="rounded-lg border border-emerald-100 bg-white/80 p-3">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-emerald-700">
                                    {item.contract.code}
                                </span>
                                <span className="text-sm font-medium text-slate-800">{item.contract.title}</span>
                            </div>
                            {item.generated.length > 0 && (
                                <div className="mt-2 text-xs text-slate-600">
                                    <span className="font-medium text-slate-700">生成：</span>
                                    {item.generated.map((caseItem) => (
                                        <span key={caseItem.caseId} className="mr-2 inline-block">
                                            <span className="font-mono">{caseItem.caseId}</span>
                                            <span className="text-slate-400"> · </span>
                                            {formatMethodLabel(caseItem.method)}
                                        </span>
                                    ))}
                                </div>
                            )}
                            {item.normalized.length > 0 && (
                                <div className="mt-2 text-xs text-slate-600">
                                    <span className="font-medium text-slate-700">同步：</span>
                                    {item.normalized.map((caseItem) => (
                                        <span key={caseItem.caseId} className="mr-2 inline-block">
                                            <span className="font-mono">{caseItem.caseId}</span>
                                            {caseItem.reasons.length > 0 && (
                                                <span className="text-slate-400">
                                                    {' '}
                                                    ({caseItem.reasons.join('、')})
                                                </span>
                                            )}
                                        </span>
                                    ))}
                                </div>
                            )}
                            {item.matched.length > 0 && (
                                <div className="mt-2 text-xs text-slate-600">
                                    <span className="font-medium text-slate-700">匹配：</span>
                                    {item.matched.slice(0, 5).map((caseItem) => (
                                        <span key={caseItem.caseId} className="mr-2 inline-block">
                                            <span className="font-mono">{caseItem.caseId}</span>
                                            <span className="text-slate-400"> {caseItem.score}</span>
                                        </span>
                                    ))}
                                    {item.matched.length > 5 && (
                                        <span className="text-slate-400">+{item.matched.length - 5}</span>
                                    )}
                                </div>
                            )}
                        </div>
                    ))}
                    {hiddenCount > 0 && (
                        <div className="text-xs text-emerald-700">
                            还有 {hiddenCount} 条契约有结果未展示，可通过单条“补齐用例”查看。
                        </div>
                    )}
                </div>
            ) : (
                <div className="mt-4 rounded-lg border border-emerald-100 bg-white/80 p-3 text-sm text-slate-600">
                    没有需要新增或同步的用例，当前关联关系已经是最新状态。
                </div>
            )}
        </div>
    );
}

export default function QualityContractsPage() {
    const [list, setList] = useState<QualityContract[]>([]);
    const [loading, setLoading] = useState(true);
    const [statusFilter, setStatusFilter] = useState('');
    const [keyword, setKeyword] = useState('');
    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState<QualityContract | null>(null);
    const [form, setForm] = useState(emptyForm);
    const [generatorOpen, setGeneratorOpen] = useState(false);
    const [generating, setGenerating] = useState(false);
    const [generatorError, setGeneratorError] = useState<string | null>(null);
    const [requirementInput, setRequirementInput] = useState('');
    const [requirementTitle, setRequirementTitle] = useState('');
    const [requirementSource, setRequirementSource] = useState('');
    const [generatedRequirementId, setGeneratedRequirementId] = useState<string | null>(null);
    const [drafts, setDrafts] = useState<GeneratedDraft[]>([]);
    const [linkingId, setLinkingId] = useState<string | null>(null);
    const [deletingId, setDeletingId] = useState<string | null>(null);
    const [linkFeedback, setLinkFeedback] = useState<LinkTestCasesFeedback | null>(null);
    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [requirementAttachments, setRequirementAttachments] = useState<RequirementAttachment[]>([]);
    const [attachmentError, setAttachmentError] = useState<string | null>(null);
    const requirementFileInputRef = useRef<HTMLInputElement>(null);
    const requirementAttachmentsRef = useRef<RequirementAttachment[]>([]);

    useEffect(() => {
        requirementAttachmentsRef.current = requirementAttachments;
    }, [requirementAttachments]);

    useEffect(
        () => () => {
            requirementAttachmentsRef.current.forEach((item) => {
                if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
            });
        },
        []
    );

    const loadList = () => {
        const url = statusFilter
            ? `/api/quality-contracts?status=${encodeURIComponent(statusFilter)}`
            : '/api/quality-contracts';

        return fetch(url)
            .then((res) => res.json())
            .then((data) => setList(Array.isArray(data) ? data : []))
            .catch(() => setList([]));
    };

    useEffect(() => {
        loadList().finally(() => setLoading(false));
    }, [statusFilter]);

    const filtered = useMemo(() => {
        const q = keyword.trim().toLowerCase();
        if (!q) return list;
        return list.filter((item) =>
            [
                item.code,
                item.title,
                item.module,
                item.rule,
                item.source || '',
                item.relatedDefects || '',
                item.requirement?.key || '',
                item.requirement?.title || '',
            ]
                .join('\n')
                .toLowerCase()
                .includes(q)
        );
    }, [keyword, list]);

    const resetForm = () => {
        setForm(emptyForm);
        setEditing(null);
        setFormOpen(false);
    };

    const handleMethodToggle = (method: string) => {
        const exists = form.verificationMethods.includes(method);
        const next = exists
            ? form.verificationMethods.filter((item) => item !== method)
            : [...form.verificationMethods, method];
        setForm({
            ...form,
            verificationMethods: next.length > 0 ? next : ['code_review'],
        });
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form.title.trim() || !form.module.trim() || !form.rule.trim()) {
            alert('请填写契约标题、所属模块和规则');
            return;
        }

        const payload = {
            ...form,
            title: form.title.trim(),
            module: form.module.trim(),
            rule: form.rule.trim(),
            verificationReason: form.verificationReason || null,
            boundaryHints: form.boundaryHints || null,
            requirementId: form.requirementId || null,
            source: form.source || null,
            relatedDefects: form.relatedDefects || null,
            automationUiPath: nullableFormValue(form.automationUiPath),
            automationApiPath: nullableFormValue(form.automationApiPath),
            automationApiMethod: nullableFormValue(form.automationApiMethod),
            automationUiTextIncludes: nullableFormValue(form.automationUiTextIncludes),
            automationUiTextExcludes: nullableFormValue(form.automationUiTextExcludes),
            automationApiExpectStatus: nullableFormValue(form.automationApiExpectStatus),
            automationApiResponseIncludes: nullableFormValue(form.automationApiResponseIncludes),
            automationCodeRoots: nullableFormValue(form.automationCodeRoots),
        };

        try {
            if (editing) {
                await fetch(`/api/quality-contracts/${editing.id}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                });
            } else {
                await fetch('/api/quality-contracts', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                });
            }
            resetForm();
            loadList();
        } catch (err) {
            alert(String(err));
        }
    };

    const handleEdit = (item: QualityContract) => {
        setEditing(item);
        setForm({
            code: item.code,
            title: item.title,
            module: item.module,
            level: item.level,
            rule: item.rule,
            verificationMethods: item.verificationMethods.length ? item.verificationMethods : ['code_review'],
            verificationReason: item.verificationReason || '',
            boundaryHints: item.boundaryHints || '',
            requirementId: item.requirementId || '',
            source: item.source || '',
            relatedDefects: item.relatedDefects || '',
            automationUiPath: item.automationUiPath || '',
            automationApiPath: item.automationApiPath || '',
            automationApiMethod: item.automationApiMethod || '',
            automationUiTextIncludes: item.automationUiTextIncludes || '',
            automationUiTextExcludes: item.automationUiTextExcludes || '',
            automationApiExpectStatus: item.automationApiExpectStatus || '',
            automationApiResponseIncludes: item.automationApiResponseIncludes || '',
            automationCodeRoots: item.automationCodeRoots || '',
            status: item.status,
            isActive: item.isActive,
        });
        setFormOpen(true);
    };

    const handleDelete = async (item: QualityContract) => {
        const testCaseCount = item._count?.testCases ?? item.testCases?.length ?? 0;
        const executionCount = item._count?.executions ?? item.executions?.length ?? 0;
        const impact = [
            testCaseCount > 0 ? `解除 ${testCaseCount} 个测试用例的契约关联` : '',
            executionCount > 0 ? `删除 ${executionCount} 条契约验证记录` : '',
        ].filter(Boolean);
        const impactText = impact.length > 0 ? `\n\n同时会${impact.join('，')}。` : '';
        if (!confirm(`确定删除质量契约「${item.code} ${item.title}」？${impactText}`)) return;

        setDeletingId(item.id);
        try {
            const res = await fetch(`/api/quality-contracts/${item.id}`, { method: 'DELETE' });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.error || '删除质量契约失败');
            }
            if (editing?.id === item.id) {
                resetForm();
            }
            setExpandedId((current) => (current === item.id ? null : current));
            await loadList();
        } catch (err) {
            alert(err instanceof Error ? err.message : String(err));
        } finally {
            setDeletingId(null);
        }
    };

    const handleRunLinkedCases = (item: QualityContract) => {
        const caseIds = (item.testCases || []).map((testCase) => testCase.caseId).filter(Boolean);
        if (caseIds.length === 0) {
            alert('这条质量契约还没有关联测试用例，请先在「AI 用例」页面给用例归属该契约。');
            return;
        }
        const params = new URLSearchParams();
        params.set('caseIds', caseIds.join(','));
        params.set('contractCode', item.code);
        params.set('contractTitle', item.title);
        if (item.requirementId) {
            params.set('requirementId', item.requirementId);
        }
        if (item.requirement?.title) {
            params.set('requirementTitle', item.requirement.title);
        }
        params.set('taskName', `${item.code} ${item.title}`);
        params.set(
            'taskDescription',
            [
                `质量契约：${item.code} ${item.title}`,
                `所属模块：${item.module}`,
                `规则：${item.rule}`,
                item.boundaryHints ? `边界提示：${item.boundaryHints}` : '',
                item.automationConfig
                    ? [
                        `自动化目标：UI ${item.automationConfig.ui.path}`,
                        `API ${item.automationConfig.api.method} ${item.automationConfig.api.path}`,
                        `代码走查 ${item.automationConfig.codeReview.searchRoots.join(', ')}`,
                        item.automationConfig.ui.textIncludes.length > 0
                            ? `UI 包含 ${item.automationConfig.ui.textIncludes.join('、')}`
                            : '',
                        item.automationConfig.api.responseIncludes.length > 0
                            ? `API 响应包含 ${item.automationConfig.api.responseIncludes.join('、')}`
                            : '',
                    ]
                        .filter(Boolean)
                        .join('；')
                    : '',
            ]
                .filter(Boolean)
                .join('\n\n')
        );
        const inferredPlatform = inferPlatformFromContract(item);
        if (inferredPlatform) {
            params.set('platform', inferredPlatform);
        }
        window.location.href = `/test-runs/create?${params.toString()}`;
    };

    const handleLinkTestCases = async (item?: QualityContract) => {
        const key = item?.id || '__all__';
        setLinkingId(key);
        try {
            const res = await fetch('/api/quality-contracts/link-test-cases', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contractId: item?.id,
                    generateMissing: true,
                    maxMatchesPerContract: 5,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                alert(data.error || '智能补齐用例失败');
                return;
            }
            const matched = Number(data.updatedCount || 0);
            const generated = Number(data.createdCount || 0);
            const normalized = Number(data.normalizedCount || 0);
            const scope = item ? `「${item.code}」` : '全部质量契约';
            setLinkFeedback({
                scope,
                updatedCount: matched,
                createdCount: generated,
                normalizedCount: normalized,
                finishedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
                results: Array.isArray(data.results) ? data.results : [],
            });
            loadList();
        } catch (err) {
            alert('智能补齐用例失败：' + String(err));
        } finally {
            setLinkingId(null);
        }
    };

    const summary = {
        total: list.length,
        active: list.filter((item) => item.status === 'active').length,
        reviewing: list.filter((item) => item.status === 'reviewing').length,
        draft: list.filter((item) => item.status === 'draft').length,
    };

    type GeneratedDraft = {
        title: string;
        module: string;
        level: string;
        rule: string;
        verificationMethods: string[];
        verificationReason: string;
        boundaryHints: string;
        source?: string;
    };

    const ensureRequirement = async () => {
        if (generatedRequirementId) return generatedRequirementId;
        const res = await fetch('/api/requirements', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                title: requirementTitle.trim() || requirementSource.trim() || null,
                source: requirementSource.trim() || null,
                content: requirementInput.trim(),
                status: 'active',
            }),
        });
        const data = await res.json();
        if (!res.ok || !data.requirement?.id) {
            throw new Error(data.error || '创建需求记录失败');
        }
        setGeneratedRequirementId(data.requirement.id);
        return String(data.requirement.id);
    };

    const importDraft = async (draft: GeneratedDraft, requirementId?: string | null) => {
        const res = await fetch('/api/quality-contracts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                requirementId: requirementId || null,
                title: draft.title,
                module: draft.module,
                level: draft.level,
                rule: draft.rule,
                verificationMethods: draft.verificationMethods,
                verificationReason: draft.verificationReason || null,
                boundaryHints: draft.boundaryHints || null,
                source: draft.source || null,
                status: 'draft',
                isActive: false,
            }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(data.error || '导入质量契约草稿失败');
        }
        return data;
    };

    const handleRemoveDraft = (index: number) => {
        setDrafts((prev) => prev.filter((_, i) => i !== index));
    };

    const handleRequirementFiles = (files: FileList | null) => {
        if (!files?.length) return;
        setAttachmentError(null);
        const picked = Array.from(files);
        const nextCount = requirementAttachments.length + picked.length;
        if (nextCount > 8) {
            setAttachmentError('最多上传 8 个附件');
            return;
        }
        const currentSize = requirementAttachments.reduce((sum, item) => sum + item.file.size, 0);
        const pickedSize = picked.reduce((sum, file) => sum + file.size, 0);
        if (currentSize + pickedSize > 30 * 1024 * 1024) {
            setAttachmentError('附件总大小不能超过 30MB');
            return;
        }

        const next: RequirementAttachment[] = [];
        for (const file of picked) {
            if (file.size <= 0) {
                setAttachmentError(`附件 ${file.name} 是空文件`);
                return;
            }
            if (file.size > 15 * 1024 * 1024) {
                setAttachmentError(`附件 ${file.name} 超过 15MB`);
                return;
            }
            const kind = file.type.startsWith('image/') ? 'image' : 'file';
            next.push({
                id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2)}`,
                file,
                kind,
                previewUrl: kind === 'image' ? URL.createObjectURL(file) : undefined,
            });
        }

        setRequirementAttachments((prev) => [...prev, ...next]);
        if (requirementFileInputRef.current) {
            requirementFileInputRef.current.value = '';
        }
    };

    const removeRequirementAttachment = (id: string) => {
        setRequirementAttachments((prev) => {
            const removed = prev.find((item) => item.id === id);
            if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
            return prev.filter((item) => item.id !== id);
        });
    };

    const clearRequirementAttachments = () => {
        setRequirementAttachments((prev) => {
            prev.forEach((item) => {
                if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
            });
            return [];
        });
        setAttachmentError(null);
        if (requirementFileInputRef.current) {
            requirementFileInputRef.current.value = '';
        }
    };

    const handleGenerateDrafts = async () => {
        if (!requirementInput.trim() && requirementAttachments.length === 0) {
            alert('请先输入需求内容，或上传图片/文件附件');
            return;
        }
        setGenerating(true);
        setGeneratorError(null);
        setDrafts([]);
        setGeneratedRequirementId(null);
        try {
            const source = requirementSource.trim() || null;
            const res = requirementAttachments.length > 0
                ? await fetch('/api/quality-contracts/generate', {
                      method: 'POST',
                      body: (() => {
                          const formData = new FormData();
                          formData.set('requirement', requirementInput.trim());
                          if (source) formData.set('source', source);
                          requirementAttachments.forEach((item) => {
                              formData.append('attachments', item.file, item.file.name);
                          });
                          return formData;
                      })(),
                  })
                : await fetch('/api/quality-contracts/generate', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                          requirement: requirementInput.trim(),
                          source,
                      }),
                  });
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.error || '生成失败');
            }
            setDrafts(Array.isArray(data.drafts) ? data.drafts : []);
        } catch (err) {
            setGeneratorError(err instanceof Error ? err.message : '生成失败');
        } finally {
            setGenerating(false);
        }
    };

    const handleImportAllDrafts = async () => {
        try {
            const requirementId = await ensureRequirement();
            for (const draft of drafts) {
                await importDraft(draft, requirementId);
            }
            setDrafts([]);
            setRequirementInput('');
            setRequirementTitle('');
            setRequirementSource('');
            clearRequirementAttachments();
            setGeneratedRequirementId(null);
            setGeneratorOpen(false);
            loadList();
        } catch (err) {
            alert(err instanceof Error ? err.message : '导入失败');
        }
    };

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">质量契约</h1>
                <p className="mt-1 text-slate-600">
                    先管理“系统应该满足什么”，再决定用代码走查、接口测试或 UI 测试去验证。
                </p>
            </div>

            <div className="mb-4 grid gap-3 md:grid-cols-4">
                <div className="card p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">契约总数</p>
                    <p className="mt-1 text-xl font-semibold text-slate-900">{summary.total}</p>
                </div>
                <div className="card p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">已激活</p>
                    <p className="mt-1 text-xl font-semibold text-emerald-700">{summary.active}</p>
                </div>
                <div className="card p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">待审核</p>
                    <p className="mt-1 text-xl font-semibold text-amber-700">{summary.reviewing}</p>
                </div>
                <div className="card p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">草稿</p>
                    <p className="mt-1 text-xl font-semibold text-sky-700">{summary.draft}</p>
                </div>
            </div>

            <div className="mb-5 flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2">
                    <span className="text-sm font-medium text-slate-700">状态筛选</span>
                    <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="input-base w-auto min-w-[140px]"
                    >
                        <option value="">全部</option>
                        {STATUS_OPTIONS.map((status) => (
                            <option key={status} value={status}>
                                {formatStatusLabel(status)}
                            </option>
                        ))}
                    </select>
                </label>
                <input
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder="搜索编号、模块、标题、规则"
                    className="input-base w-full max-w-sm"
                />
                <button
                    type="button"
                    onClick={() => {
                        resetForm();
                        setFormOpen(true);
                    }}
                    className="btn-primary"
                >
                    新增契约
                </button>
                <button
                    type="button"
                    onClick={() => setGeneratorOpen((prev) => !prev)}
                    className="btn-secondary"
                >
                    AI 生成草稿
                </button>
                <button
                    type="button"
                    onClick={() => handleLinkTestCases()}
                    disabled={linkingId !== null}
                    className="btn-secondary disabled:opacity-50"
                >
                    {linkingId === '__all__' ? '补齐中...' : '智能补齐用例'}
                </button>
            </div>

            {linkFeedback && (
                <LinkTestCasesResultPanel
                    feedback={linkFeedback}
                    onClose={() => setLinkFeedback(null)}
                />
            )}

            {generatorOpen && (
                <div className="card mb-6 p-6">
                    <h2 className="mb-4 text-lg font-semibold text-slate-900">从需求生成契约草稿</h2>
                    <p className="mb-4 text-sm text-slate-600">
                        粘贴 PRD、需求说明或方案描述，先生成“规则 + 验证方案 + 边界提示”的草稿，再决定是否导入。
                    </p>
                    <div className="grid gap-4 sm:grid-cols-2">
                        <label className="block">
                            <span className="text-sm font-medium text-slate-700">需求标题</span>
                            <input
                                type="text"
                                value={requirementTitle}
                                onChange={(e) => setRequirementTitle(e.target.value)}
                                className="input-base mt-1.5"
                                placeholder="如 京麦 AI 空间历史记录权限"
                            />
                        </label>
                        <label className="block">
                            <span className="text-sm font-medium text-slate-700">来源标识</span>
                            <input
                                type="text"
                                value={requirementSource}
                                onChange={(e) => setRequirementSource(e.target.value)}
                                className="input-base mt-1.5"
                                placeholder="如 PRD-2026-0892 / 语雀链接"
                            />
                        </label>
                    </div>
                    <label className="mt-4 block">
                        <span className="text-sm font-medium text-slate-700">需求内容</span>
                        <textarea
                            value={requirementInput}
                            onChange={(e) => setRequirementInput(e.target.value)}
                            className="input-base mt-1.5 min-h-[180px]"
                            rows={8}
                            placeholder="粘贴需求背景、核心规则、边界约束、交互说明..."
                        />
                    </label>
                    <input
                        ref={requirementFileInputRef}
                        type="file"
                        multiple
                        accept="image/*,.txt,.md,.markdown,.json,.csv,.tsv,.yaml,.yml,.html,.htm,.xml,.log,.xls,.xlsx,.xlsm,.docx,.pdf"
                        className="hidden"
                        onChange={(e) => handleRequirementFiles(e.target.files)}
                    />
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => requirementFileInputRef.current?.click()}
                            className="btn-secondary px-3 py-2"
                        >
                            上传图片 / 文件
                        </button>
                        <span className="text-xs text-slate-500">
                            支持多选，单文件 ≤15MB；图片会随模型识别，文件会尽量提取正文。
                        </span>
                        {requirementAttachments.length > 0 && (
                            <button
                                type="button"
                                onClick={clearRequirementAttachments}
                                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
                            >
                                清空附件
                            </button>
                        )}
                    </div>
                    {attachmentError && (
                        <div className="mt-2 text-sm text-red-600">{attachmentError}</div>
                    )}
                    {requirementAttachments.length > 0 && (
                        <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            {requirementAttachments.map((attachment) => (
                                <li
                                    key={attachment.id}
                                    className="relative rounded-lg border border-slate-200 bg-slate-50 p-3"
                                >
                                    <div className="flex items-start gap-3">
                                        {attachment.kind === 'image' && attachment.previewUrl ? (
                                            <img
                                                src={attachment.previewUrl}
                                                alt={attachment.file.name}
                                                className="h-16 w-20 rounded-md border border-slate-200 bg-white object-contain"
                                            />
                                        ) : (
                                            <div className="flex h-16 w-20 items-center justify-center rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-500">
                                                文件
                                            </div>
                                        )}
                                        <div className="min-w-0 flex-1">
                                            <div className="truncate text-sm font-medium text-slate-800" title={attachment.file.name}>
                                                {attachment.file.name}
                                            </div>
                                            <div className="mt-1 text-xs text-slate-500">
                                                {attachment.kind === 'image' ? '图片' : '文件'} · {formatFileSize(attachment.file.size)}
                                            </div>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => removeRequirementAttachment(attachment.id)}
                                        className="absolute right-2 top-2 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
                                    >
                                        移除
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    <div className="mt-4 flex gap-3">
                        <button
                            type="button"
                            onClick={handleGenerateDrafts}
                            disabled={generating}
                            className="btn-primary disabled:opacity-50"
                        >
                            {generating ? '生成中...' : '生成契约草稿'}
                        </button>
                        {drafts.length > 0 && (
                            <button
                                type="button"
                                onClick={handleImportAllDrafts}
                                className="btn-secondary"
                            >
                                全部导入
                            </button>
                        )}
                    </div>
                    {generatorError && (
                        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                            {generatorError}
                        </div>
                    )}
                    {drafts.length > 0 && (
                        <div className="mt-6 space-y-4">
                            {drafts.map((draft, index) => (
                                <div key={`${draft.title}-${index}`} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                                        <div className="min-w-0 flex-1">
                                            <div className="mb-2 flex flex-wrap gap-2">
                                                <span className="badge-slate">{draft.level}</span>
                                                {draft.verificationMethods.map((method) => (
                                                    <span
                                                        key={method}
                                                        className="rounded-full bg-primary-50 px-3 py-1 text-xs font-medium text-primary-700"
                                                    >
                                                        {formatMethodLabel(method)}
                                                    </span>
                                                ))}
                                            </div>
                                            <h3 className="text-base font-semibold text-slate-900">{draft.title}</h3>
                                            <p className="mt-1 text-sm text-slate-500">{draft.module}</p>
                                            <p className="mt-3 whitespace-pre-wrap text-sm text-slate-700">{draft.rule}</p>
                                            {draft.verificationReason && (
                                                <p className="mt-3 text-sm text-slate-600">
                                                    <span className="font-medium text-slate-700">推荐理由：</span>
                                                    {draft.verificationReason}
                                                </p>
                                            )}
                                            {draft.boundaryHints && (
                                                <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">
                                                    <span className="font-medium text-slate-700">边界提示：</span>
                                                    {draft.boundaryHints}
                                                </p>
                                            )}
                                        </div>
                                        <div className="flex shrink-0 flex-wrap gap-2 lg:flex-col">
                                            <button
                                                type="button"
                                                onClick={async () => {
                                                    const requirementId = await ensureRequirement();
                                                    await importDraft(draft, requirementId);
                                                    setDrafts((prev) => prev.filter((_, i) => i !== index));
                                                    loadList();
                                                }}
                                                className="btn-secondary"
                                            >
                                                导入这一条
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleRemoveDraft(index)}
                                                className="rounded-lg border border-red-200 bg-white px-4 py-2.5 text-sm font-medium text-red-600 transition hover:bg-red-50"
                                            >
                                                移除
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {formOpen && (
                <form onSubmit={handleSubmit} className="card mb-6 p-6">
                    <h2 className="mb-6 text-lg font-semibold text-slate-900">
                        {editing ? '编辑质量契约' : '新增质量契约'}
                    </h2>
                    <div className="grid gap-4 sm:grid-cols-2">
                        <label className="block">
                            <span className="text-sm font-medium text-slate-700">契约编号</span>
                            <input
                                type="text"
                                value={form.code}
                                onChange={(e) => setForm({ ...form, code: e.target.value })}
                                className="input-base mt-1.5"
                                placeholder="留空自动生成，如 QC-001"
                            />
                        </label>
                        <label className="block">
                            <span className="text-sm font-medium text-slate-700">契约标题 *</span>
                            <input
                                type="text"
                                value={form.title}
                                onChange={(e) => setForm({ ...form, title: e.target.value })}
                                className="input-base mt-1.5"
                            />
                        </label>
                        <label className="block">
                            <span className="text-sm font-medium text-slate-700">所属模块 *</span>
                            <input
                                type="text"
                                value={form.module}
                                onChange={(e) => setForm({ ...form, module: e.target.value })}
                                className="input-base mt-1.5"
                                placeholder="如 订单 > 优惠券叠加"
                            />
                        </label>
                        <label className="block">
                            <span className="text-sm font-medium text-slate-700">级别</span>
                            <select
                                value={form.level}
                                onChange={(e) => setForm({ ...form, level: e.target.value })}
                                className="input-base mt-1.5"
                            >
                                {LEVEL_OPTIONS.map((level) => (
                                    <option key={level} value={level}>
                                        {level}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="block">
                            <span className="text-sm font-medium text-slate-700">状态</span>
                            <select
                                value={form.status}
                                onChange={(e) => setForm({ ...form, status: e.target.value })}
                                className="input-base mt-1.5"
                            >
                                {STATUS_OPTIONS.map((status) => (
                                    <option key={status} value={status}>
                                        {formatStatusLabel(status)}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                            <input
                                type="checkbox"
                                checked={form.isActive}
                                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                            />
                            <span className="text-sm font-medium text-slate-700">纳入自动执行</span>
                        </label>
                    </div>

                    <label className="mt-4 block">
                        <span className="text-sm font-medium text-slate-700">规则 *</span>
                        <textarea
                            value={form.rule}
                            onChange={(e) => setForm({ ...form, rule: e.target.value })}
                            className="input-base mt-1.5 min-h-[120px]"
                            rows={5}
                            placeholder="描述系统必须满足什么，而不是怎么一步步测试"
                        />
                    </label>

                    <div className="mt-4">
                        <span className="text-sm font-medium text-slate-700">验证方案</span>
                        <div className="mt-2 flex flex-wrap gap-3">
                            {METHOD_OPTIONS.map((option) => {
                                const checked = form.verificationMethods.includes(option.value);
                                return (
                                    <label
                                        key={option.value}
                                        className={`flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2 text-sm ${
                                            checked
                                                ? 'border-primary-300 bg-primary-50 text-primary-700'
                                                : 'border-slate-200 bg-white text-slate-700'
                                        }`}
                                    >
                                        <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() => handleMethodToggle(option.value)}
                                        />
                                        <span>{option.icon}</span>
                                        <span>{option.label}</span>
                                    </label>
                                );
                            })}
                        </div>
                    </div>

                    <details className="mt-5 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                        <summary className="cursor-pointer text-sm font-semibold text-slate-900">
                            自动化配置
                            <span className="ml-2 text-xs font-normal text-slate-500">
                                默认沿用环境变量和回退目标
                            </span>
                        </summary>
                        <div className="mt-4 grid gap-4 sm:grid-cols-2">
                            <label className="block">
                                <span className="text-sm font-medium text-slate-700">UI 路径</span>
                                <input
                                    type="text"
                                    value={form.automationUiPath}
                                    onChange={(e) => setForm({ ...form, automationUiPath: e.target.value })}
                                    className="input-base mt-1.5"
                                    placeholder="/ai-space/history"
                                />
                            </label>
                            <label className="block">
                                <span className="text-sm font-medium text-slate-700">代码扫描目录</span>
                                <input
                                    type="text"
                                    value={form.automationCodeRoots}
                                    onChange={(e) => setForm({ ...form, automationCodeRoots: e.target.value })}
                                    className="input-base mt-1.5"
                                    placeholder="app,lib"
                                />
                            </label>
                            <label className="block sm:col-span-2">
                                <span className="text-sm font-medium text-slate-700">UI 包含文本</span>
                                <textarea
                                    value={form.automationUiTextIncludes}
                                    onChange={(e) => setForm({ ...form, automationUiTextIncludes: e.target.value })}
                                    className="input-base mt-1.5 min-h-[72px]"
                                    rows={2}
                                    placeholder="历史记录 | 店铺 | 生成成功"
                                />
                            </label>
                            <label className="block sm:col-span-2">
                                <span className="text-sm font-medium text-slate-700">UI 排除文本</span>
                                <textarea
                                    value={form.automationUiTextExcludes}
                                    onChange={(e) => setForm({ ...form, automationUiTextExcludes: e.target.value })}
                                    className="input-base mt-1.5 min-h-[72px]"
                                    rows={2}
                                    placeholder="系统异常 | 白屏 | 无权限"
                                />
                            </label>
                            <label className="block">
                                <span className="text-sm font-medium text-slate-700">API 路径</span>
                                <input
                                    type="text"
                                    value={form.automationApiPath}
                                    onChange={(e) => setForm({ ...form, automationApiPath: e.target.value })}
                                    className="input-base mt-1.5"
                                    placeholder="/api/quality-contracts"
                                />
                            </label>
                            <label className="block">
                                <span className="text-sm font-medium text-slate-700">API 方法</span>
                                <input
                                    type="text"
                                    value={form.automationApiMethod}
                                    onChange={(e) => setForm({ ...form, automationApiMethod: e.target.value })}
                                    className="input-base mt-1.5"
                                    placeholder="GET"
                                />
                            </label>
                            <label className="block">
                                <span className="text-sm font-medium text-slate-700">API 期望状态码</span>
                                <input
                                    type="text"
                                    value={form.automationApiExpectStatus}
                                    onChange={(e) => setForm({ ...form, automationApiExpectStatus: e.target.value })}
                                    className="input-base mt-1.5"
                                    placeholder="200 | 204"
                                />
                            </label>
                            <label className="block sm:col-span-2">
                                <span className="text-sm font-medium text-slate-700">API 响应包含</span>
                                <textarea
                                    value={form.automationApiResponseIncludes}
                                    onChange={(e) => setForm({ ...form, automationApiResponseIncludes: e.target.value })}
                                    className="input-base mt-1.5 min-h-[72px]"
                                    rows={2}
                                    placeholder="success | data | code"
                                />
                            </label>
                        </div>
                    </details>

                    <details className="mt-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                        <summary className="cursor-pointer text-sm font-semibold text-slate-900">
                            补充信息
                            <span className="ml-2 text-xs font-normal text-slate-500">
                                推荐理由、边界、来源和关联缺陷
                            </span>
                        </summary>
                        <label className="mt-4 block">
                            <span className="text-sm font-medium text-slate-700">推荐理由</span>
                            <textarea
                                value={form.verificationReason}
                                onChange={(e) => setForm({ ...form, verificationReason: e.target.value })}
                                className="input-base mt-1.5 min-h-[84px]"
                                rows={3}
                            />
                        </label>

                        <label className="mt-4 block">
                            <span className="text-sm font-medium text-slate-700">边界提示</span>
                            <textarea
                                value={form.boundaryHints}
                                onChange={(e) => setForm({ ...form, boundaryHints: e.target.value })}
                                className="input-base mt-1.5 min-h-[96px]"
                                rows={4}
                            />
                        </label>

                        <div className="mt-4 grid gap-4 sm:grid-cols-3">
                            <label className="block">
                                <span className="text-sm font-medium text-slate-700">需求 ID / 编号</span>
                                <input
                                    type="text"
                                    value={form.requirementId}
                                    onChange={(e) => setForm({ ...form, requirementId: e.target.value })}
                                    className="input-base mt-1.5"
                                    placeholder="如 REQ-001"
                                />
                            </label>
                            <label className="block">
                                <span className="text-sm font-medium text-slate-700">来源</span>
                                <input
                                    type="text"
                                    value={form.source}
                                    onChange={(e) => setForm({ ...form, source: e.target.value })}
                                    className="input-base mt-1.5"
                                    placeholder="如 PRD-2026-0892"
                                />
                            </label>
                            <label className="block">
                                <span className="text-sm font-medium text-slate-700">关联缺陷</span>
                                <input
                                    type="text"
                                    value={form.relatedDefects}
                                    onChange={(e) => setForm({ ...form, relatedDefects: e.target.value })}
                                    className="input-base mt-1.5"
                                    placeholder="如 BUG-2025-1234"
                                />
                            </label>
                        </div>
                    </details>

                    <div className="mt-6 flex gap-3">
                        <button type="submit" className="btn-primary">
                            {editing ? '保存修改' : '创建契约'}
                        </button>
                        <button type="button" onClick={resetForm} className="btn-secondary">
                            取消
                        </button>
                    </div>
                </form>
            )}

            <div className="space-y-4">
                {loading && <div className="card p-6 text-sm text-slate-500">加载中...</div>}
                {!loading && filtered.length === 0 && (
                    <div className="card p-6 text-sm text-slate-500">还没有质量契约，先创建第一条吧。</div>
                )}
                {filtered.map((item) => {
                    const isExpanded = expandedId === item.id;
                    const testCaseCount = item._count?.testCases ?? item.testCases?.length ?? 0;
                    return (
                        <div key={item.id} className="card p-4">
                            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                                <div className="min-w-0 flex-1">
                                    <div className="mb-2 flex flex-wrap items-center gap-2">
                                        <span className="badge-slate">{item.code}</span>
                                        <span className="badge-slate">{item.level}</span>
                                        <span className="badge-slate">{formatStatusLabel(item.status)}</span>
                                        <span
                                            className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                                                item.isActive
                                                    ? 'bg-emerald-100 text-emerald-700'
                                                    : 'bg-slate-100 text-slate-600'
                                            }`}
                                        >
                                            {item.isActive ? '自动执行' : '未启用'}
                                        </span>
                                        {hasAutomationOverride(item) && (
                                            <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700">
                                                已配置自动化
                                            </span>
                                        )}
                                        {item.requirement && (
                                            <span className="rounded-full bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-700">
                                                {item.requirement.key}
                                            </span>
                                        )}
                                    </div>
                                    <h2 className="truncate text-base font-semibold text-slate-900">{item.title}</h2>
                                    <p className="mt-1 truncate text-sm text-slate-500">{item.module}</p>
                                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                        {item.verificationMethods.map((method) => (
                                            <span
                                                key={method}
                                                className="rounded-full bg-primary-50 px-2.5 py-1 font-medium text-primary-700"
                                            >
                                                {formatMethodLabel(method)}
                                            </span>
                                        ))}
                                        <span className="rounded-full bg-indigo-50 px-2.5 py-1 font-medium text-indigo-700">
                                            用例 {testCaseCount}
                                        </span>
                                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">
                                            最近 {latestExecutionLabel(item)}
                                        </span>
                                    </div>
                                </div>
                                <div className="flex shrink-0 flex-wrap gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setExpandedId(isExpanded ? null : item.id)}
                                        className="btn-secondary px-3 py-2"
                                    >
                                        {isExpanded ? '收起' : '详情'}
                                    </button>
                                    <button type="button" onClick={() => handleEdit(item)} className="btn-secondary px-3 py-2">
                                        编辑
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleDelete(item)}
                                        disabled={deletingId === item.id}
                                        className="rounded-lg border border-red-200 px-3 py-2 text-sm font-medium text-red-600 transition hover:bg-red-50 disabled:opacity-50"
                                    >
                                        {deletingId === item.id ? '删除中...' : '删除'}
                                    </button>
                                    <button type="button" onClick={() => handleRunLinkedCases(item)} className="btn-primary px-3 py-2">
                                        执行
                                    </button>
                                </div>
                            </div>

                            {isExpanded && (
                                <div className="mt-4 border-t border-slate-100 pt-4">
                                    <div className="rounded-lg bg-slate-50 p-4">
                                        <p className="text-sm font-medium text-slate-700">规则</p>
                                        <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
                                            {item.rule}
                                        </p>
                                    </div>
                                    {item.verificationReason && (
                                        <p className="mt-3 text-sm text-slate-600">
                                            <span className="font-medium text-slate-700">推荐理由：</span>
                                            {item.verificationReason}
                                        </p>
                                    )}
                                    {item.boundaryHints && (
                                        <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">
                                            <span className="font-medium text-slate-700">边界提示：</span>
                                            {item.boundaryHints}
                                        </p>
                                    )}
                                    {item.automationConfig && (
                                        <AutomationConfigPreview config={item.automationConfig} />
                                    )}
                                    {(item.requirement || item.source || item.relatedDefects) && (
                                        <p className="mt-3 text-sm text-slate-500">
                                            {item.requirement && <span>需求：{item.requirement.title}</span>}
                                            {item.requirement && (item.source || item.relatedDefects) && <span> · </span>}
                                            {item.source && <span>来源：{item.source}</span>}
                                            {item.source && item.relatedDefects && <span> · </span>}
                                            {item.relatedDefects && <span>关联缺陷：{item.relatedDefects}</span>}
                                        </p>
                                    )}
                                    <div className="mt-4 flex flex-wrap gap-2">
                                        <button
                                            type="button"
                                            onClick={() => handleLinkTestCases(item)}
                                            disabled={linkingId !== null}
                                            className="btn-secondary px-3 py-2 disabled:opacity-50"
                                        >
                                            {linkingId === item.id ? '补齐中...' : '补齐用例'}
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
