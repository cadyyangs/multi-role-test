/**
 * 测试任务运行 ID：与列表/详情展示格式统一为「YYYY-MM-DD HH:mm:ss」（本地时间）
 */

/**
 * 生成新的运行 ID（与当前时间一致，格式示例：2026-03-24 11:13:33）
 */
export function formatNewTestRunId(date: Date = new Date()): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    const y = date.getFullYear();
    const m = pad(date.getMonth() + 1);
    const d = pad(date.getDate());
    const h = pad(date.getHours());
    const min = pad(date.getMinutes());
    const s = pad(date.getSeconds());
    return `${y}-${m}-${d} ${h}:${min}:${s}`;
}

/**
 * 用于截图等本地文件系统路径：Windows 不允许路径中含 `:`（除盘符），需替换
 */
export function sanitizeRunIdForFilePath(runId: string): string {
    return runId.replace(/[<>:"/\\|?*\s]/g, '_');
}

/**
 * 从 Next 路由 [runId] 解析出与数据库一致的运行 ID。
 * 部分环境下 params 仍带 %20、%3A，或对 % 二次编码；请求 API 前应先 normalize 再 encodeURIComponent。
 */
export function normalizeRunIdFromRouteParam(raw: string | string[] | undefined): string {
    const first = Array.isArray(raw) ? raw[0] : raw;
    if (!first || typeof first !== 'string') {
        return '';
    }
    let s = first.trim();
    for (let i = 0; i < 3; i++) {
        try {
            const next = decodeURIComponent(s);
            if (next === s) {
                break;
            }
            s = next;
        } catch {
            break;
        }
    }
    return s;
}
