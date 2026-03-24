'use client';

/**
 * 排查工具：快捷查询
 * tbgr schema 详情、多平台 CSV 导入定位
 * 左侧工具表单，右侧展示查询/定位结果
 */
import { useState } from 'react';

function formatJson(obj: unknown): string {
    return JSON.stringify(obj, null, 2);
}

type ResultPanel =
    | { type: 'schema'; content: string; error?: string }
    | { type: 'csv'; content: Record<string, string>[] | string }
    | null;

export default function TroubleshootToolsPage() {
    const [resultPanel, setResultPanel] = useState<ResultPanel>(null);

    return (
        <div>
            <div className="mb-6">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                    排查工具
                </h1>
                <p className="mt-1 text-slate-600">
                    快捷查询工具：schema 详情、CSV 导入定位
                </p>
            </div>

            <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
                <div className="min-w-0 flex-1 space-y-6 lg:max-w-md">
                    {/* tbgr */}
                    <section className="card overflow-hidden">
                        <div className="border-b border-slate-200 bg-slate-50/80 px-4 py-3">
                            <h2 className="font-semibold text-slate-900">tbgr</h2>
                        </div>
                        <div className="p-6">
                            <SchemaDetailForm
                                onResult={(content, error) =>
                                    setResultPanel(
                                        content !== null
                                            ? { type: 'schema', content, error }
                                            : null
                                    )
                                }
                            />
                        </div>
                    </section>

                    {/* 多平台 */}
                    <section className="card overflow-hidden">
                        <div className="border-b border-slate-200 bg-slate-50/80 px-4 py-3">
                            <h2 className="font-semibold text-slate-900">多平台</h2>
                        </div>
                        <div className="space-y-6 p-6">
                            <div>
                                <h3 className="mb-3 text-sm font-medium text-slate-700">
                                    素材冲突定位
                                </h3>
                                <p className="text-sm text-slate-500">
                                    功能开发中，敬请期待。
                                </p>
                            </div>
                            <CsvImportForm
                                onResult={(content) =>
                                    setResultPanel(
                                        content !== null ? { type: 'csv', content } : null
                                    )
                                }
                            />
                        </div>
                    </section>
                </div>

                <aside className="mr-[10vh] w-full shrink-0 lg:sticky lg:top-24 lg:min-w-[26rem] lg:flex-[1]">
                    <div className="card flex max-h-[210vh] flex-col overflow-hidden">
                        <div className="shrink-0 border-b border-slate-200 bg-slate-50/80 px-4 py-3">
                            <h3 className="font-semibold text-slate-900">查询结果</h3>
                        </div>
                        <div className="min-h-[200px] flex-1 overflow-auto p-4">
                            <ResultDisplay panel={resultPanel} />
                        </div>
                    </div>
                </aside>
            </div>
        </div>
    );
}

function ResultDisplay({ panel }: { panel: ResultPanel }) {
    if (!panel) {
        return (
            <p className="text-sm text-slate-400">
                执行查询或定位后，结果将在此处展示
            </p>
        );
    }
    if (panel.type === 'schema') {
        return (
            <div>
                {panel.error && (
                    <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                        {panel.error}
                    </div>
                )}
                {panel.content ? (
                    <pre className="max-h-[210vh] overflow-auto rounded-lg border border-slate-200 bg-slate-900 p-4 text-sm text-slate-100">
                        {panel.content}
                    </pre>
                ) : null}
            </div>
        );
    }
    if (panel.type === 'csv') {
        if (typeof panel.content === 'string') {
            return (
                <div className="rounded-lg border border-amber-200 bg-amber-50/80 p-4 text-sm text-amber-800">
                    {panel.content}
                </div>
            );
        }
        return (
            <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                    <thead>
                        <tr className="border-b border-slate-200 bg-slate-100">
                            {Object.keys(panel.content[0] || {}).map((k) => (
                                <th
                                    key={k}
                                    className="whitespace-nowrap px-3 py-2 font-medium text-slate-700"
                                >
                                    {k}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {panel.content.map((row, i) => (
                            <tr key={i} className="border-b border-slate-100">
                                {Object.values(row).map((v, j) => (
                                    <td
                                        key={j}
                                        className="max-w-[200px] truncate px-3 py-2 text-slate-800"
                                        title={String(v)}
                                    >
                                        {String(v)}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        );
    }
    return null;
}

function SchemaDetailForm({
    onResult,
}: {
    onResult: (content: string | null, error?: string) => void;
}) {
    const [storeName, setStoreName] = useState('');
    const [productId, setProductId] = useState('');
    const [loading, setLoading] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!storeName.trim() || !productId.trim()) {
            alert('请填写店铺名称和宝贝 ID');
            return;
        }
        setLoading(true);
        onResult(null);
        try {
            const res = await fetch('/api/troubleshoot-tools/schema', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    storeName: storeName.trim(),
                    productId: productId.trim(),
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                onResult('', data.error || '请求失败');
                return;
            }
            onResult(
                typeof data.schema === 'object'
                    ? formatJson(data.schema)
                    : String(data.schema ?? data)
            );
        } catch (err) {
            onResult('', String(err));
        } finally {
            setLoading(false);
        }
    };

    return (
        <div>
            <h3 className="mb-4 text-sm font-medium text-slate-700">schema 详情获取</h3>
            <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-4">
                <label className="block">
                    <span className="text-sm text-slate-600">店铺名称</span>
                    <input
                        type="text"
                        value={storeName}
                        onChange={(e) => setStoreName(e.target.value)}
                        className="input-base mt-1 w-48"
                        placeholder="输入店铺名称"
                    />
                </label>
                <label className="block">
                    <span className="text-sm text-slate-600">宝贝 ID</span>
                    <input
                        type="text"
                        value={productId}
                        onChange={(e) => setProductId(e.target.value)}
                        className="input-base mt-1 w-48"
                        placeholder="输入宝贝 ID"
                    />
                </label>
                <button
                    type="submit"
                    disabled={loading}
                    className="btn-primary disabled:opacity-50"
                >
                    {loading ? '查询中...' : '查询'}
                </button>
            </form>
        </div>
    );
}

function CsvImportForm({
    onResult,
}: {
    onResult: (content: Record<string, string>[] | string | null) => void;
}) {
    const [file, setFile] = useState<File | null>(null);
    const [productId, setProductId] = useState('');

    const parseCsv = (text: string): string[][] => {
        const rows: string[][] = [];
        let row: string[] = [];
        let cell = '';
        let inQuotes = false;
        for (let i = 0; i < text.length; i++) {
            const c = text[i];
            if (c === '"') {
                inQuotes = !inQuotes;
            } else if (inQuotes) {
                cell += c;
            } else if (c === ',' || c === '\t') {
                row.push(cell.trim());
                cell = '';
            } else if (c === '\n' || c === '\r') {
                if (c === '\r' && text[i + 1] === '\n') i++;
                row.push(cell.trim());
                if (row.some((x) => x)) rows.push(row);
                row = [];
                cell = '';
            } else {
                cell += c;
            }
        }
        if (cell || row.length) {
            row.push(cell.trim());
            if (row.some((x) => x)) rows.push(row);
        }
        return rows;
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!file || !productId.trim()) {
            alert('请选择 CSV 文件并输入商品 ID');
            return;
        }
        const text = await file.text();
        const rows = parseCsv(text);
        if (rows.length < 2) {
            onResult('CSV 无有效数据');
            return;
        }
        const headers = rows[0];
        const idCol = headers.findIndex(
            (h) =>
                /^(商品id|宝贝id|item_id|product_id|id)$/i.test(h?.trim() || '') ||
                h?.includes('商品') ||
                h?.includes('宝贝')
        );
        if (idCol < 0) {
            onResult('未找到商品 ID 列，请确保表头包含「商品id」「宝贝id」等');
            return;
        }
        const targetId = productId.trim();
        const matched = rows.slice(1).filter((r) => String(r[idCol] ?? '').trim() === targetId);
        if (matched.length === 0) {
            onResult(`未找到商品 ID 为「${targetId}」的数据`);
            return;
        }
        const data = matched.map((row) => {
            const obj: Record<string, string> = {};
            headers.forEach((h, i) => {
                obj[h || `col_${i}`] = String(row[i] ?? '');
            });
            return obj;
        });
        onResult(data);
    };

    return (
        <div>
            <h3 className="mb-4 text-sm font-medium text-slate-700">CSV 导入定位</h3>
            <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-4">
                <label className="block">
                    <span className="text-sm text-slate-600">CSV 文件</span>
                    <input
                        type="file"
                        accept=".csv,.txt"
                        onChange={(e) => setFile(e.target.files?.[0] || null)}
                        className="input-base mt-1"
                    />
                </label>
                <label className="block">
                    <span className="text-sm text-slate-600">商品 ID</span>
                    <input
                        type="text"
                        value={productId}
                        onChange={(e) => {
                            setProductId(e.target.value);
                            onResult(null);
                        }}
                        className="input-base mt-1 w-48"
                        placeholder="输入要查询的商品 ID"
                    />
                </label>
                <button type="submit" className="btn-primary">
                    定位
                </button>
            </form>
        </div>
    );
}
