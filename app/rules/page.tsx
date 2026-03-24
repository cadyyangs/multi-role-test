'use client';

/**
 * 规则知识库：CRUD、按平台筛选、导入导出
 */
import { useEffect, useState } from 'react';

const PLATFORMS = ['淘宝', '天猫', '抖音', '京东', '微信小店', '拼多多', '快手'];
const RULE_TYPES = ['业务规则', '技术规则', '合规规则'];

type Rule = {
    id: string;
    code: string;
    title: string;
    platform: string;
    ruleType: string;
    content: string;
    scenarios: string | null;
    createdAt: string;
    updatedAt: string;
};

export default function RulesPage() {
    const [list, setList] = useState<Rule[]>([]);
    const [loading, setLoading] = useState(true);
    const [platformFilter, setPlatformFilter] = useState<string>('');
    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState<Rule | null>(null);
    const [form, setForm] = useState({
        code: '',
        title: '',
        platform: PLATFORMS[0],
        ruleType: RULE_TYPES[0],
        content: '',
        scenarios: '',
    });

    const loadList = () => {
        const url = platformFilter ? `/api/rules?platform=${encodeURIComponent(platformFilter)}` : '/api/rules';
        return fetch(url)
            .then((res) => res.json())
            .then((data) => setList(Array.isArray(data) ? data : []))
            .catch(() => setList([]));
    };

    useEffect(() => {
        loadList().finally(() => setLoading(false));
    }, [platformFilter]);

    const resetForm = () => {
        setForm({
            code: '',
            title: '',
            platform: PLATFORMS[0],
            ruleType: RULE_TYPES[0],
            content: '',
            scenarios: '',
        });
        setEditing(null);
        setFormOpen(false);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form.code || !form.title || !form.content) {
            alert('请填写规则编号、标题和内容');
            return;
        }
        try {
            if (editing) {
                await fetch(`/api/rules/${editing.id}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        ...form,
                        scenarios: form.scenarios || null,
                    }),
                });
            } else {
                await fetch('/api/rules', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        ...form,
                        scenarios: form.scenarios || null,
                    }),
                });
            }
            resetForm();
            loadList();
        } catch (err) {
            alert(String(err));
        }
    };

    const handleEdit = (r: Rule) => {
        setEditing(r);
        setForm({
            code: r.code,
            title: r.title,
            platform: r.platform,
            ruleType: r.ruleType,
            content: r.content,
            scenarios: r.scenarios || '',
        });
        setFormOpen(true);
    };

    const handleDelete = async (id: string) => {
        if (!confirm('确定删除该规则？')) return;
        try {
            await fetch(`/api/rules/${id}`, { method: 'DELETE' });
            loadList();
        } catch (err) {
            alert(String(err));
        }
    };

    const handleExport = () => {
        const json = JSON.stringify(list, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `规则知识库_${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const handleImport = () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json';
        input.onchange = async (e) => {
            const file = (e.target as HTMLInputElement).files?.[0];
            if (!file) return;
            try {
                const text = await file.text();
                const data = JSON.parse(text) as Rule[];
                if (!Array.isArray(data)) throw new Error('格式错误');
                let count = 0;
                for (const item of data) {
                    if (item.code && item.title && item.platform && item.ruleType && item.content) {
                        await fetch('/api/rules', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                code: item.code,
                                title: item.title,
                                platform: item.platform,
                                ruleType: item.ruleType,
                                content: item.content,
                                scenarios: item.scenarios || null,
                            }),
                        });
                        count++;
                    }
                }
                alert(`已导入 ${count} 条规则`);
                loadList();
            } catch (err) {
                alert('导入失败：' + String(err));
            }
        };
        input.click();
    };

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                    平台知识库
                </h1>
                <p className="mt-1 text-slate-600">
                    淘宝、天猫、抖音、京东、微信小店、拼多多、快手，支持按平台筛选、导入导出
                </p>
            </div>

            <div className="mb-6 flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2">
                    <span className="text-sm font-medium text-slate-700">平台筛选</span>
                    <select
                        value={platformFilter}
                        onChange={(e) => setPlatformFilter(e.target.value)}
                        className="input-base w-auto min-w-[140px]"
                    >
                        <option value="">全部</option>
                        {PLATFORMS.map((p) => (
                            <option key={p} value={p}>
                                {p}
                            </option>
                        ))}
                    </select>
                </label>
                <button
                    type="button"
                    onClick={() => {
                        resetForm();
                        setFormOpen(true);
                    }}
                    className="btn-primary"
                >
                    新增规则
                </button>
                <button type="button" onClick={handleExport} className="btn-secondary">
                    导出 JSON
                </button>
                <button type="button" onClick={handleImport} className="btn-secondary">
                    导入 JSON
                </button>
            </div>

            {formOpen && (
                <form onSubmit={handleSubmit} className="card mb-6 p-6">
                    <h2 className="mb-6 text-lg font-semibold text-slate-900">
                        {editing ? '编辑规则' : '新增规则'}
                    </h2>
                    <div className="grid gap-4 sm:grid-cols-2">
                        <label className="block">
                            <span className="text-sm font-medium text-slate-700">规则编号 *</span>
                            <input
                                type="text"
                                value={form.code}
                                onChange={(e) => setForm({ ...form, code: e.target.value })}
                                className="input-base mt-1.5"
                                placeholder="规则唯一标识"
                            />
                        </label>
                        <label className="block">
                            <span className="text-sm font-medium text-slate-700">规则标题 *</span>
                            <input
                                type="text"
                                value={form.title}
                                onChange={(e) => setForm({ ...form, title: e.target.value })}
                                className="input-base mt-1.5"
                            />
                        </label>
                        <label className="block">
                            <span className="text-sm font-medium text-slate-700">所属平台</span>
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
                            <span className="text-sm font-medium text-slate-700">规则类型</span>
                            <select
                                value={form.ruleType}
                                onChange={(e) => setForm({ ...form, ruleType: e.target.value })}
                                className="input-base mt-1.5"
                            >
                                {RULE_TYPES.map((t) => (
                                    <option key={t} value={t}>
                                        {t}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </div>
                    <label className="mt-6 block">
                        <span className="text-sm font-medium text-slate-700">
                            规则内容（支持 Markdown）*
                        </span>
                        <textarea
                            value={form.content}
                            onChange={(e) => setForm({ ...form, content: e.target.value })}
                            className="input-base mt-1.5"
                            rows={6}
                        />
                    </label>
                    <label className="mt-6 block">
                        <span className="text-sm font-medium text-slate-700">适用场景</span>
                        <input
                            type="text"
                            value={form.scenarios}
                            onChange={(e) => setForm({ ...form, scenarios: e.target.value })}
                            className="input-base mt-1.5"
                            placeholder="需求评审、用例设计等"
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

            {loading ? (
                <div className="card flex items-center justify-center p-12">
                    <span className="text-slate-500">加载中...</span>
                </div>
            ) : list.length === 0 ? (
                <div className="card p-12 text-center text-slate-500">
                    暂无规则。点击「新增规则」或「导入 JSON」添加。
                </div>
            ) : (
                <div className="card overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead>
                                <tr className="border-b border-slate-200 bg-slate-50/80">
                                    <th className="px-4 py-3 font-medium text-slate-700">
                                        规则编号
                                    </th>
                                    <th className="px-4 py-3 font-medium text-slate-700">标题</th>
                                    <th className="px-4 py-3 font-medium text-slate-700">平台</th>
                                    <th className="px-4 py-3 font-medium text-slate-700">类型</th>
                                    <th className="px-4 py-3 font-medium text-slate-700">
                                        适用场景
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
                                            <span className="badge-primary">{row.ruleType}</span>
                                        </td>
                                        <td className="max-w-xs px-4 py-3 truncate text-slate-500">
                                            {row.scenarios || '-'}
                                        </td>
                                        <td className="px-4 py-3">
                                            <div className="flex gap-2">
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
