'use client';

/**
 * 智能生成测试用例：调用 LLM 生成 / 从 Cursor 粘贴导入入库，支持模块筛选
 */
import { useEffect, useState, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import RichTextEditor, { type RichTextEditorHandle } from '@/components/rich-text-editor';
import { HeaderFilter, type FilterOption } from '@/components/header-filter';

type TestCase = {
    id: string;
    caseId: string;
    module: string;
    title: string;
    priority: string;
    caseType: string;
    precondition: string | null;
    steps: string | null;
    testData: string | null;
    expectedResult: string | null;
    platformNote: string | null;
    qualityContractId: string | null;
    qualityContract: QualityContractRef | null;
    createdAt: string;
};

type QualityContractRef = {
    id: string;
    code: string;
    title: string;
    module: string;
    level: string;
};

export default function TestCasesPage() {
    const router = useRouter();
    const [list, setList] = useState<TestCase[]>([]);
    const [loading, setLoading] = useState(true);
    const [moduleFilter, setModuleFilter] = useState('');
    const [modules, setModules] = useState<string[]>([]);
    const [platformFilter, setPlatformFilter] = useState('');
    const [platformNotes, setPlatformNotes] = useState<string[]>([]);
    const [caseTypeFilter, setCaseTypeFilter] = useState('');
    const [caseTypes, setCaseTypes] = useState<string[]>([]);
    const [contractFilter, setContractFilter] = useState('');
    const [contracts, setContracts] = useState<QualityContractRef[]>([]);
    const [pasteOpen, setPasteOpen] = useState(false);
    const [pasteContent, setPasteContent] = useState('');
    const [importing, setImporting] = useState(false);

    // LLM 生成（接入 /test-case 规范）
    const [llmOpen, setLlmOpen] = useState(false);
    const [llmInputType, setLlmInputType] = useState<'confluence' | 'description'>('confluence');
    const [llmContent, setLlmContent] = useState('');
    const richEditorRef = useRef<RichTextEditorHandle>(null);
    const [llmScope, setLlmScope] = useState('');
    const [llmPlatforms, setLlmPlatforms] = useState('');
    const [llmContractId, setLlmContractId] = useState('');
    const [generating, setGenerating] = useState(false);

    const PAGE_SIZE = 20;
    const [currentPage, setCurrentPage] = useState(1);
    const [expandedCaseId, setExpandedCaseId] = useState<string | null>(null);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [batchDeleting, setBatchDeleting] = useState(false);

    const filteredList = useMemo(() => {
        let result = list;
        if (moduleFilter) {
            result = result.filter((c) => (c.module || '') === moduleFilter);
        }
        if (platformFilter) {
            result = result.filter((c) => (c.platformNote || '') === platformFilter);
        }
        if (caseTypeFilter) {
            result = result.filter((c) => c.caseType === caseTypeFilter);
        }
        if (contractFilter) {
            result = result.filter((c) => c.qualityContractId === contractFilter);
        }
        return result;
    }, [list, moduleFilter, platformFilter, caseTypeFilter, contractFilter]);

    const loadList = () => {
        return fetch('/api/test-cases')
            .then((res) => res.json())
            .then((data) => {
                const arr = Array.isArray(data) ? data : [];
                setList(arr);
                const mods = Array.from(new Set(arr.map((c: TestCase) => c.module).filter(Boolean))).sort();
                setModules(mods);
                const plats = Array.from(
                    new Set(arr.map((c: TestCase) => c.platformNote).filter(Boolean)),
                ).sort() as string[];
                setPlatformNotes(plats);
                const types = Array.from(
                    new Set(arr.map((c: TestCase) => c.caseType).filter(Boolean)),
                ).sort() as string[];
                setCaseTypes(types);
            })
            .catch(() => setList([]));
    };

    useEffect(() => {
        loadList().finally(() => setLoading(false));
    }, []);

    useEffect(() => {
        fetch('/api/quality-contracts')
            .then((res) => res.json())
            .then((data) => {
                const arr = Array.isArray(data) ? data : [];
                setContracts(
                    arr.map((item: QualityContractRef) => ({
                        id: item.id,
                        code: item.code,
                        title: item.title,
                        module: item.module,
                        level: item.level,
                    })),
                );
            })
            .catch(() => setContracts([]));
    }, []);

    useEffect(() => {
        const maxPage = Math.ceil(filteredList.length / PAGE_SIZE) || 1;
        if (currentPage > maxPage) setCurrentPage(1);
    }, [filteredList.length, currentPage]);

    useEffect(() => {
        setCurrentPage(1);
    }, [moduleFilter, platformFilter, caseTypeFilter, contractFilter]);

    const hasFilter = !!(moduleFilter || caseTypeFilter || platformFilter || contractFilter);

    const formatDate = (iso: string) => {
        const d = new Date(iso);
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };

    const handleImport = async () => {
        if (!pasteContent.trim()) {
            alert('请粘贴 Cursor /test-case 输出的 Markdown 或 JSON');
            return;
        }
        setImporting(true);
        try {
            const res = await fetch('/api/test-cases', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mode: 'import', content: pasteContent }),
            });
            const data = await res.json();
            if (!res.ok) {
                alert(data.error || '导入失败');
                return;
            }
            setPasteContent('');
            setPasteOpen(false);
            loadList();
            alert(`已导入 ${data.count ?? 0} 条用例`);
        } catch (e) {
            alert('导入失败：' + String(e));
        } finally {
            setImporting(false);
        }
    };

    const handleDelete = async (id: string) => {
        if (!confirm('确定删除该用例？')) return;
        try {
            await fetch(`/api/test-cases/${id}`, { method: 'DELETE' });
            loadList();
        } catch (e) {
            alert(String(e));
        }
    };

    const handleBatchDelete = async () => {
        if (selectedIds.size === 0) {
            alert('请先勾选要删除的用例');
            return;
        }
        if (!confirm(`确定删除选中的 ${selectedIds.size} 条用例？`)) return;
        setBatchDeleting(true);
        try {
            const res = await fetch('/api/test-cases/batch-delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids: Array.from(selectedIds) }),
            });
            const data = await res.json();
            if (!res.ok) {
                alert(data.error || '批量删除失败');
                return;
            }
            setSelectedIds(new Set());
            loadList();
            alert(`已删除 ${data.count ?? 0} 条用例`);
        } catch (e) {
            alert('批量删除失败：' + String(e));
        } finally {
            setBatchDeleting(false);
        }
    };

    const handleRunSelected = () => {
        const caseIds = list
            .filter((c) => selectedIds.has(c.id))
            .map((c) => c.caseId);
        if (caseIds.length === 0) {
            alert('请先勾选要执行的用例');
            return;
        }
        const params = new URLSearchParams();
        params.set('caseIds', caseIds.join(','));
        router.push(`/test-runs/create?${params.toString()}`);
    };

    const handleContractChange = async (id: string, qualityContractId: string) => {
        try {
            const res = await fetch(`/api/test-cases/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ qualityContractId: qualityContractId || null }),
            });
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                alert(data.error || '更新质量契约失败');
                return;
            }
            loadList();
        } catch (e) {
            alert('更新质量契约失败：' + String(e));
        }
    };

    const handleExportExcel = () => {
        const params = new URLSearchParams();
        if (selectedIds.size > 0) {
            params.set('ids', Array.from(selectedIds).join(','));
        } else {
            if (moduleFilter) params.set('module', moduleFilter);
            if (platformFilter) params.set('platform', platformFilter);
            if (caseTypeFilter) params.set('caseType', caseTypeFilter);
            if (contractFilter) params.set('qualityContractId', contractFilter);
        }
        const qs = params.toString();
        const url = `/api/test-cases/export${qs ? `?${qs}` : ''}`;
        const a = document.createElement('a');
        a.href = url;
        const suffix = selectedIds.size > 0 ? `-已选${selectedIds.size}条` : '';
        a.download = `测试用例${suffix}.xlsx`;
        a.click();
    };

    const handleLlmGenerate = async () => {
        let content = '';
        let images: string[] = [];
        if (llmInputType === 'confluence') {
            content = llmContent.trim();
            if (!content) {
                alert('请输入 Confluence 链接');
                return;
            }
        } else {
            const editorText = richEditorRef.current?.getText() ?? llmContent.trim();
            const editorImages = richEditorRef.current?.getImages() ?? [];
            if (!editorText && editorImages.length === 0) {
                alert('请输入功能描述');
                return;
            }
            content = editorText;
            images = editorImages;
        }
        setGenerating(true);
        try {
            const options: Record<string, unknown> = {};
            if (llmScope) options.scope = llmScope;
            if (llmPlatforms.trim())
                options.platforms = llmPlatforms
                    .split(/[,，、]/)
                    .map((p) => p.trim())
                    .filter(Boolean);
            if (llmContractId) options.qualityContractId = llmContractId;
            options.needRequirementAnalysis = llmInputType === 'confluence' || images.length > 0;

            const res = await fetch('/api/test-cases/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ inputType: llmInputType, content, images: images.length > 0 ? images : undefined, options }),
            });
            const data = await res.json();
            if (!res.ok) {
                const msg = [data.error, data.detail].filter(Boolean).join('\n') || '生成失败';
                alert(msg);
                return;
            }
            setLlmContent('');
            richEditorRef.current?.clear();
            setLlmContractId('');
            loadList();
            alert(`已生成并导入 ${data.count ?? 0} 条用例`);
        } catch (e) {
            const err = e as { message?: string };
            alert('生成失败：' + (err.message || String(e)));
        } finally {
            setGenerating(false);
        }
    };

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                    智能生成测试用例
                </h1>
                
            </div>

            {/* AI 生成用例 / Cursor 导入 并列 */}
            <div className="mb-6 flex flex-wrap items-center gap-3">
                {!llmOpen ? (
                    <button
                        type="button"
                        onClick={() => setLlmOpen(true)}
                        className="btn-primary flex items-center gap-2"
                    >
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                        </svg>
                        AI 生成用例
                    </button>
                ) : (
                    <div className="card w-full basis-full p-6">
                        <h2 className="mb-4 text-lg font-semibold text-slate-900">AI 生成用例</h2>
                        <p className="mb-4 text-sm text-slate-600">
                            按 /test-case 规范与 case_rule.mdc 生成稿定商品测试用例，输入 Confluence 链接或功能描述（支持图文），点击开始生成即可导入
                        </p>
                        <div className="mb-4 flex flex-wrap gap-3">
                            {(['confluence', 'description'] as const).map((t) => (
                                <label key={t} className="flex cursor-pointer items-center gap-2">
                                    <input
                                        type="radio"
                                        name="llmType"
                                        checked={llmInputType === t}
                                        onChange={() => setLlmInputType(t)}
                                        className="text-primary-600"
                                    />
                                    <span className="text-sm">
                                        {t === 'confluence' && 'Confluence 链接'}
                                        {t === 'description' && '功能描述（支持图文）'}
                                    </span>
                                </label>
                            ))}
                        </div>
                        {llmInputType === 'confluence' && (
                            <textarea
                                value={llmContent}
                                onChange={(e) => setLlmContent(e.target.value)}
                                className="input-base mb-4 font-mono text-sm"
                                rows={2}
                                placeholder="如：https://doc.huanleguang.com/pages/viewpage.action?pageId=498440014"
                            />
                        )}
                        {llmInputType === 'description' && (
                            <div className="mb-4">
                                <RichTextEditor
                                    ref={richEditorRef}
                                    placeholder="描述要测试的功能模块、场景、平台等，支持粘贴截图"
                                    minHeight={160}
                                />
                            </div>
                        )}
                        <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50/50 p-3">
                            <span className="text-xs font-medium text-slate-500">生成选项（可选）</span>
                            <div className="mt-2 flex flex-wrap gap-3">
                                <label className="flex items-center gap-2">
                                    <span className="text-sm text-slate-600">范围</span>
                                    <select
                                        value={llmScope}
                                        onChange={(e) => setLlmScope(e.target.value)}
                                        className="input-base w-auto min-w-[100px] py-1.5 text-sm"
                                    >
                                        <option value="">默认</option>
                                        <option value="function">功能</option>
                                        <option value="integration">集成</option>
                                        <option value="e2e">E2E</option>
                                        <option value="regression">回归</option>
                                    </select>
                                </label>
                                <label className="flex flex-1 min-w-[200px] items-center gap-2">
                                    <span className="text-sm text-slate-600">平台</span>
                                    <input
                                        type="text"
                                        value={llmPlatforms}
                                        onChange={(e) => setLlmPlatforms(e.target.value)}
                                        placeholder="如：抖音,淘宝,京东（逗号分隔）"
                                        className="input-base flex-1 py-1.5 text-sm"
                                    />
                                </label>
                                <label className="flex flex-1 min-w-[240px] items-center gap-2">
                                    <span className="text-sm text-slate-600">归属契约</span>
                                    <select
                                        value={llmContractId}
                                        onChange={(e) => setLlmContractId(e.target.value)}
                                        className="input-base flex-1 py-1.5 text-sm"
                                    >
                                        <option value="">不关联</option>
                                        {contracts.map((contract) => (
                                            <option key={contract.id} value={contract.id}>
                                                {contract.code} [{contract.level}] {contract.title}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            </div>
                        </div>
                        <div className="flex gap-3">
                            <button
                                type="button"
                                onClick={handleLlmGenerate}
                                disabled={generating}
                                className="btn-primary disabled:opacity-50"
                            >
                                {generating ? '生成中...' : '开始生成'}
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setLlmOpen(false);
                                    setLlmContent('');
                                    setLlmContractId('');
                                    richEditorRef.current?.clear();
                                }}
                                className="btn-secondary"
                            >
                                收起
                            </button>
                        </div>
                    </div>
                )}
                <button
                    type="button"
                    onClick={() => {
                        setPasteContent('');
                        setPasteOpen(true);
                    }}
                    className="btn-primary flex items-center gap-2"
                >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                    </svg>
                    Cursor 导入
                </button>
                <button type="button" onClick={handleExportExcel} className="btn-secondary">
                    导出 Excel
                </button>
                {selectedIds.size > 0 && (
                    <>
                        <button
                            type="button"
                            onClick={handleRunSelected}
                            className="rounded-lg bg-green-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-green-700"
                        >
                            执行测试 ({selectedIds.size})
                        </button>
                        <button
                            type="button"
                            onClick={handleBatchDelete}
                            disabled={batchDeleting}
                            className="rounded-lg bg-red-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
                        >
                            {batchDeleting ? '删除中...' : `批量删除 (${selectedIds.size})`}
                        </button>
                    </>
                )}
            </div>

            {pasteOpen && (
                <div className="card mb-6 p-6">
                    <h2 className="mb-4 text-lg font-semibold text-slate-900">
                        粘贴 Cursor /test-case 输出
                    </h2>
                    <textarea
                        value={pasteContent}
                        onChange={(e) => setPasteContent(e.target.value)}
                        className="input-base mb-4 font-mono text-sm"
                        rows={12}
                        placeholder="支持 Markdown 表格或 JSON 数组格式"
                    />
                    <div className="flex gap-3">
                        <button
                            type="button"
                            onClick={handleImport}
                            disabled={importing}
                            className="btn-primary disabled:opacity-50"
                        >
                            {importing ? '导入中...' : '导入入库'}
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setPasteOpen(false);
                                setPasteContent('');
                            }}
                            className="btn-secondary"
                        >
                            取消
                        </button>
                    </div>
                </div>
            )}

            {loading ? (
                <div className="bg-white rounded-xl shadow-sm border border-slate-200 flex items-center justify-center p-12">
                    <span className="text-slate-500">加载中...</span>
                </div>
            ) : filteredList.length === 0 && !hasFilter ? (
                <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-12 text-center text-slate-500">
                    暂无用例。点击「AI 生成用例」或「Cursor 导入」添加测试用例。
                </div>
            ) : (
                <CaseTable
                    filteredList={filteredList}
                    pageSize={PAGE_SIZE}
                    currentPage={currentPage}
                    setCurrentPage={setCurrentPage}
                    selectedIds={selectedIds}
                    setSelectedIds={setSelectedIds}
                    expandedCaseId={expandedCaseId}
                    setExpandedCaseId={setExpandedCaseId}
                    platformFilter={platformFilter}
                    setPlatformFilter={setPlatformFilter}
                    moduleFilter={moduleFilter}
                    setModuleFilter={setModuleFilter}
                    caseTypeFilter={caseTypeFilter}
                    setCaseTypeFilter={setCaseTypeFilter}
                    contractFilter={contractFilter}
                    setContractFilter={setContractFilter}
                    platformNotes={platformNotes}
                    modules={modules}
                    caseTypes={caseTypes}
                    contracts={contracts}
                    hasFilter={!!(moduleFilter || caseTypeFilter || platformFilter || contractFilter)}
                    formatDate={formatDate}
                    handleDelete={handleDelete}
                    handleContractChange={handleContractChange}
                />
            )}
        </div>
    );
}

/* ─── 用例表格组件（HTML table，与 /test-runs 风格统一） ─── */

function CaseTable({
    filteredList,
    pageSize,
    currentPage,
    setCurrentPage,
    selectedIds,
    setSelectedIds,
    expandedCaseId,
    setExpandedCaseId,
    platformFilter,
    setPlatformFilter,
    moduleFilter,
    setModuleFilter,
    caseTypeFilter,
    setCaseTypeFilter,
    contractFilter,
    setContractFilter,
    platformNotes,
    modules,
    caseTypes,
    contracts,
    hasFilter,
    formatDate,
    handleDelete,
    handleContractChange,
}: {
    filteredList: TestCase[];
    pageSize: number;
    currentPage: number;
    setCurrentPage: (v: number | ((p: number) => number)) => void;
    selectedIds: Set<string>;
    setSelectedIds: React.Dispatch<React.SetStateAction<Set<string>>>;
    expandedCaseId: string | null;
    setExpandedCaseId: React.Dispatch<React.SetStateAction<string | null>>;
    platformFilter: string;
    setPlatformFilter: (v: string) => void;
    moduleFilter: string;
    setModuleFilter: (v: string) => void;
    caseTypeFilter: string;
    setCaseTypeFilter: (v: string) => void;
    contractFilter: string;
    setContractFilter: (v: string) => void;
    platformNotes: string[];
    modules: string[];
    caseTypes: string[];
    contracts: QualityContractRef[];
    hasFilter: boolean;
    formatDate: (iso: string) => string;
    handleDelete: (id: string) => void;
    handleContractChange: (id: string, qualityContractId: string) => void;
}) {
    const totalPages = Math.ceil(filteredList.length / pageSize) || 1;
    const start = (currentPage - 1) * pageSize;
    const pageList = filteredList.slice(start, start + pageSize);
    const pageIds = pageList.map((c) => c.id);
    const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));

    const COL_COUNT = 10;

    const platformOptions: FilterOption[] = [
        { value: '', label: '全部' },
        ...platformNotes.map((p) => ({ value: p, label: p })),
    ];
    const moduleOptions: FilterOption[] = [
        { value: '', label: '全部' },
        ...modules.map((m) => ({ value: m, label: m })),
    ];
    const caseTypeOptions: FilterOption[] = [
        { value: '', label: '全部' },
        ...caseTypes.map((t) => ({ value: t, label: t })),
    ];
    const contractOptions: FilterOption[] = [
        { value: '', label: '全部' },
        ...contracts.map((contract) => ({
            value: contract.id,
            label: `${contract.code} ${contract.title}`,
        })),
    ];

    return (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
            {hasFilter && (
                <div className="flex items-center gap-2 px-4 py-2 bg-blue-50 border-b border-blue-100 text-xs text-blue-700">
                    <span>已筛选</span>
                    <button
                        type="button"
                        onClick={() => { setPlatformFilter(''); setModuleFilter(''); setCaseTypeFilter(''); setContractFilter(''); }}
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
                            <th className="p-3 w-10">
                                <input
                                    type="checkbox"
                                    checked={allPageSelected}
                                    onChange={() => {
                                        setSelectedIds((prev) => {
                                            const next = new Set(prev);
                                            if (allPageSelected) pageIds.forEach((id) => next.delete(id));
                                            else pageIds.forEach((id) => next.add(id));
                                            return next;
                                        });
                                    }}
                                    className="h-4 w-4 rounded border-slate-300"
                                    title="全选/取消本页"
                                />
                            </th>
                            <th className="p-3 text-left">
                                <HeaderFilter
                                    label="平台"
                                    options={platformOptions}
                                    value={platformFilter}
                                    onChange={setPlatformFilter}
                                />
                            </th>
                            <th className="p-3 text-left">
                                <HeaderFilter
                                    label="模块"
                                    options={moduleOptions}
                                    value={moduleFilter}
                                    onChange={setModuleFilter}
                                />
                            </th>
                            <th className="p-3 text-left font-medium text-slate-600">用例ID</th>
                            <th className="p-3 text-left font-medium text-slate-600">标题</th>
                            <th className="p-3 text-left font-medium text-slate-600">优先级</th>
                            <th className="p-3 text-left">
                                <HeaderFilter
                                    label="用例类型"
                                    options={caseTypeOptions}
                                    value={caseTypeFilter}
                                    onChange={setCaseTypeFilter}
                                />
                            </th>
                            <th className="p-3 text-left">
                                <HeaderFilter
                                    label="质量契约"
                                    options={contractOptions}
                                    value={contractFilter}
                                    onChange={setContractFilter}
                                />
                            </th>
                            <th className="p-3 text-left font-medium text-slate-600">创建时间</th>
                            <th className="p-3 text-left font-medium text-slate-600">操作</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filteredList.length === 0 ? (
                            <tr>
                                <td colSpan={COL_COUNT} className="p-8 text-center text-slate-500">
                                    没有匹配的用例
                                </td>
                            </tr>
                        ) : (
                            pageList.map((row) => (
                                <CaseRow
                                    key={row.id}
                                    row={row}
                                    colCount={COL_COUNT}
                                    selected={selectedIds.has(row.id)}
                                    expanded={expandedCaseId === row.id}
                                    onToggleSelect={(checked) => {
                                        setSelectedIds((prev) => {
                                            const next = new Set(prev);
                                            if (checked) next.add(row.id);
                                            else next.delete(row.id);
                                            return next;
                                        });
                                    }}
                                    onToggleExpand={() =>
                                        setExpandedCaseId((id) => (id === row.id ? null : row.id))
                                    }
                                    onDelete={() => handleDelete(row.id)}
                                    contracts={contracts}
                                    onContractChange={(qualityContractId) =>
                                        handleContractChange(row.id, qualityContractId)
                                    }
                                    formatDate={formatDate}
                                />
                            ))
                        )}
                    </tbody>
                </table>
            </div>

            {/* 分页 */}
            {totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
                    <span>
                        第 {start + 1}-{Math.min(start + pageSize, filteredList.length)} 条，共 {filteredList.length} 条
                    </span>
                    <div className="flex items-center gap-1">
                        <button
                            type="button"
                            disabled={currentPage <= 1}
                            onClick={() => setCurrentPage((p: number) => p - 1)}
                            className="px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                            上一页
                        </button>
                        <span className="px-3 text-slate-600">
                            {currentPage} / {totalPages}
                        </span>
                        <button
                            type="button"
                            disabled={currentPage >= totalPages}
                            onClick={() => setCurrentPage((p: number) => p + 1)}
                            className="px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                            下一页
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

/** 单行 + 展开详情 */
function CaseRow({
    row,
    colCount,
    selected,
    expanded,
    onToggleSelect,
    onToggleExpand,
    onDelete,
    contracts,
    onContractChange,
    formatDate,
}: {
    row: TestCase;
    colCount: number;
    selected: boolean;
    expanded: boolean;
    onToggleSelect: (checked: boolean) => void;
    onToggleExpand: () => void;
    onDelete: () => void;
    contracts: QualityContractRef[];
    onContractChange: (qualityContractId: string) => void;
    formatDate: (iso: string) => string;
}) {
    const priorityColor: Record<string, string> = {
        P0: 'bg-red-100 text-red-700',
        P1: 'bg-orange-100 text-orange-700',
        P2: 'bg-blue-100 text-blue-700',
        P3: 'bg-slate-100 text-slate-600',
    };

    return (
        <>
            <tr className="border-t border-slate-100 hover:bg-slate-50">
                <td className="p-3">
                    <input
                        type="checkbox"
                        checked={selected}
                        onChange={(e) => onToggleSelect(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300"
                    />
                </td>
                <td className="p-3">
                    {row.platformNote ? (
                        <span className="px-2 py-1 rounded text-xs font-medium bg-indigo-100 text-indigo-700">
                            {row.platformNote}
                        </span>
                    ) : (
                        <span className="text-slate-300">—</span>
                    )}
                </td>
                <td className="p-3 text-slate-600 whitespace-nowrap">{row.module || '—'}</td>
                <td className="p-3 font-mono text-slate-700 whitespace-nowrap">{row.caseId}</td>
                <td className="p-3 text-slate-800 max-w-xs truncate" title={row.title}>{row.title}</td>
                <td className="p-3">
                    <span className={`px-2 py-1 rounded text-xs font-medium ${priorityColor[row.priority] || 'bg-slate-100 text-slate-600'}`}>
                        {row.priority}
                    </span>
                </td>
                <td className="p-3">
                    <span className="px-2 py-1 bg-blue-50 text-blue-700 rounded text-xs">{row.caseType}</span>
                </td>
                <td className="p-3 text-slate-600">
                    {row.qualityContract ? (
                        <div className="max-w-[220px]">
                            <div className="font-mono text-xs text-indigo-700">
                                {row.qualityContract.code}
                            </div>
                            <div className="truncate text-xs" title={row.qualityContract.title}>
                                {row.qualityContract.title}
                            </div>
                        </div>
                    ) : (
                        <span className="text-slate-300">—</span>
                    )}
                </td>
                <td className="p-3 text-slate-500 whitespace-nowrap">{formatDate(row.createdAt)}</td>
                <td className="p-3">
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onToggleExpand}
                            className="text-blue-600 hover:underline text-xs"
                        >
                            {expanded ? '收起' : '查看'}
                        </button>
                        <button
                            type="button"
                            onClick={onDelete}
                            className="text-xs text-rose-600 hover:underline"
                        >
                            删除
                        </button>
                    </div>
                </td>
            </tr>
            {expanded && (
                <tr>
                    <td colSpan={colCount} className="bg-slate-50 border-t border-slate-200 px-6 py-4 text-sm">
                        <div className="space-y-3">
                            <div>
                                <div className="mb-1 font-medium text-slate-600">归属质量契约</div>
                                <select
                                    value={row.qualityContractId || ''}
                                    onChange={(e) => onContractChange(e.target.value)}
                                    className="input-base max-w-xl py-1.5 text-sm"
                                >
                                    <option value="">未关联</option>
                                    {contracts.map((contract) => (
                                        <option key={contract.id} value={contract.id}>
                                            {contract.code} [{contract.level}] {contract.title}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            {row.precondition && (
                                <div>
                                    <div className="mb-1 font-medium text-slate-600">前置条件</div>
                                    <div className="whitespace-pre-wrap break-all text-slate-700">{row.precondition}</div>
                                </div>
                            )}
                            {row.steps && (
                                <div>
                                    <div className="mb-1 font-medium text-slate-600">测试步骤</div>
                                    <div className="whitespace-pre-wrap break-all text-slate-700">{row.steps}</div>
                                </div>
                            )}
                            {row.testData && (
                                <div>
                                    <div className="mb-1 font-medium text-slate-600">测试数据</div>
                                    <div className="whitespace-pre-wrap break-all text-slate-700">{row.testData}</div>
                                </div>
                            )}
                            {row.expectedResult && (
                                <div>
                                    <div className="mb-1 font-medium text-slate-600">预期结果</div>
                                    <div className="whitespace-pre-wrap break-all text-slate-700">{row.expectedResult}</div>
                                </div>
                            )}
                        </div>
                    </td>
                </tr>
            )}
        </>
    );
}
