'use client';

/**
 * 规则知识库：支持 CRUD、钉钉表格导入、图文内容录入与预览
 */
import { ChangeEvent, ClipboardEvent, FormEvent, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { HeaderFilter } from '@/components/header-filter';
import {
    createImportedRuleDraft,
    extractImageUrls,
    isExistingRuleLike,
    type ImportedRuleDraft,
} from '@/lib/rule-import';
import { RULE_TYPE_TABS } from '@/lib/rule-type-tabs';

const PLATFORMS = ['淘宝', '天猫', '抖音', '小红书', '京东', '微信小店', '拼多多', '快手', '未分类'];
const IMPORT_ACCEPT = '.json,.csv,.xlsx,.xls';
const PAGE_SIZE = 20;
const platformFilterOptions = [{ value: '', label: '全部' }, ...PLATFORMS.map((item) => ({ value: item, label: item }))];
const RULE_KNOWLEDGE_TYPE_OPTIONS = ['订购相关', '平台规则', '权益方面', '软件规则'];
const PROBLEM_KNOWLEDGE_TYPE_OPTIONS = ['产品规则', '平台规则', '接口限制'];

type RuleFormState = {
    platform: string;
    functionName: string;
    failureMessage: string;
    failureReason: string;
    solution: string;
    remark: string;
    problemForm: string;
    affectedInfo: string;
    problemDescription: string;
    knowledgeType: string[];
    cause: string;
    problemImageText: string;
    imageText: string;
};

function readImageFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => reject(reader.error || new Error('图片读取失败'));
        reader.readAsDataURL(file);
    });
}

type Rule = {
    id: string;
    code: string;
    content: string;
    title: string;
    platform: string;
    ruleType: string;
    scenarios: string | null;
    type: string;
    functionName: string;
    failureMessage: string;
    affectedInfo: string;
    problemForm: string;
    problemDescription: string;
    problemImageUrls: string[];
    knowledgeType: string;
    cause: string;
    failureReason: string;
    imageUrls: string[];
    solution: string;
    remark: string;
    createdAt: string;
    updatedAt: string;
};

type RuleListResponse = {
    items: Rule[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
};

function summarizeCellText(value: string, maxLength = 48): string {
    const normalized = value.replace(/\s+/g, ' ').trim();
    if (!normalized) {
        return '-';
    }

    if (normalized.length <= maxLength) {
        return normalized;
    }

    return `${normalized.slice(0, maxLength)}...`;
}

function removeSourceSection(content: string): string {
    return content.replace(/\n##\s*来源[\s\S]*$/m, '').trim();
}

function removeImageSections(content: string): string {
    const lines = content.split('\n');
    const output: string[] = [];
    let skipImageSection = false;

    for (const line of lines) {
        const headingMatch = line.match(/^###\s*(.+)$/);

        if (headingMatch) {
            const heading = headingMatch[1].trim();
            skipImageSection = heading.includes('贴图');

            if (!skipImageSection) {
                output.push(line);
            }
            continue;
        }

        if (/^##\s+/.test(line)) {
            skipImageSection = false;
            output.push(line);
            continue;
        }

        if (skipImageSection || /^!\[/.test(line.trim())) {
            continue;
        }

        output.push(line);
    }

    return output.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function buildDrawerContent(content: string): string {
    return removeImageSections(removeSourceSection(content))
        .replace(/^##\s*表格原始字段\s*$/gm, '')
        .replace(/^\s*-\s*\*\*工作表\*\*：.*$/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function formatDrawerTitle(title: string): string {
    return title.replace(/^工作表：\s*/, '').trim();
}

function createEmptyFormState(): RuleFormState {
    return {
        platform: PLATFORMS[0],
        functionName: '',
        failureMessage: '',
        failureReason: '',
        solution: '',
        remark: '',
        problemForm: '',
        affectedInfo: '',
        problemDescription: '',
        knowledgeType: [],
        cause: '',
        problemImageText: '',
        imageText: '',
    };
}

function parseKnowledgeTypeValue(value: string): string[] {
    return Array.from(
        new Set(
            value
                .split(/[、,，/\n]/)
                .map((item) => item.trim())
                .filter(Boolean)
        )
    );
}

function formatKnowledgeTypeValue(values: string[]): string {
    return values.filter(Boolean).join('、');
}

function formatRuleTitle(type: string, platform: string, functionName: string): string {
    const normalizedType = type === '失败报错' ? '【失败报错】' : type;
    const pieces = [`${normalizedType}`];

    if (platform) {
        pieces.push(`平台：${platform}`);
    }
    if (functionName) {
        pieces.push(`功能：${functionName}`);
    }

    return pieces.join(' / ');
}

function joinImageText(urls: string[]): string {
    return urls.filter(Boolean).join('\n');
}

function parseImageText(value: string): string {
    return value
        .split('\n')
        .map((item) => item.trim())
        .filter(Boolean)
        .join('\n');
}

function mergeImageText(...values: string[]): string {
    return Array.from(
        new Set(
            values
                .flatMap((value) =>
                    value
                        .split('\n')
                        .map((item) => item.trim())
                        .filter(Boolean)
                )
        )
    ).join('\n');
}

function getVisiblePages(currentPage: number, pageCount: number): number[] {
    if (pageCount <= 0) {
        return [];
    }

    const start = Math.max(1, currentPage - 2);
    const end = Math.min(pageCount, start + 4);
    const adjustedStart = Math.max(1, end - 4);

    return Array.from({ length: end - adjustedStart + 1 }, (_, index) => adjustedStart + index);
}

function MultiSelectDropdown({
    options,
    value,
    placeholder,
    onChange,
}: {
    options: string[];
    value: string[];
    placeholder?: string;
    onChange: (nextValue: string[]) => void;
}) {
    const [open, setOpen] = useState(false);
    const containerRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (!open) {
            return;
        }

        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setOpen(false);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [open]);

    const displayText = value.length > 0 ? formatKnowledgeTypeValue(value) : placeholder || '请选择';

    return (
        <div ref={containerRef} className="relative mt-1.5">
            <button
                type="button"
                onClick={() => setOpen((current) => !current)}
                className={`input-base flex w-full items-center justify-between gap-3 text-left ${
                    value.length > 0 ? 'text-slate-700' : 'text-slate-400'
                }`}
            >
                <span className="truncate">{displayText}</span>
                <svg
                    className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden
                >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
            </button>
            {open && (
                <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 shadow-lg">
                    {options.map((option) => {
                        const checked = value.includes(option);
                        return (
                            <label
                                key={option}
                                className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${
                                    checked ? 'bg-indigo-50 text-indigo-700' : 'text-slate-700 hover:bg-slate-50'
                                }`}
                            >
                                <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                        onChange(
                                            checked ? value.filter((item) => item !== option) : [...value, option]
                                        )
                                    }
                                    className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                />
                                <span>{option}</span>
                            </label>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

function RuleMarkdownContent({ content }: { content: string }) {
    return (
        <div className="mt-1.5 rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-sm leading-6 text-slate-700">
                <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={{
                        h1: ({ node: _node, ...props }) => <h1 {...props} className="mb-3 mt-4 text-xl font-semibold text-slate-900" />,
                        h2: ({ node: _node, ...props }) => <h2 {...props} className="mb-3 mt-4 text-lg font-semibold text-slate-900" />,
                        h3: ({ node: _node, ...props }) => <h3 {...props} className="mb-2 mt-4 text-base font-semibold text-slate-900" />,
                        p: ({ node: _node, ...props }) => <p {...props} className="my-2 whitespace-pre-wrap break-words" />,
                        ul: ({ node: _node, ...props }) => <ul {...props} className="my-2 list-disc space-y-1 pl-5" />,
                        ol: ({ node: _node, ...props }) => <ol {...props} className="my-2 list-decimal space-y-1 pl-5" />,
                        li: ({ node: _node, ...props }) => <li {...props} className="break-words" />,
                        table: ({ node: _node, ...props }) => (
                            <div className="my-3 overflow-x-auto">
                                <table {...props} className="min-w-full border-collapse text-left text-sm" />
                            </div>
                        ),
                        th: ({ node: _node, ...props }) => (
                            <th {...props} className="border border-slate-200 bg-slate-50 px-3 py-2 font-semibold text-slate-800" />
                        ),
                        td: ({ node: _node, ...props }) => (
                            <td {...props} className="border border-slate-200 px-3 py-2 align-top" />
                        ),
                        blockquote: ({ node: _node, ...props }) => (
                            <blockquote {...props} className="my-3 border-l-4 border-slate-200 pl-4 text-slate-600" />
                        ),
                        a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
                        img: ({ node: _node, alt, ...props }) => (
                            // 详情区内直接渲染 Markdown 图片，下面的图片预览区用于统一放大查看。
                            <img {...props} alt={alt || '规则图片'} className="max-h-80 w-full object-contain" />
                        ),
                        code: ({ node: _node, className, children, ...props }) => (
                            <code
                                {...props}
                                className={`rounded bg-slate-100 px-1.5 py-0.5 text-[13px] text-slate-700 ${className || ''}`.trim()}
                            >
                                {children}
                            </code>
                        ),
                        pre: ({ node: _node, children, ...props }) => (
                            <pre
                                {...props}
                                className="overflow-x-auto rounded-lg bg-slate-900 px-4 py-3 text-sm text-slate-100"
                            >
                                {children}
                            </pre>
                        ),
                    }}
                >
                    {buildDrawerContent(content)}
                </ReactMarkdown>
            </div>
        </div>
    );
}

async function parseImportFile(file: File, sourceUrl: string): Promise<ImportedRuleDraft[]> {
    const extension = file.name.split('.').pop()?.toLowerCase();

    if (extension === 'json') {
        const parsed = JSON.parse(await file.text());
        if (!Array.isArray(parsed)) {
            throw new Error('JSON 文件必须是数组');
        }

        return parsed
            .map((item, index) => {
                if (isExistingRuleLike(item)) {
                    return item;
                }

                if (item && typeof item === 'object') {
                    return createImportedRuleDraft(item as Record<string, unknown>, index, sourceUrl);
                }

                return null;
            })
            .filter(Boolean) as ImportedRuleDraft[];
    }

    const XLSX = await import('xlsx');
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const firstSheetName = workbook.SheetNames[0];
    const firstSheet = workbook.Sheets[firstSheetName];

    if (!firstSheet) {
        throw new Error('未识别到表格内容');
    }

    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, {
        defval: '',
    });

    return rows
        .map((row, index) => createImportedRuleDraft(row, index, sourceUrl))
        .filter(Boolean) as ImportedRuleDraft[];
}

export default function RulesPage() {
    const [list, setList] = useState<Rule[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeTypeTab, setActiveTypeTab] = useState<string>(RULE_TYPE_TABS[0]);
    const [platformFilter, setPlatformFilter] = useState<string>('');
    const [functionFilter, setFunctionFilter] = useState<string>('');
    const [functionOptions, setFunctionOptions] = useState<string[]>([]);
    const [page, setPage] = useState(1);
    const [pageInput, setPageInput] = useState('1');
    const [total, setTotal] = useState(0);
    const [totalPages, setTotalPages] = useState(0);
    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState<Rule | null>(null);
    const [nextRuleCode, setNextRuleCode] = useState('');
    const [expandedRuleId, setExpandedRuleId] = useState<string | null>(null);
    const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
    const [importing, setImporting] = useState(false);
    const [onlineImporting, setOnlineImporting] = useState(false);
    const [showOnlineSyncForm, setShowOnlineSyncForm] = useState(false);
    const [importSourceUrl, setImportSourceUrl] = useState('');
    const [dingtalkCookie, setDingtalkCookie] = useState('');
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const [form, setForm] = useState<RuleFormState>(createEmptyFormState());

    const loadList = async (targetPage = page) => {
        const searchParams = new URLSearchParams({
            page: String(targetPage),
            pageSize: String(PAGE_SIZE),
        });

        if (activeTypeTab) {
            searchParams.set('type', activeTypeTab);
        }
        if (platformFilter) {
            searchParams.set('platform', platformFilter);
        }
        if (functionFilter) {
            searchParams.set('function', functionFilter);
        }

        try {
            const response = await fetch(`/api/rules?${searchParams.toString()}`);
            const data = (await response.json()) as Partial<RuleListResponse>;
            const nextItems = Array.isArray(data?.items) ? data.items : [];
            const nextTotal = typeof data?.total === 'number' ? data.total : 0;
            const nextTotalPages = typeof data?.totalPages === 'number' ? data.totalPages : 0;
            const nextPage = typeof data?.page === 'number' ? data.page : 1;

            setList(nextItems);
            setTotal(nextTotal);
            setTotalPages(nextTotalPages);

            if (nextPage !== targetPage) {
                setPage(nextPage);
            }
        } catch {
            setList([]);
            setTotal(0);
            setTotalPages(0);
        }
    };

    const loadFunctionOptions = async () => {
        const searchParams = new URLSearchParams();
        if (activeTypeTab) {
            searchParams.set('type', activeTypeTab);
        }
        if (platformFilter) {
            searchParams.set('platform', platformFilter);
        }

        try {
            const response = await fetch(`/api/rules/filter-options?${searchParams.toString()}`);
            const data = await response.json();
            setFunctionOptions(Array.isArray(data?.functions) ? data.functions : []);
        } catch {
            setFunctionOptions([]);
        }
    };

    const loadLastPage = async () => {
        await loadList(Number.MAX_SAFE_INTEGER);
    };

    const loadNextRuleCode = async () => {
        try {
            const response = await fetch('/api/rules/next-code');
            const data = await response.json();
            setNextRuleCode(typeof data?.nextCode === 'string' ? data.nextCode : '');
        } catch {
            setNextRuleCode('');
        }
    };

    useEffect(() => {
        setPage(1);
    }, [activeTypeTab, platformFilter, functionFilter]);

    useEffect(() => {
        setLoading(true);
        loadList().finally(() => setLoading(false));
    }, [activeTypeTab, platformFilter, functionFilter, page]);

    useEffect(() => {
        loadFunctionOptions();
    }, [activeTypeTab, platformFilter]);

    useEffect(() => {
        setPageInput(String(page));
    }, [page]);

    useEffect(() => {
        if (functionFilter && !functionOptions.includes(functionFilter)) {
            setFunctionFilter('');
        }
    }, [functionFilter, functionOptions]);

    useEffect(() => {
        if (formOpen && !editing) {
            resetForm();
        }
    }, [activeTypeTab]);

    const resetForm = () => {
        setForm(createEmptyFormState());
        setNextRuleCode('');
        setEditing(null);
        setFormOpen(false);
    };

    const handleImagePaste = async (event: ClipboardEvent<HTMLTextAreaElement>) => {
        const items = Array.from(event.clipboardData.items || []).filter((item) => item.type.startsWith('image/'));
        if (items.length === 0) {
            return;
        }

        event.preventDefault();

        try {
            const imageValues = await Promise.all(
                items
                    .map((item) => item.getAsFile())
                    .filter((file): file is File => Boolean(file))
                    .map((file) => readImageFileAsDataUrl(file))
            );

            if (imageValues.length > 0) {
                setForm((current) => ({
                    ...current,
                    imageText: mergeImageText(current.imageText, ...imageValues),
                }));
            }
        } catch (error) {
            alert(error instanceof Error ? error.message : '图片粘贴失败');
        }
    };

    const buildRulePayload = () => {
        const currentType = editing?.type || activeTypeTab;
        const row: Record<string, unknown> = {
            工作表: currentType,
            平台: form.platform.trim(),
            功能: form.functionName.trim(),
        };

        if (currentType === '失败报错') {
            row['失败报错'] = form.failureMessage.trim();
            row['失败原因'] = form.failureReason.trim();
            row['贴图'] = parseImageText(form.imageText);
            row['解决方式'] = form.solution.trim();
            row['备注'] = form.remark.trim();
        } else if (currentType === '【问题表现形式】相关知识点') {
            row['问题表现形式'] = form.problemForm.trim();
            row['被影响信息'] = form.affectedInfo.trim();
            row['问题描述'] = form.problemDescription.trim();
            row['知识点类型'] = formatKnowledgeTypeValue(form.knowledgeType);
            row['原因'] = form.cause.trim();
            row['解决方式'] = form.solution.trim();
            row['贴图'] = mergeImageText(form.problemImageText, form.imageText);
        } else {
            row['知识点类型'] = formatKnowledgeTypeValue(form.knowledgeType);
            row['被影响信息'] = form.affectedInfo.trim();
            row['问题描述'] = form.problemDescription.trim();
            row['原因'] = form.cause.trim();
            row['解决方式'] = form.solution.trim();
            row['贴图'] = mergeImageText(form.problemImageText, form.imageText);
        }

        const draft = createImportedRuleDraft(row, 0);
        if (!draft) {
            throw new Error('请至少填写平台、功能及当前分类下的核心内容');
        }

        return {
            code: editing?.code || '',
            title: formatRuleTitle(currentType, form.platform.trim(), form.functionName.trim()),
            platform: form.platform.trim() || '未分类',
            ruleType: currentType,
            content: draft.content,
            scenarios: form.remark.trim() || null,
        };
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        if (!form.platform.trim() || !form.functionName.trim()) {
            alert('请填写平台和功能');
            return;
        }
        try {
            const payload = buildRulePayload();
            const response = await fetch(editing ? `/api/rules/${editing.id}` : '/api/rules', {
                method: editing ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const data = await response.json();

            if (!response.ok) {
                throw new Error(data?.error || '保存失败');
            }

            resetForm();
            await loadLastPage();
        } catch (err) {
            alert(String(err));
        }
    };

    const handleEdit = (r: Rule) => {
        setEditing(r);
        setForm({
            platform: r.platform,
            functionName: r.functionName || '',
            failureMessage: r.failureMessage || '',
            failureReason: r.failureReason || '',
            solution: r.solution || '',
            remark: r.remark || '',
            problemForm: r.problemForm || '',
            affectedInfo: r.affectedInfo || '',
            problemDescription: r.problemDescription || '',
            knowledgeType: parseKnowledgeTypeValue(r.knowledgeType || ''),
            cause: r.cause || '',
            problemImageText: '',
            imageText: joinImageText(Array.from(new Set([...(r.problemImageUrls || []), ...(r.imageUrls || [])]))),
        });
        setFormOpen(true);
    };

    const handleDelete = async (id: string) => {
        if (!confirm('确定删除该规则？')) {
            return;
        }

        try {
            const response = await fetch(`/api/rules/${id}`, { method: 'DELETE' });
            const data = await response.json();

            if (!response.ok) {
                throw new Error(data?.error || '删除失败');
            }

            await loadList();
        } catch (err) {
            alert(String(err));
        }
    };

    const handleExport = async () => {
        const searchParams = new URLSearchParams({ all: 'true' });
        if (activeTypeTab) {
            searchParams.set('type', activeTypeTab);
        }
        if (platformFilter) {
            searchParams.set('platform', platformFilter);
        }
        if (functionFilter) {
            searchParams.set('function', functionFilter);
        }

        try {
            const response = await fetch(`/api/rules?${searchParams.toString()}`);
            const data = (await response.json()) as Partial<RuleListResponse>;
            const exportItems = Array.isArray(data?.items) ? data.items : [];
            const json = JSON.stringify(exportItems, null, 2);
            const blob = new Blob([json], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `规则知识库_${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(url);
        } catch (err) {
            alert('导出失败：' + String(err));
        }
    };

    const handleImportTrigger = () => {
        fileInputRef.current?.click();
    };

    const handleImportFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) {
            return;
        }

        setImporting(true);
        try {
            const rows = await parseImportFile(file, importSourceUrl.trim());

            if (rows.length === 0) {
                throw new Error('未解析到可导入的有效数据');
            }

            const response = await fetch('/api/rules/import', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ rows }),
            });
            const data = await response.json();

            if (!response.ok) {
                throw new Error(data?.error || '导入失败');
            }

            alert(`已导入 ${data.importedCount} 条规则，跳过 ${data.skippedCount} 条无效数据`);
            setImportSourceUrl('');
            await loadLastPage();
        } catch (err) {
            alert('导入失败：' + String(err));
        } finally {
            setImporting(false);
            e.target.value = '';
        }
    };

    const handleImportOnlineDingTalk = async () => {
        if (!importSourceUrl.trim()) {
            alert('请先填写钉钉在线表格链接');
            return;
        }

        setOnlineImporting(true);
        try {
            const response = await fetch('/api/rules/import-dingtalk', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    url: importSourceUrl.trim(),
                    cookie: dingtalkCookie.trim(),
                }),
            });
            const data = await response.json();

            if (!response.ok) {
                throw new Error(data?.error || '在线同步失败');
            }

            const sheetNames = Array.isArray(data.workbookSheetNames) ? data.workbookSheetNames.join('、') : '';
            alert(`已从在线钉钉表格导入 ${data.importedCount} 条规则${sheetNames ? `，工作表：${sheetNames}` : ''}`);
            setShowOnlineSyncForm(false);
            await loadLastPage();
        } catch (err) {
            alert('在线同步失败：' + String(err));
        } finally {
            setOnlineImporting(false);
        }
    };

    const handleJumpToPage = () => {
        if (totalPages <= 0) {
            return;
        }

        const nextPage = Number(pageInput);
        if (!Number.isFinite(nextPage)) {
            setPageInput(String(page));
            return;
        }

        setPage(Math.min(totalPages, Math.max(1, Math.floor(nextPage))));
    };

    const visiblePages = getVisiblePages(page, totalPages);
    const expandedRule = list.find((item) => item.id === expandedRuleId) || null;
    const expandedRuleImages = expandedRule ? Array.from(new Set([...expandedRule.problemImageUrls, ...expandedRule.imageUrls])) : [];
    const functionFilterOptions = [{ value: '', label: '全部' }, ...functionOptions.map((item) => ({ value: item, label: item }))];
    const hasActiveFilter = Boolean(platformFilter || functionFilter);
    const currentFormType = editing?.type || activeTypeTab;
    const isProblemFormTab = activeTypeTab === '【问题表现形式】相关知识点';
    const isRuleKnowledgeTab = activeTypeTab === '【规则】相关知识点';
    const tableColumnCount = isProblemFormTab ? 10 : isRuleKnowledgeTab ? 9 : 8;
    const baseKnowledgeTypeOptions = currentFormType === '【问题表现形式】相关知识点' ? PROBLEM_KNOWLEDGE_TYPE_OPTIONS : RULE_KNOWLEDGE_TYPE_OPTIONS;
    const knowledgeTypeOptions = Array.from(new Set([...baseKnowledgeTypeOptions, ...form.knowledgeType]));

    const renderImageCell = (urls: string[], title: string) => {
        if (urls.length === 0) {
            return <span className="text-slate-400">-</span>;
        }

        return (
            <div className="flex items-center gap-2">
                {urls.slice(0, 2).map((url) => (
                    <button
                        key={url}
                        type="button"
                        onClick={() => setPreviewImageUrl(url)}
                        className="overflow-hidden rounded border border-slate-200"
                    >
                        <img
                            src={url}
                            alt={title}
                            className="h-12 w-12 object-cover"
                        />
                    </button>
                ))}
                {urls.length > 2 && <span className="text-xs text-slate-500">+{urls.length - 2}</span>}
            </div>
        );
    };

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">平台知识库</h1>
                <p className="mt-1 text-slate-600">
                    支持按平台筛选、手工图文录入，以及按钉钉表格表头和内容导入知识库。
                </p>
            </div>

            <div className="mb-6 overflow-x-auto">
                <div className="inline-flex min-w-max overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                    {RULE_TYPE_TABS.map((tab, index) => (
                        <button
                            key={tab}
                            type="button"
                            onClick={() => setActiveTypeTab(tab)}
                            className={[
                                'px-6 py-3 text-sm font-semibold transition',
                                index > 0 ? 'border-l border-slate-200' : '',
                                activeTypeTab === tab
                                    ? 'bg-indigo-600 text-white hover:bg-indigo-500'
                                    : 'bg-white text-slate-700 hover:bg-slate-50',
                            ].join(' ')}
                        >
                            {tab}
                        </button>
                    ))}
                </div>
            </div>

            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
                <div className="flex flex-wrap items-center gap-2.5">
                    <button
                        type="button"
                        onClick={async () => {
                            resetForm();
                            setFormOpen(true);
                            await loadNextRuleCode();
                        }}
                        className="btn-primary"
                    >
                        新增规则
                    </button>
                    <span className="hidden h-5 w-px bg-slate-200 sm:block" />
                    <button
                        type="button"
                        onClick={handleImportTrigger}
                        className="btn-secondary"
                        disabled={importing || onlineImporting}
                    >
                        {importing ? '导入中...' : '本地表格导入'}
                    </button>
                    <button
                        type="button"
                        onClick={() => setShowOnlineSyncForm((current) => !current)}
                        className="btn-secondary"
                        disabled={importing || onlineImporting}
                    >
                        钉钉在线表格同步
                    </button>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                    <button type="button" onClick={handleExport} className="btn-secondary">
                        导出 JSON
                    </button>
                    <span className="text-sm text-slate-500">共 {total} 条，每页 20 条</span>
                </div>
            </div>

            {showOnlineSyncForm && (
                <div className="card mb-4 p-4">
                    <div className="space-y-3">
                        <label className="block">
                            <span className="text-sm font-medium text-slate-700">钉钉表格链接</span>
                            <input
                                type="text"
                                value={importSourceUrl}
                                onChange={(e) => setImportSourceUrl(e.target.value)}
                                className="input-base mt-1.5"
                            />
                        </label>

                        <label className="block">
                            <span className="text-sm font-medium text-slate-700">钉钉表格 Cookie</span>
                            <textarea
                                value={dingtalkCookie}
                                onChange={(e) => setDingtalkCookie(e.target.value)}
                                className="input-base mt-1.5 min-h-[120px]"
                            />
                        </label>

                        <div className="flex flex-wrap gap-3">
                            <button
                                type="button"
                                onClick={handleImportOnlineDingTalk}
                                className="btn-primary"
                                disabled={importing || onlineImporting}
                            >
                                {onlineImporting ? '同步中...' : '确认同步'}
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowOnlineSyncForm(false)}
                                className="btn-secondary"
                                disabled={onlineImporting}
                            >
                                取消
                            </button>
                        </div>
                    </div>
                </div>
            )}
            <input
                ref={fileInputRef}
                type="file"
                accept={IMPORT_ACCEPT}
                className="hidden"
                onChange={handleImportFileChange}
            />

            {formOpen && (
                <div className="fixed inset-0 z-[55] flex justify-end bg-slate-900/40">
                    <button
                        type="button"
                        aria-label="关闭表单"
                        className="h-full flex-1 cursor-default"
                        onClick={resetForm}
                    />
                    <form onSubmit={handleSubmit} className="flex h-full w-full max-w-3xl flex-col bg-slate-50 shadow-2xl">
                        <div className="flex items-start justify-between border-b border-slate-200 bg-white px-6 py-3.5">
                            <div className="pr-6">
                                <h2 className="text-xl font-semibold text-slate-900">{editing ? '编辑规则' : '新增规则'}</h2>
                                <div className="mt-2.5 inline-flex rounded-xl border border-indigo-100 bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-700">
                                    当前分类：{currentFormType}
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={resetForm}
                                className="rounded-md px-3 py-2 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                            >
                                关闭
                            </button>
                        </div>
                        <div className="flex-1 overflow-y-auto px-6 py-4">
                            <div className="grid gap-4 sm:grid-cols-2">
                                <label className="block">
                                    <span className="text-sm font-medium text-slate-700">所属平台 *</span>
                                    <select
                                        value={form.platform}
                                        onChange={(e) => setForm({ ...form, platform: e.target.value })}
                                        className="input-base mt-1.5"
                                    >
                                        {PLATFORMS.map((p) => (
                                            <option key={p} value={p}>
                                                {p}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <label className="block">
                                    <span className="text-sm font-medium text-slate-700">功能 *</span>
                                    <input
                                        type="text"
                                        value={form.functionName}
                                        onChange={(e) => setForm({ ...form, functionName: e.target.value })}
                                        className="input-base mt-1.5"
                                    />
                                </label>
                            </div>
                            {currentFormType === '失败报错' ? (
                                <div className="mt-6 grid gap-4 sm:grid-cols-2">
                                    <label className="block sm:col-span-2">
                                        <span className="text-sm font-medium text-slate-700">失败报错</span>
                                        <textarea
                                            value={form.failureMessage}
                                            onChange={(e) => setForm({ ...form, failureMessage: e.target.value })}
                                            className="input-base mt-1.5 min-h-[110px]"
                                        />
                                    </label>
                                    <label className="block">
                                        <span className="text-sm font-medium text-slate-700">失败原因</span>
                                        <textarea
                                            value={form.failureReason}
                                            onChange={(e) => setForm({ ...form, failureReason: e.target.value })}
                                            className="input-base mt-1.5 min-h-[120px]"
                                        />
                                    </label>
                                    <label className="block">
                                        <span className="text-sm font-medium text-slate-700">解决方式</span>
                                        <textarea
                                            value={form.solution}
                                            onChange={(e) => setForm({ ...form, solution: e.target.value })}
                                            className="input-base mt-1.5 min-h-[120px]"
                                        />
                                    </label>
                                    <label className="block">
                                        <span className="text-sm font-medium text-slate-700">贴图</span>
                                        <textarea
                                            value={form.imageText}
                                            onChange={(e) => setForm({ ...form, imageText: e.target.value })}
                                            onPaste={handleImagePaste}
                                            className="input-base mt-1.5 min-h-[110px]"
                                            placeholder="支持粘贴截图或每行一个图片 URL"
                                        />
                                        {extractImageUrls(form.imageText).length > 0 && (
                                            <div className="mt-2 flex flex-wrap gap-2">
                                                {extractImageUrls(form.imageText).map((url) => (
                                                    <button
                                                        key={url}
                                                        type="button"
                                                        onClick={() => setPreviewImageUrl(url)}
                                                        className="overflow-hidden rounded border border-slate-200"
                                                    >
                                                        <img src={url} alt="贴图预览" className="h-14 w-14 object-cover" />
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </label>
                                    <label className="block">
                                        <span className="text-sm font-medium text-slate-700">备注</span>
                                        <textarea
                                            value={form.remark}
                                            onChange={(e) => setForm({ ...form, remark: e.target.value })}
                                            className="input-base mt-1.5 min-h-[110px]"
                                        />
                                    </label>
                                </div>
                            ) : (
                                <div className="mt-6 grid gap-4 sm:grid-cols-2">
                                    {currentFormType === '【问题表现形式】相关知识点' && (
                                        <label className="block sm:col-span-2">
                                            <span className="text-sm font-medium text-slate-700">问题表现形式</span>
                                            <input
                                                type="text"
                                                value={form.problemForm}
                                                onChange={(e) => setForm({ ...form, problemForm: e.target.value })}
                                                className="input-base mt-1.5"
                                            />
                                        </label>
                                    )}
                                    <label className="block">
                                        <span className="text-sm font-medium text-slate-700">知识点类型</span>
                                        <MultiSelectDropdown
                                            options={knowledgeTypeOptions}
                                            value={form.knowledgeType}
                                            placeholder="请选择知识点类型"
                                            onChange={(knowledgeType) => setForm((current) => ({ ...current, knowledgeType }))}
                                        />
                                    </label>
                                    <label className="block">
                                        <span className="text-sm font-medium text-slate-700">被影响信息</span>
                                        <input
                                            type="text"
                                            value={form.affectedInfo}
                                            onChange={(e) => setForm({ ...form, affectedInfo: e.target.value })}
                                            className="input-base mt-1.5"
                                        />
                                    </label>
                                    <label className="block sm:col-span-2">
                                        <span className="text-sm font-medium text-slate-700">问题描述</span>
                                        <textarea
                                            value={form.problemDescription}
                                            onChange={(e) => setForm({ ...form, problemDescription: e.target.value })}
                                            className="input-base mt-1.5 min-h-[110px]"
                                        />
                                    </label>
                                    <label className="block sm:col-span-2">
                                        <span className="text-sm font-medium text-slate-700">贴图</span>
                                        <textarea
                                            value={form.imageText}
                                            onChange={(e) => setForm({ ...form, imageText: e.target.value })}
                                            onPaste={handleImagePaste}
                                            className="input-base mt-1.5 min-h-[110px]"
                                            placeholder="支持粘贴截图或每行一个图片 URL"
                                        />
                                        {extractImageUrls(form.imageText).length > 0 && (
                                            <div className="mt-2 flex flex-wrap gap-2">
                                                {extractImageUrls(form.imageText).map((url) => (
                                                    <button
                                                        key={url}
                                                        type="button"
                                                        onClick={() => setPreviewImageUrl(url)}
                                                        className="overflow-hidden rounded border border-slate-200"
                                                    >
                                                        <img src={url} alt="贴图预览" className="h-14 w-14 object-cover" />
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </label>
                                    <label className="block">
                                        <span className="text-sm font-medium text-slate-700">原因</span>
                                        <textarea
                                            value={form.cause}
                                            onChange={(e) => setForm({ ...form, cause: e.target.value })}
                                            className="input-base mt-1.5 min-h-[110px]"
                                        />
                                    </label>
                                    <label className="block">
                                        <span className="text-sm font-medium text-slate-700">解决方式</span>
                                        <textarea
                                            value={form.solution}
                                            onChange={(e) => setForm({ ...form, solution: e.target.value })}
                                            className="input-base mt-1.5 min-h-[110px]"
                                        />
                                    </label>
                                </div>
                            )}
                        </div>
                        <div className="flex items-center justify-end gap-3 border-t border-slate-200 bg-white px-6 py-3.5">
                            <button type="button" onClick={resetForm} className="btn-secondary">
                                取消
                            </button>
                            <button type="submit" className="btn-primary">
                                {editing ? '保存' : '创建'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {loading ? (
                <div className="card flex items-center justify-center p-12">
                    <span className="text-slate-500">加载中...</span>
                </div>
            ) : (
                <>
                    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                        {hasActiveFilter && (
                            <div className="flex items-center gap-2 border-b border-blue-100 bg-blue-50 px-4 py-2 text-xs text-blue-700">
                                <span>已筛选</span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setPlatformFilter('');
                                        setFunctionFilter('');
                                    }}
                                    className="underline hover:text-blue-900"
                                >
                                    清除全部筛选
                                </button>
                            </div>
                        )}
                        <div className="overflow-x-auto">
                            <table
                                className={`w-full text-xs sm:text-sm ${
                                    isProblemFormTab || isRuleKnowledgeTab ? 'min-w-[1560px]' : 'min-w-[1360px]'
                                }`}
                            >
                                <thead className="bg-slate-50">
                                    <tr>
                                        <th className="p-3 text-left">
                                            <HeaderFilter
                                                label="平台"
                                                options={platformFilterOptions}
                                                value={platformFilter}
                                                onChange={setPlatformFilter}
                                            />
                                        </th>
                                        <th className="p-3 text-left">
                                            <HeaderFilter
                                                label="功能"
                                                options={functionFilterOptions}
                                                value={functionFilter}
                                                onChange={setFunctionFilter}
                                            />
                                        </th>
                                        {isProblemFormTab ? (
                                            <>
                                                <th className="p-3 text-left font-medium text-slate-600">问题表现形式</th>
                                                <th className="p-3 text-left font-medium text-slate-600">被影响信息</th>
                                                <th className="p-3 text-left font-medium text-slate-600">问题描述</th>
                                                <th className="p-3 text-left font-medium text-slate-600">贴图</th>
                                                <th className="p-3 text-left font-medium text-slate-600">知识点类型</th>
                                                <th className="p-3 text-left font-medium text-slate-600">原因</th>
                                                <th className="p-3 text-left font-medium text-slate-600">解决方式</th>
                                            </>
                                        ) : isRuleKnowledgeTab ? (
                                            <>
                                                <th className="p-3 text-left font-medium text-slate-600">知识点类型</th>
                                                <th className="p-3 text-left font-medium text-slate-600">被影响信息</th>
                                                <th className="p-3 text-left font-medium text-slate-600">问题描述</th>
                                                <th className="p-3 text-left font-medium text-slate-600">贴图</th>
                                                <th className="p-3 text-left font-medium text-slate-600">原因</th>
                                                <th className="p-3 text-left font-medium text-slate-600">解决方式</th>
                                            </>
                                        ) : (
                                            <>
                                                <th className="p-3 text-left font-medium text-slate-600">失败报错</th>
                                                <th className="p-3 text-left font-medium text-slate-600">失败原因</th>
                                                <th className="p-3 text-left font-medium text-slate-600">贴图</th>
                                                <th className="p-3 text-left font-medium text-slate-600">解决方式</th>
                                                <th className="p-3 text-left font-medium text-slate-600">备注</th>
                                            </>
                                        )}
                                        <th className="p-3 text-left font-medium text-slate-600">操作</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {list.length === 0 ? (
                                        <tr className="border-t border-slate-100">
                                            <td colSpan={tableColumnCount} className="px-6 py-12 text-center text-sm text-slate-500">
                                                {hasActiveFilter ? '当前筛选条件下暂无数据，请重新选择平台或功能。' : '暂无规则，点击「新增规则」或导入钉钉表格添加。'}
                                            </td>
                                        </tr>
                                    ) : (
                                        list.map((row) => {
                                            const isExpanded = expandedRuleId === row.id;
                                            const mergedKnowledgeImageUrls = Array.from(new Set([...row.problemImageUrls, ...row.imageUrls]));

                                            return (
                                                <tr key={row.id} className="border-t border-slate-100 align-top hover:bg-slate-50">
                                                    <td className="p-3">
                                                        <span className="badge-slate">{row.platform || '-'}</span>
                                                    </td>
                                                    <td className="max-w-[180px] p-3 text-slate-700">{summarizeCellText(row.functionName, 24)}</td>
                                                    {isProblemFormTab ? (
                                                        <>
                                                            <td className="max-w-[220px] p-3 text-slate-700">{summarizeCellText(row.problemForm, 40)}</td>
                                                            <td className="max-w-[220px] p-3 text-slate-700">{summarizeCellText(row.affectedInfo, 40)}</td>
                                                            <td className="max-w-[260px] p-3 text-slate-700">{summarizeCellText(row.problemDescription, 56)}</td>
                                                            <td className="p-3">{renderImageCell(mergedKnowledgeImageUrls, row.title)}</td>
                                                            <td className="max-w-[180px] p-3 text-slate-700">{summarizeCellText(row.knowledgeType, 28)}</td>
                                                            <td className="max-w-[220px] p-3 text-slate-700">{summarizeCellText(row.cause, 48)}</td>
                                                            <td className="max-w-[220px] p-3 text-slate-700">{summarizeCellText(row.solution, 48)}</td>
                                                        </>
                                                    ) : isRuleKnowledgeTab ? (
                                                        <>
                                                            <td className="max-w-[180px] p-3 text-slate-700">{summarizeCellText(row.knowledgeType, 28)}</td>
                                                            <td className="max-w-[220px] p-3 text-slate-700">{summarizeCellText(row.affectedInfo, 40)}</td>
                                                            <td className="max-w-[260px] p-3 text-slate-700">{summarizeCellText(row.problemDescription, 56)}</td>
                                                            <td className="p-3">{renderImageCell(mergedKnowledgeImageUrls, row.title)}</td>
                                                            <td className="max-w-[220px] p-3 text-slate-700">{summarizeCellText(row.cause, 48)}</td>
                                                            <td className="max-w-[220px] p-3 text-slate-700">{summarizeCellText(row.solution, 48)}</td>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <td className="max-w-[260px] p-3 text-slate-700">{summarizeCellText(row.failureMessage, 56)}</td>
                                                            <td className="max-w-[280px] p-3 text-slate-700">{summarizeCellText(row.failureReason, 72)}</td>
                                                            <td className="p-3">{renderImageCell(row.imageUrls, row.title)}</td>
                                                            <td className="max-w-[280px] p-3 text-slate-700">{summarizeCellText(row.solution, 72)}</td>
                                                            <td className="max-w-[220px] p-3 text-slate-700">{summarizeCellText(row.remark, 48)}</td>
                                                        </>
                                                    )}
                                                    <td className="p-3">
                                                        <div className="flex flex-wrap gap-2">
                                                            <button
                                                                type="button"
                                                                onClick={() => setExpandedRuleId(isExpanded ? null : row.id)}
                                                                className="text-slate-600 hover:text-slate-800 hover:underline"
                                                            >
                                                                查看
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleEdit(row)}
                                                                className="text-primary-600 hover:text-primary-700 hover:underline"
                                                            >
                                                                编辑
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDelete(row.id)}
                                                                className="text-red-600 hover:text-red-700 hover:underline"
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
                    {totalPages > 1 && (
                        <div className="card mt-4 flex items-center justify-between px-4 py-3">
                            <p className="text-sm text-slate-500">
                                第 {page} / {totalPages} 页
                            </p>
                            <div className="flex flex-wrap items-center justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setPage((current) => Math.max(1, current - 1))}
                                    disabled={page <= 1}
                                    className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    上一页
                                </button>
                                {visiblePages.map((pageNumber) => (
                                    <button
                                        key={pageNumber}
                                        type="button"
                                        onClick={() => setPage(pageNumber)}
                                        className={
                                            pageNumber === page
                                                ? 'btn-primary'
                                                : 'btn-secondary'
                                        }
                                    >
                                        {pageNumber}
                                    </button>
                                ))}
                                <button
                                    type="button"
                                    onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                                    disabled={page >= totalPages}
                                    className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    下一页
                                </button>
                                <div className="ml-2 flex items-center gap-2">
                                    <input
                                        type="number"
                                        min={1}
                                        max={totalPages}
                                        value={pageInput}
                                        onChange={(e) => setPageInput(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                handleJumpToPage();
                                            }
                                        }}
                                        className="input-base w-20"
                                    />
                                    <button type="button" onClick={handleJumpToPage} className="btn-secondary">
                                        跳转
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </>
            )}
            {expandedRule && (
                <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
                    <button
                        type="button"
                        aria-label="关闭详情"
                        className="h-full flex-1 cursor-default"
                        onClick={() => setExpandedRuleId(null)}
                    />
                    <div className="flex h-full w-full max-w-3xl flex-col bg-slate-50 shadow-2xl">
                        <div className="flex items-start justify-between border-b border-slate-200 bg-white px-6 py-3.5">
                            <div className="pr-6">
                                <h2 className="text-xl font-semibold text-slate-900">{formatDrawerTitle(expandedRule.title)}</h2>
                                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                                    <span className="badge-primary">{expandedRule.type || '-'}</span>
                                    <span className="badge-slate">{expandedRule.platform}</span>
                                    <span className="text-sm text-slate-500">功能：{expandedRule.functionName || '-'}</span>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setExpandedRuleId(null)}
                                className="rounded-md px-3 py-2 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                            >
                                关闭
                            </button>
                        </div>
                        <div className="flex-1 overflow-y-auto px-6 py-4">
                            <div>
                                <h3 className="text-sm font-semibold text-slate-900">图文内容</h3>
                                <RuleMarkdownContent content={expandedRule.content} />
                            </div>
                            {expandedRuleImages.length > 0 && (
                                <div className="mt-4">
                                    <h3 className="text-sm font-semibold text-slate-900">图片预览</h3>
                                    <div className="mt-2.5 grid gap-3 sm:grid-cols-2">
                                        {expandedRuleImages.map((url) => (
                                            <button
                                                key={url}
                                                type="button"
                                                onClick={() => setPreviewImageUrl(url)}
                                                className="overflow-hidden rounded-lg border border-slate-200 bg-white p-2.5"
                                            >
                                                <img
                                                    src={url}
                                                    alt={expandedRule.title}
                                                    className="h-48 w-full rounded object-contain"
                                                />
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                        <div className="flex items-center justify-end gap-3 border-t border-slate-200 bg-white px-6 py-3.5">
                            <button
                                type="button"
                                onClick={() => {
                                    setExpandedRuleId(null);
                                    handleEdit(expandedRule);
                                }}
                                className="btn-secondary"
                            >
                                编辑规则
                            </button>
                            <button type="button" onClick={() => setExpandedRuleId(null)} className="btn-primary">
                                完成
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {previewImageUrl && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/75 p-6">
                    <button
                        type="button"
                        aria-label="关闭图片预览"
                        className="absolute inset-0"
                        onClick={() => setPreviewImageUrl(null)}
                    />
                    <div className="relative max-h-full max-w-6xl">
                        <button
                            type="button"
                            onClick={() => setPreviewImageUrl(null)}
                            className="absolute right-3 top-3 rounded-md bg-slate-900/70 px-3 py-2 text-sm text-white hover:bg-slate-900"
                        >
                            关闭
                        </button>
                        <img
                            src={previewImageUrl}
                            alt="大图预览"
                            className="max-h-[85vh] max-w-full rounded-xl bg-white object-contain shadow-2xl"
                        />
                    </div>
                </div>
            )}
        </div>
    );
}
