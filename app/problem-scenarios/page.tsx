'use client';

/**
 * 问题场景与 SOP：CRUD、场景编号自动累加
 * 影响平台、功能模块、SOP 支持粘贴/上传图片
 */
import { useEffect, useRef, useState } from 'react';
import { renderSopContent } from '@/lib/render-sop';

const PLATFORM_OPTIONS = [
    '多平台',
    '淘宝',
    '天猫',
    '抖音',
    '京东',
    '拼多多',
    '微信小店',
    '快手',
] as const;

const MODULE_OPTIONS = [
    '上货',
    '克隆/翻新',
    '批量修改',
    '商品编辑',
    '素材投放',
    '其他',
] as const;

type ProblemScenario = {
    id: string;
    code: string;
    title: string;
    platform: string;
    module: string;
    sopContent: string;
    commands: string | null;
    links: string | null;
    inAgent: boolean;
    createdAt: string;
    updatedAt: string;
};

export default function ProblemScenariosPage() {
    const [list, setList] = useState<ProblemScenario[]>([]);
    const [loading, setLoading] = useState(true);
    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState<ProblemScenario | null>(null);
    const [detailOpen, setDetailOpen] = useState<ProblemScenario | null>(null);
    const sopTextareaRef = useRef<HTMLTextAreaElement>(null);
    const [form, setForm] = useState({
        code: '',
        title: '',
        platform: '多平台',
        module: '其他',
        sopContent: '',
        commands: '',
        links: '',
        inAgent: true,
    });

    const loadList = () =>
        fetch('/api/problem-scenarios')
            .then((res) => res.json())
            .then((data) => setList(Array.isArray(data) ? data : []))
            .catch(() => setList([]));

    useEffect(() => {
        loadList().finally(() => setLoading(false));
    }, []);

    const resetForm = () => {
        setForm({
            code: '',
            title: '',
            platform: '多平台',
            module: '其他',
            sopContent: '',
            commands: '',
            links: '',
            inAgent: true,
        });
        setEditing(null);
        setFormOpen(false);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form.title || !form.sopContent) {
            alert('请填写标题和 SOP 内容');
            return;
        }
        try {
            if (editing) {
                await fetch(`/api/problem-scenarios/${editing.id}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        code: form.code,
                        title: form.title,
                        platform: form.platform,
                        module: form.module,
                        sopContent: form.sopContent,
                        commands: form.commands || null,
                        links: form.links || null,
                        inAgent: form.inAgent,
                    }),
                });
            } else {
                await fetch('/api/problem-scenarios', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        code: form.code || undefined,
                        title: form.title,
                        platform: form.platform,
                        module: form.module,
                        sopContent: form.sopContent,
                        commands: form.commands || null,
                        links: form.links || null,
                        inAgent: form.inAgent,
                    }),
                });
            }
            resetForm();
            loadList();
        } catch (err) {
            alert(String(err));
        }
    };

    const handleEdit = (s: ProblemScenario) => {
        setEditing(s);
        setForm({
            code: s.code,
            title: s.title,
            platform: s.platform,
            module: s.module,
            sopContent: s.sopContent,
            commands: s.commands || '',
            links: s.links || '',
            inAgent: s.inAgent,
        });
        setFormOpen(true);
    };

    const handleDelete = async (id: string) => {
        if (!confirm('确定删除该场景？')) return;
        try {
            await fetch(`/api/problem-scenarios/${id}`, { method: 'DELETE' });
            loadList();
            setDetailOpen(null);
        } catch (err) {
            alert(String(err));
        }
    };

    const [sopUploading, setSopUploading] = useState(false);

    const insertImageMarkdown = (url: string, alt = '图片') => {
        const markdown = `![${alt}](${url})\n`;
        const textarea = sopTextareaRef.current;
        if (textarea) {
            const start = textarea.selectionStart;
            const end = textarea.selectionEnd;
            const before = form.sopContent.slice(0, start);
            const after = form.sopContent.slice(end);
            setForm({ ...form, sopContent: before + markdown + after });
            setTimeout(() => {
                textarea.focus();
                textarea.setSelectionRange(start + markdown.length, start + markdown.length);
            }, 0);
        } else {
            setForm({ ...form, sopContent: form.sopContent + markdown });
        }
    };

    const uploadImageAndInsert = async (file: File) => {
        if (!file.type.startsWith('image/')) {
            alert('仅支持图片格式');
            return;
        }
        setSopUploading(true);
        try {
            const fd = new FormData();
            fd.append('file', file);
            const res = await fetch('/api/upload/image', { method: 'POST', body: fd });
            const data = await res.json();
            if (!res.ok) {
                alert(data.error || '上传失败');
                return;
            }
            insertImageMarkdown(data.url);
        } catch (err) {
            alert('上传失败：' + String(err));
        } finally {
            setSopUploading(false);
        }
    };

    const handleSopPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
        const items = e.clipboardData?.items;
        if (!items) return;
        const item = Array.from(items).find((i) => i.type.startsWith('image/'));
        if (item) {
            e.preventDefault();
            const file = item.getAsFile();
            if (!file) return;
            await uploadImageAndInsert(file);
        }
    };

    const handleSopFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            uploadImageAndInsert(file);
            e.target.value = '';
        }
    };

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                    问题SOP
                </h1>
                <p className="mt-1 text-slate-600">
                    用户支持反馈问题收集录入，供智能排查 AI 调用分析
                </p>
            </div>

            <div className="mb-6">
                <button
                    type="button"
                    onClick={() => {
                        resetForm();
                        setFormOpen(true);
                    }}
                    className="btn-primary"
                >
                    新增场景
                </button>
            </div>

            {formOpen && (
                <form onSubmit={handleSubmit} className="card mb-6 p-6">
                    <h2 className="mb-6 text-lg font-semibold text-slate-900">
                        {editing ? '编辑场景' : '新增场景'}
                    </h2>
                    <div className="grid gap-4 sm:grid-cols-2">
                        {editing ? (
                            <label className="block">
                                <span className="text-sm font-medium text-slate-700">场景编号 *</span>
                                <input
                                    type="text"
                                    value={form.code}
                                    onChange={(e) => setForm({ ...form, code: e.target.value })}
                                    className="input-base mt-1.5"
                                />
                            </label>
                        ) : (
                            <label className="block">
                                <span className="text-sm font-medium text-slate-700">场景编号</span>
                                <p className="mt-1.5 text-sm text-slate-500">
                                    新增时自动累加（001、002…）
                                </p>
                            </label>
                        )}
                        <label className="block">
                            <span className="text-sm font-medium text-slate-700">问题标题 *</span>
                            <input
                                type="text"
                                value={form.title}
                                onChange={(e) => setForm({ ...form, title: e.target.value })}
                                className="input-base mt-1.5"
                            />
                        </label>
                        <label className="block">
                            <span className="text-sm font-medium text-slate-700">影响平台 *</span>
                            <select
                                value={form.platform}
                                onChange={(e) =>
                                    setForm({ ...form, platform: e.target.value })
                                }
                                className="input-base mt-1.5"
                            >
                                {PLATFORM_OPTIONS.map((v) => (
                                    <option key={v} value={v}>
                                        {v}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="block">
                            <span className="text-sm font-medium text-slate-700">功能模块 *</span>
                            <select
                                value={form.module}
                                onChange={(e) => setForm({ ...form, module: e.target.value })}
                                className="input-base mt-1.5"
                            >
                                {MODULE_OPTIONS.map((v) => (
                                    <option key={v} value={v}>
                                        {v}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="flex items-center gap-2 sm:col-span-2">
                            <input
                                type="checkbox"
                                checked={form.inAgent}
                                onChange={(e) => setForm({ ...form, inAgent: e.target.checked })}
                                className="h-4 w-4 rounded border-slate-300 text-primary-600 focus:ring-primary-500"
                            />
                            <span className="text-sm font-medium text-slate-700">
                                是否纳入 Agent 覆盖
                            </span>
                        </label>
                    </div>
                    <label className="mt-6 block">
                        <span className="text-sm font-medium text-slate-700">
                            标准化排查 SOP（Markdown）*
                        </span>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                            <input
                                type="file"
                                accept="image/*"
                                onChange={handleSopFileChange}
                                disabled={sopUploading}
                                className="hidden"
                                id="sop-upload"
                            />
                            <label
                                htmlFor="sop-upload"
                                className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                                {sopUploading ? '上传中...' : '上传图片'}
                            </label>
                            <span className="text-xs text-slate-500">或 Ctrl+V 粘贴图片（显示短链接）</span>
                        </div>
                        <textarea
                            ref={sopTextareaRef}
                            value={form.sopContent}
                            onChange={(e) => setForm({ ...form, sopContent: e.target.value })}
                            onPaste={handleSopPaste}
                            className="input-base mt-1.5"
                            rows={6}
                            placeholder="支持 Markdown，可上传或粘贴图片，图片以短链接形式插入"
                        />
                    </label>
                    <label className="mt-6 block">
                        <span className="text-sm font-medium text-slate-700">命令/脚本片段</span>
                        <textarea
                            value={form.commands}
                            onChange={(e) => setForm({ ...form, commands: e.target.value })}
                            className="input-base mt-1.5 font-mono text-sm"
                            rows={3}
                            placeholder="可直接复制"
                        />
                    </label>
                    <label className="mt-6 block">
                        <span className="text-sm font-medium text-slate-700">相关链接</span>
                        <input
                            type="text"
                            value={form.links}
                            onChange={(e) => setForm({ ...form, links: e.target.value })}
                            className="input-base mt-1.5"
                            placeholder="文档、监控、日志等"
                        />
                    </label>
                    <div className="mt-6 flex gap-3">
                        <button type="submit" className="btn-primary">
                            {editing ? '保存' : '创建'}
                        </button>
                        <button type="button" onClick={resetForm} className="btn-secondary">
                            取消
                        </button>
                    </div>
                </form>
            )}

            {detailOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
                    <div className="card max-h-[90vh] w-full max-w-2xl overflow-auto p-6 shadow-xl">
                        <div className="mb-4 flex items-center justify-between">
                            <h2 className="text-lg font-semibold text-slate-900">
                                {detailOpen.title}
                            </h2>
                            <button
                                type="button"
                                onClick={() => setDetailOpen(null)}
                                className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                            >
                                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth={2}
                                        d="M6 18L18 6M6 6l12 12"
                                    />
                                </svg>
                            </button>
                        </div>
                        <p className="mb-4 text-sm text-slate-500">
                            <span className="badge-slate mr-2">{detailOpen.code}</span>
                            {detailOpen.platform} · {detailOpen.module}
                        </p>
                        <div
                            className="rounded-lg border border-slate-200 bg-slate-50/80 p-4 text-sm text-slate-700 [&_img]:my-2 [&_img]:max-w-full [&_img]:rounded [&_img]:border [&_img]:border-slate-200"
                            dangerouslySetInnerHTML={{
                                __html: renderSopContent(detailOpen.sopContent),
                            }}
                        />
                        {detailOpen.commands && (
                            <div className="mb-4">
                                <h3 className="mb-2 text-sm font-medium text-slate-700">
                                    命令/脚本
                                </h3>
                                <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900 p-4 font-mono text-sm text-slate-100">
                                    {detailOpen.commands}
                                </pre>
                            </div>
                        )}
                        {detailOpen.links && (
                            <p className="mb-4 text-sm text-primary-600">{detailOpen.links}</p>
                        )}
                        <div className="flex gap-3">
                            <button
                                type="button"
                                onClick={() => {
                                    setDetailOpen(null);
                                    handleEdit(detailOpen);
                                }}
                                className="btn-primary"
                            >
                                编辑
                            </button>
                            <button
                                type="button"
                                onClick={() => handleDelete(detailOpen.id)}
                                className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-100"
                            >
                                删除
                            </button>
                            <button
                                type="button"
                                onClick={() => setDetailOpen(null)}
                                className="btn-secondary"
                            >
                                关闭
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {loading ? (
                <div className="card flex items-center justify-center p-12">
                    <span className="text-slate-500">加载中...</span>
                </div>
            ) : list.length === 0 ? (
                <div className="card p-12 text-center text-slate-500">
                    暂无场景。点击「新增场景」添加。
                </div>
            ) : (
                <div className="card overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead>
                                <tr className="border-b border-slate-200 bg-slate-50/80">
                                    <th className="px-4 py-3 font-medium text-slate-700">
                                        场景编号
                                    </th>
                                    <th className="px-4 py-3 font-medium text-slate-700">标题</th>
                                    <th className="px-4 py-3 font-medium text-slate-700">
                                        影响平台
                                    </th>
                                    <th className="px-4 py-3 font-medium text-slate-700">
                                        功能模块
                                    </th>
                                    <th className="px-4 py-3 font-medium text-slate-700">
                                        纳入 Agent
                                    </th>
                                    <th className="px-4 py-3 font-medium text-slate-700">操作</th>
                                </tr>
                            </thead>
                            <tbody>
                                {list.map((row) => (
                                    <tr
                                        key={row.id}
                                        className="border-b border-slate-100 transition-colors hover:bg-slate-50/50"
                                    >
                                        <td className="px-4 py-3 font-mono text-slate-600">
                                            {row.code}
                                        </td>
                                        <td className="max-w-xs px-4 py-3 truncate text-slate-800">
                                            {row.title}
                                        </td>
                                        <td className="px-4 py-3">
                                            <span className="badge-slate">{row.platform}</span>
                                        </td>
                                        <td className="px-4 py-3">
                                            <span className="badge-slate">{row.module}</span>
                                        </td>
                                        <td className="px-4 py-3">
                                            {row.inAgent ? (
                                                <span className="badge-primary">是</span>
                                            ) : (
                                                <span className="badge-slate">否</span>
                                            )}
                                        </td>
                                        <td className="px-4 py-3">
                                            <div className="flex gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => setDetailOpen(row)}
                                                    className="text-primary-600 hover:text-primary-700 hover:underline"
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
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}
