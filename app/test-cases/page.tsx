'use client';

/**
 * 智能生成测试用例：调用 LLM 生成 / 从 Cursor 粘贴导入入库，支持模块筛选
 */
import { useEffect, useState } from 'react';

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
    createdAt: string;
};

export default function TestCasesPage() {
    const [list, setList] = useState<TestCase[]>([]);
    const [loading, setLoading] = useState(true);
    const [moduleFilter, setModuleFilter] = useState('');
    const [modules, setModules] = useState<string[]>([]);
    const [pasteOpen, setPasteOpen] = useState(false);
    const [pasteContent, setPasteContent] = useState('');
    const [importing, setImporting] = useState(false);

    // LLM 生成（接入 /test-case 规范）
    const [llmOpen, setLlmOpen] = useState(false);
    const [llmInputType, setLlmInputType] = useState<'confluence' | 'image' | 'description'>('confluence');
    const [llmContent, setLlmContent] = useState('');
    const [llmImageFile, setLlmImageFile] = useState<File | null>(null);
    const [llmScope, setLlmScope] = useState('');
    const [llmPlatforms, setLlmPlatforms] = useState('');
    const [generating, setGenerating] = useState(false);

    const PAGE_SIZE = 20;
    const [currentPage, setCurrentPage] = useState(1);
    const [collapsedModules, setCollapsedModules] = useState<Set<string>>(new Set());
    const [expandedCaseId, setExpandedCaseId] = useState<string | null>(null);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [batchDeleting, setBatchDeleting] = useState(false);

    const loadList = () => {
        const url = moduleFilter
            ? `/api/test-cases?module=${encodeURIComponent(moduleFilter)}`
            : '/api/test-cases';
        return fetch(url)
            .then((res) => res.json())
            .then((data) => {
                const arr = Array.isArray(data) ? data : [];
                setList(arr);
                if (!moduleFilter) {
                    const mods = Array.from(new Set(arr.map((c: TestCase) => c.module).filter(Boolean))).sort();
                    setModules(mods);
                }
            })
            .catch(() => setList([]));
    };

    useEffect(() => {
        loadList().finally(() => setLoading(false));
    }, [moduleFilter]);

    useEffect(() => {
        const maxPage = Math.ceil(list.length / PAGE_SIZE) || 1;
        if (currentPage > maxPage) setCurrentPage(1);
    }, [list.length, currentPage]);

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

    const handleDeleteByModule = async (moduleName: string) => {
        const count = list.filter((c) => (c.module || '未分类') === moduleName).length;
        if (!confirm(`确定删除模块「${moduleName}」下的全部 ${count} 条用例？`)) return;
        setBatchDeleting(true);
        try {
            const res = await fetch('/api/test-cases/batch-delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ module: moduleName }),
            });
            const data = await res.json();
            if (!res.ok) {
                alert(data.error || '删除失败');
                return;
            }
            setSelectedIds(new Set());
            loadList();
            alert(`已删除 ${data.count ?? 0} 条用例`);
        } catch (e) {
            alert('删除失败：' + String(e));
        } finally {
            setBatchDeleting(false);
        }
    };

    const handleExportExcel = () => {
        const url = moduleFilter
            ? `/api/test-cases/export?module=${encodeURIComponent(moduleFilter)}`
            : '/api/test-cases/export';
        const a = document.createElement('a');
        a.href = url;
        a.download = `测试用例${moduleFilter ? `-${moduleFilter}` : ''}.xlsx`;
        a.click();
    };

    const handleLlmGenerate = async () => {
        let content = '';
        if (llmInputType === 'confluence') {
            content = llmContent.trim();
            if (!content) {
                alert('请输入 Confluence 链接');
                return;
            }
        } else if (llmInputType === 'image') {
            if (!llmImageFile) {
                alert('请选择图片');
                return;
            }
            content = await new Promise<string>((resolve, reject) => {
                const r = new FileReader();
                r.onload = () => resolve(r.result as string);
                r.onerror = reject;
                r.readAsDataURL(llmImageFile);
            });
        } else {
            content = llmContent.trim();
            if (!content) {
                alert('请输入功能描述');
                return;
            }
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
            options.needRequirementAnalysis = llmInputType === 'confluence' || llmInputType === 'image';

            const res = await fetch('/api/test-cases/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ inputType: llmInputType, content, options }),
            });
            const data = await res.json();
            if (!res.ok) {
                const msg = [data.error, data.detail].filter(Boolean).join('\n') || '生成失败';
                alert(msg);
                return;
            }
            setLlmContent('');
            setLlmImageFile(null);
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
                <p className="mt-1 text-slate-600">
                    调用 LLM 生成导入 / 从 Cursor 粘贴导入，支持模块筛选
                </p>
            </div>

            {/* 调用 LLM 生成导入 / 从 Cursor 粘贴导入 并列 */}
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
                        调用 LLM 生成导入
                    </button>
                ) : (
                    <div className="card w-full basis-full p-6">
                        <h2 className="mb-4 text-lg font-semibold text-slate-900">调用 LLM 生成导入</h2>
                        <p className="mb-4 text-sm text-slate-600">
                            按 /test-case 规范与 case_rule.mdc 生成稿定商品测试用例，输入 Confluence 链接、图片或功能描述，点击开始生成即可导入
                        </p>
                        <div className="mb-4 flex flex-wrap gap-3">
                            {(['confluence', 'image', 'description'] as const).map((t) => (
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
                                        {t === 'image' && '图片'}
                                        {t === 'description' && '功能描述'}
                                    </span>
                                </label>
                            ))}
                        </div>
                        {llmInputType === 'image' ? (
                            <div className="mb-4">
                                <input
                                    type="file"
                                    accept="image/*"
                                    onChange={(e) => setLlmImageFile(e.target.files?.[0] ?? null)}
                                    className="text-sm text-slate-600"
                                />
                                {llmImageFile && (
                                    <span className="ml-2 text-slate-500">{llmImageFile.name}</span>
                                )}
                            </div>
                        ) : null}
                        {(llmInputType === 'confluence' || llmInputType === 'description') && (
                            <textarea
                                value={llmContent}
                                onChange={(e) => setLlmContent(e.target.value)}
                                className="input-base mb-4 font-mono text-sm"
                                rows={llmInputType === 'confluence' ? 2 : 6}
                                placeholder={
                                    llmInputType === 'confluence'
                                        ? '如：https://doc.huanleguang.com/pages/viewpage.action?pageId=498440014'
                                        : '描述要测试的功能模块、场景、平台等'
                                }
                            />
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
                                    setLlmImageFile(null);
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
                    从 Cursor 粘贴导入
                </button>
                <label className="flex items-center gap-2">
                    <span className="text-sm font-medium text-slate-700">模块筛选</span>
                    <select
                        value={moduleFilter}
                        onChange={(e) => setModuleFilter(e.target.value)}
                        className="input-base w-auto min-w-[140px]"
                    >
                        <option value="">全部</option>
                        {modules.map((m) => (
                            <option key={m} value={m}>
                                {m}
                            </option>
                        ))}
                    </select>
                </label>
                <button type="button" onClick={handleExportExcel} className="btn-secondary">
                    导出 Excel
                </button>
                {selectedIds.size > 0 && (
                    <button
                        type="button"
                        onClick={handleBatchDelete}
                        disabled={batchDeleting}
                        className="rounded-lg bg-red-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
                    >
                        {batchDeleting ? '删除中...' : `批量删除 (${selectedIds.size})`}
                    </button>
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
                <div className="card flex items-center justify-center p-12">
                    <span className="text-slate-500">加载中...</span>
                </div>
            ) : list.length === 0 ? (
                <div className="card p-12 text-center text-slate-500">
                    暂无用例。在 Cursor 用 /test-case 生成后，点击「从 Cursor 粘贴导入」导入。
                </div>
            ) : (
                <>
                    {/* 按模块分组 + 分页 */}
                    {(() => {
                        const totalPages = Math.ceil(list.length / PAGE_SIZE) || 1;
                        const start = (currentPage - 1) * PAGE_SIZE;
                        const pageList = list.slice(start, start + PAGE_SIZE);
                        const byModule = pageList.reduce<Record<string, TestCase[]>>((acc, c) => {
                            const m = c.module || '未分类';
                            if (!acc[m]) acc[m] = [];
                            acc[m].push(c);
                            return acc;
                        }, {});
                        const moduleOrder = Array.from(new Set(pageList.map((c) => c.module || '未分类')));

                        return (
                            <div className="space-y-4">
                                {moduleOrder.map((moduleName) => {
                                    const cases = byModule[moduleName] || [];
                                    const isExpanded = !collapsedModules.has(moduleName);
                                    const caseIds = cases.map((c) => c.id);
                                    const allSelected = caseIds.length > 0 && caseIds.every((id) => selectedIds.has(id));
                                    return (
                                        <div key={moduleName} className="card overflow-hidden">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setCollapsedModules((prev) => {
                                                        const next = new Set(prev);
                                                        if (next.has(moduleName)) next.delete(moduleName);
                                                        else next.add(moduleName);
                                                        return next;
                                                    });
                                                }}
                                                title={isExpanded ? '点击收起' : '点击展开'}
                                                className="flex w-full items-center justify-between border-b border-slate-200 bg-slate-50/80 px-4 py-3 text-left hover:bg-slate-100/80"
                                            >
                                                <span className="font-medium text-slate-800">{moduleName}</span>
                                                <span className="flex items-center gap-2 text-sm text-slate-500">
                                                    <label
                                                        className="flex cursor-pointer items-center gap-1"
                                                        onClick={(e) => e.stopPropagation()}
                                                    >
                                                        <input
                                                            type="checkbox"
                                                            checked={allSelected}
                                                            onChange={() => {
                                                                setSelectedIds((prev) => {
                                                                    const next = new Set(prev);
                                                                    if (allSelected) caseIds.forEach((id) => next.delete(id));
                                                                    else caseIds.forEach((id) => next.add(id));
                                                                    return next;
                                                                });
                                                            }}
                                                            className="h-4 w-4 rounded border-slate-300 text-primary-600"
                                                        />
                                                        <span>全选</span>
                                                    </label>
                                                    <span>{cases.length} 条</span>
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleDeleteByModule(moduleName);
                                                        }}
                                                        disabled={batchDeleting}
                                                        className="rounded px-2 py-0.5 text-red-600 hover:bg-red-50 disabled:opacity-50"
                                                        title="删除该模块下全部用例"
                                                    >
                                                        按模块删除
                                                    </button>
                                                    <svg
                                                        className={`h-4 w-4 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                                                        fill="none"
                                                        stroke="currentColor"
                                                        viewBox="0 0 24 24"
                                                    >
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                                    </svg>
                                                </span>
                                            </button>
                                            {isExpanded && (
                                                <div className="divide-y divide-slate-100">
                                                    {cases.map((row) => (
                                                        <div key={row.id} className="transition-colors hover:bg-slate-50/50">
                                                            <div className="flex flex-wrap items-center gap-2 px-4 py-3">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={selectedIds.has(row.id)}
                                                                    onChange={(e) => {
                                                                        setSelectedIds((prev) => {
                                                                            const next = new Set(prev);
                                                                            if (e.target.checked) next.add(row.id);
                                                                            else next.delete(row.id);
                                                                            return next;
                                                                        });
                                                                    }}
                                                                    className="h-4 w-4 rounded border-slate-300 text-primary-600"
                                                                />
                                                                <span className="font-mono text-sm text-slate-600">{row.caseId}</span>
                                                                <span className="badge-primary">{row.priority}</span>
                                                                <span className="text-slate-500">{row.caseType}</span>
                                                                <span className="min-w-0 flex-1 break-words text-slate-800">{row.title}</span>
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setExpandedCaseId((id) => (id === row.id ? null : row.id))
                                                                    }
                                                                    className="text-primary-600 hover:underline"
                                                                >
                                                                    {expandedCaseId === row.id ? '收起' : '查看'}
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleDelete(row.id)}
                                                                    className="text-red-600 hover:underline"
                                                                >
                                                                    删除
                                                                </button>
                                                            </div>
                                                            {expandedCaseId === row.id && (
                                                                <div className="border-t border-slate-100 bg-slate-50/50 px-4 py-3 text-sm">
                                                                    <div className="grid gap-3 sm:grid-cols-2">
                                                                        {row.precondition && (
                                                                            <div>
                                                                                <span className="font-medium text-slate-600">前置条件：</span>
                                                                                <span className="text-slate-700">{row.precondition}</span>
                                                                            </div>
                                                                        )}
                                                                        {row.steps && (
                                                                            <div className="sm:col-span-2">
                                                                                <span className="font-medium text-slate-600">测试步骤：</span>
                                                                                <pre className="mt-1 whitespace-pre-wrap text-slate-700">{row.steps}</pre>
                                                                            </div>
                                                                        )}
                                                                        {row.testData && (
                                                                            <div>
                                                                                <span className="font-medium text-slate-600">测试数据：</span>
                                                                                <span className="text-slate-700">{row.testData}</span>
                                                                            </div>
                                                                        )}
                                                                        {row.expectedResult && (
                                                                            <div>
                                                                                <span className="font-medium text-slate-600">预期结果：</span>
                                                                                <span className="text-slate-700">{row.expectedResult}</span>
                                                                            </div>
                                                                        )}
                                                                        {row.platformNote && (
                                                                            <div>
                                                                                <span className="font-medium text-slate-600">平台标注：</span>
                                                                                <span className="text-slate-700">{row.platformNote}</span>
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}

                                {/* 分页 */}
                                {totalPages > 1 && (
                                    <div className="flex items-center justify-between border-t border-slate-200 pt-4">
                                        <span className="text-sm text-slate-500">
                                            第 {start + 1}-{Math.min(start + PAGE_SIZE, list.length)} 条，共 {list.length} 条
                                        </span>
                                        <div className="flex gap-2">
                                            <button
                                                type="button"
                                                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                                disabled={currentPage <= 1}
                                                className="btn-secondary disabled:opacity-50"
                                            >
                                                上一页
                                            </button>
                                            <span className="flex items-center px-3 text-sm text-slate-600">
                                                {currentPage} / {totalPages}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                                disabled={currentPage >= totalPages}
                                                className="btn-secondary disabled:opacity-50"
                                            >
                                                下一页
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })()}
                </>
            )}
        </div>
    );
}
