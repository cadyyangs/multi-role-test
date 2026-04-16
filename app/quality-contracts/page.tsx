'use client';

import { useEffect, useMemo, useState } from 'react';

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
    title: string;
    module: string;
    level: string;
    rule: string;
    verificationMethods: string[];
    verificationReason: string | null;
    boundaryHints: string | null;
    source: string | null;
    relatedDefects: string | null;
    status: string;
    isActive: boolean;
    createdAt: string;
    updatedAt: string;
    executions?: Array<{
        conclusion: string;
        verificationMethod: string;
        confidence: number | null;
        createdAt: string;
        runId: string;
    }>;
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
    source: '',
    relatedDefects: '',
    status: 'draft',
    isActive: true,
};

function formatMethodLabel(method: string) {
    return METHOD_OPTIONS.find((item) => item.value === method)?.label || method;
}

function formatStatusLabel(status: string) {
    return STATUS_LABELS[status as keyof typeof STATUS_LABELS] || status;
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
    const [requirementSource, setRequirementSource] = useState('');
    const [drafts, setDrafts] = useState<GeneratedDraft[]>([]);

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
            [item.code, item.title, item.module, item.rule, item.source || '', item.relatedDefects || '']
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
            source: form.source || null,
            relatedDefects: form.relatedDefects || null,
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
            source: item.source || '',
            relatedDefects: item.relatedDefects || '',
            status: item.status,
            isActive: item.isActive,
        });
        setFormOpen(true);
    };

    const handleDelete = async (id: string) => {
        if (!confirm('确定删除该质量契约？')) return;
        try {
            await fetch(`/api/quality-contracts/${id}`, { method: 'DELETE' });
            loadList();
        } catch (err) {
            alert(String(err));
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

    const importDraft = async (draft: GeneratedDraft) => {
        await fetch('/api/quality-contracts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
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
    };

    const handleGenerateDrafts = async () => {
        if (!requirementInput.trim()) {
            alert('请先输入需求内容');
            return;
        }
        setGenerating(true);
        setGeneratorError(null);
        setDrafts([]);
        try {
            const res = await fetch('/api/quality-contracts/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    requirement: requirementInput.trim(),
                    source: requirementSource.trim() || null,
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
            for (const draft of drafts) {
                await importDraft(draft);
            }
            setDrafts([]);
            setRequirementInput('');
            setRequirementSource('');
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

            <div className="mb-6 grid gap-4 md:grid-cols-4">
                <div className="card p-5">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">契约总数</p>
                    <p className="mt-2 text-2xl font-semibold text-slate-900">{summary.total}</p>
                </div>
                <div className="card p-5">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">已激活</p>
                    <p className="mt-2 text-2xl font-semibold text-emerald-700">{summary.active}</p>
                </div>
                <div className="card p-5">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">待审核</p>
                    <p className="mt-2 text-2xl font-semibold text-amber-700">{summary.reviewing}</p>
                </div>
                <div className="card p-5">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">草稿</p>
                    <p className="mt-2 text-2xl font-semibold text-sky-700">{summary.draft}</p>
                </div>
            </div>

            <div className="mb-6 flex flex-wrap items-center gap-3">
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
            </div>

            {generatorOpen && (
                <div className="card mb-6 p-6">
                    <h2 className="mb-4 text-lg font-semibold text-slate-900">从需求生成契约草稿</h2>
                    <p className="mb-4 text-sm text-slate-600">
                        粘贴 PRD、需求说明或方案描述，先生成“规则 + 验证方案 + 边界提示”的草稿，再决定是否导入。
                    </p>
                    <div className="grid gap-4 sm:grid-cols-2">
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
                                        <div className="shrink-0">
                                            <button
                                                type="button"
                                                onClick={async () => {
                                                    await importDraft(draft);
                                                    setDrafts((prev) => prev.filter((_, i) => i !== index));
                                                    loadList();
                                                }}
                                                className="btn-secondary"
                                            >
                                                导入这一条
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

                    <div className="mt-4 grid gap-4 sm:grid-cols-2">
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
                {filtered.map((item) => (
                    <div key={item.id} className="card p-6">
                        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                            <div className="min-w-0 flex-1">
                                <div className="mb-2 flex flex-wrap items-center gap-2">
                                    <span className="badge-slate">{item.code}</span>
                                    <span className="badge-slate">{item.level}</span>
                                    <span className="badge-slate">{formatStatusLabel(item.status)}</span>
                                    {item.isActive ? (
                                        <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-700">
                                            已激活
                                        </span>
                                    ) : (
                                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                                            未激活
                                        </span>
                                    )}
                                </div>
                                <h2 className="text-lg font-semibold text-slate-900">{item.title}</h2>
                                <p className="mt-1 text-sm text-slate-500">{item.module}</p>
                                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                                    <p className="text-sm font-medium text-slate-700">规则</p>
                                    <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
                                        {item.rule}
                                    </p>
                                </div>
                                <div className="mt-4 flex flex-wrap gap-2">
                                    {item.verificationMethods.map((method) => (
                                        <span
                                            key={method}
                                            className="rounded-full bg-primary-50 px-3 py-1 text-xs font-medium text-primary-700"
                                        >
                                            {formatMethodLabel(method)}
                                        </span>
                                    ))}
                                </div>
                                {item.verificationReason && (
                                    <p className="mt-4 text-sm text-slate-600">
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
                                {(item.source || item.relatedDefects) && (
                                    <p className="mt-2 text-sm text-slate-500">
                                        {item.source && <span>来源：{item.source}</span>}
                                        {item.source && item.relatedDefects && <span> · </span>}
                                        {item.relatedDefects && <span>关联缺陷：{item.relatedDefects}</span>}
                                    </p>
                                )}
                                {item.executions && item.executions[0] && (
                                    <p className="mt-2 text-sm text-slate-500">
                                        最近验证：
                                        <span className="ml-1 font-medium text-slate-700">
                                            {item.executions[0].conclusion}
                                        </span>
                                        <span className="ml-2">
                                            {formatMethodLabel(item.executions[0].verificationMethod)}
                                        </span>
                                        {item.executions[0].confidence !== null && (
                                            <span className="ml-2">
                                                置信度 {item.executions[0].confidence}%
                                            </span>
                                        )}
                                    </p>
                                )}
                            </div>
                            <div className="flex shrink-0 gap-3">
                                <button type="button" onClick={() => handleEdit(item)} className="btn-secondary">
                                    编辑
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleDelete(item.id)}
                                    className="rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-600 transition hover:bg-red-50"
                                >
                                    删除
                                </button>
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
