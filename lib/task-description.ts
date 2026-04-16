/**
 * 任务描述存储：支持纯文本或 JSON（含本地上传附件 URL）
 * 用于创建页序列化、详情页解析、平台推断与 Playwright 关键词匹配（仅使用文本+附件文件名）
 */

export type TaskDescriptionFile = {
    name: string;
    url: string;
    kind?: 'image' | 'file';
};

export type TaskDescriptionPayload = {
    v: 1;
    text: string;
    files: TaskDescriptionFile[];
};

/**
 * 将文本与附件合并为 DB 存储字符串；无附件时存纯文本
 */
export function serializeTaskDescription(
    text: string,
    files: TaskDescriptionFile[],
): string | null {
    const t = text.trim();
    if (!files.length) {
        return t || null;
    }
    const payload: TaskDescriptionPayload = {
        v: 1,
        text: t,
        files,
    };
    return JSON.stringify(payload);
}

/**
 * 解析任务描述（兼容历史纯文本）
 */
export function parseTaskDescriptionStorage(raw: string | null | undefined): {
    text: string;
    files: TaskDescriptionFile[];
} {
    if (!raw || !String(raw).trim()) {
        return { text: '', files: [] };
    }
    const s = String(raw).trim();
    try {
        const o = JSON.parse(s) as Partial<TaskDescriptionPayload>;
        if (
            o &&
            typeof o === 'object' &&
            o.v === 1 &&
            Array.isArray(o.files)
        ) {
            const files = o.files
                .filter(
                    (x): x is TaskDescriptionFile =>
                        !!x &&
                        typeof x === 'object' &&
                        typeof (x as TaskDescriptionFile).url === 'string',
                )
                .map((x) => ({
                    name:
                        typeof x.name === 'string' && x.name.trim()
                            ? x.name.trim()
                            : '附件',
                    url: x.url,
                    kind: x.kind === 'image' || x.kind === 'file' ? x.kind : undefined,
                }));
            return {
                text: typeof o.text === 'string' ? o.text : '',
                files,
            };
        }
    } catch {
        /* 非 JSON，按纯文本 */
    }
    return { text: s, files: [] };
}

/**
 * 供平台推断、内置用例关键词：正文 + 附件文件名（便于从截图文件名命中关键词）
 */
export function taskDescriptionForInference(raw: string | null | undefined): string {
    const { text, files } = parseTaskDescriptionStorage(raw);
    const names = files.map((f) => f.name).join(' ');
    return `${text} ${names}`.trim();
}
