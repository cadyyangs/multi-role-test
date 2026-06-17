/**
 * 质量契约草稿生成：根据需求文本提取业务规则、推荐验证方案与边界提示
 */
import { NextRequest, NextResponse } from 'next/server';
import { inflateRawSync } from 'node:zlib';
import * as XLSX from 'xlsx';

const DEFAULT_DASHSCOPE_BASE = 'https://dashscope.aliyuncs.com/compatible-mode/v1';
const MAX_ATTACHMENT_COUNT = 8;
const MAX_ATTACHMENT_SIZE = 15 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENT_SIZE = 30 * 1024 * 1024;
const MAX_REQUIREMENT_CHARS = 90000;
const MAX_TEXT_PER_FILE_CHARS = 30000;

type GeneratedContractDraft = {
    title: string;
    module: string;
    level: string;
    rule: string;
    verificationMethods: string[];
    verificationReason: string;
    boundaryHints: string;
    source?: string;
};

type LlmConfig = {
    apiBase: string;
    apiKey: string | undefined;
    apiKeyEnv: string | null;
    model: string;
    visionModel: string;
    provider: 'dashscope' | 'openai' | 'custom';
};

type ChatContentPart =
    | { type: 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string } };

type ChatMessage = {
    role: 'system' | 'user';
    content: string | ChatContentPart[];
};

type UploadedFileLike = {
    type?: string;
    name?: string;
    size?: number;
    arrayBuffer: () => Promise<ArrayBuffer>;
};

type ParsedGenerateInput = {
    requirement: string;
    source: string;
    imageDataUrls: string[];
    attachmentNotes: string[];
};

class BadRequestError extends Error {}

function badRequest(message: string): never {
    throw new BadRequestError(message);
}

function isDashScopeBase(base: string): boolean {
    return /dashscope|aliyuncs|bailian/i.test(base);
}

function resolveProvider(base: string): LlmConfig['provider'] {
    if (isDashScopeBase(base)) return 'dashscope';
    if (/api\.openai\.com/i.test(base)) return 'openai';
    return 'custom';
}

function pickEnv(names: string[]): { key: string | undefined; name: string | null } {
    for (const name of names) {
        const value = process.env[name]?.trim();
        if (value) return { key: value, name };
    }
    return { key: undefined, name: null };
}

function resolveLlmConfig(): LlmConfig {
    const apiBase =
        process.env.DASHSCOPE_API_BASE?.trim() ||
        process.env.OPENAI_API_BASE?.trim() ||
        DEFAULT_DASHSCOPE_BASE;
    const provider = resolveProvider(apiBase);
    const keyCandidate = provider === 'dashscope'
        ? pickEnv(['DASHSCOPE_API_KEY', 'QWEN_API_KEY', 'ALIYUN_API_KEY', 'OPENAI_API_KEY'])
        : pickEnv(['OPENAI_API_KEY', 'DASHSCOPE_API_KEY', 'QWEN_API_KEY', 'ALIYUN_API_KEY']);
    const model = provider === 'dashscope'
        ? process.env.DASHSCOPE_MODEL?.trim() ||
          process.env.QWEN_MODEL?.trim() ||
          process.env.OPENAI_MODEL?.trim() ||
          'qwen-turbo'
        : process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini';
    const visionModel = provider === 'dashscope'
        ? process.env.DASHSCOPE_VISION_MODEL?.trim() ||
          process.env.QWEN_VISION_MODEL?.trim() ||
          process.env.OPENAI_VISION_MODEL?.trim() ||
          process.env.DASHSCOPE_MODEL?.trim() ||
          process.env.QWEN_MODEL?.trim() ||
          process.env.OPENAI_MODEL?.trim() ||
          'qwen-vl-plus'
        : process.env.OPENAI_VISION_MODEL?.trim() || 'gpt-4o';

    return {
        apiBase,
        apiKey: keyCandidate.key,
        apiKeyEnv: keyCandidate.name,
        model,
        visionModel,
        provider,
    };
}

function resolveApiUrl(apiBase: string): string {
    const base = apiBase.replace(/\/$/, '');
    if (base.endsWith('/chat/completions')) return base;
    if (base.includes('/v1')) return `${base}/chat/completions`;
    return `${base}/v1/chat/completions`;
}

function providerLabel(provider: LlmConfig['provider']) {
    if (provider === 'dashscope') return '百炼/DashScope';
    if (provider === 'openai') return 'OpenAI';
    return '自定义兼容接口';
}

function buildMissingKeyMessage(config: LlmConfig) {
    if (config.provider === 'dashscope') {
        return '未配置百炼/DashScope API Key。请在 .env.local 中配置 DASHSCOPE_API_KEY；也兼容 QWEN_API_KEY / ALIYUN_API_KEY / OPENAI_API_KEY。';
    }
    return '未配置 LLM API Key。请在 .env.local 中配置 OPENAI_API_KEY。';
}

function buildLlmErrorMessage(input: {
    message: string;
    status: number;
    config: LlmConfig;
}) {
    const { message, status, config } = input;
    const lower = message.toLowerCase();
    const isKeyError =
        status === 401 ||
        status === 403 ||
        lower.includes('api key') ||
        lower.includes('apikey') ||
        lower.includes('invalid key') ||
        lower.includes('incorrect api key');

    if (config.provider === 'dashscope' && isKeyError) {
        const keyHint = config.apiKeyEnv === 'OPENAI_API_KEY'
            ? '当前使用的是 OPENAI_API_KEY。若这个 key 是 OpenAI 的 key，它不能用于百炼；请改为 DASHSCOPE_API_KEY，或把 OPENAI_API_BASE 改成 https://api.openai.com/v1 并使用 OpenAI 模型。'
            : `当前使用的是 ${config.apiKeyEnv || '未知 API Key 变量'}。请确认它是有效的百炼 API Key，且账号已开通对应模型。`;
        return `${providerLabel(config.provider)} 鉴权失败：${message} ${keyHint}`;
    }

    return `${providerLabel(config.provider)} 调用失败：${message}`;
}

function buildSystemPrompt() {
    return `你是资深 QA 架构师，负责把需求文本提炼成“质量契约”草稿。

质量契约描述的是“系统必须满足什么规则”，不是测试步骤。

你的任务：
1. 从需求中提取清晰、可验证的业务规则
2. 为每条规则推荐验证方式：
   - code_review
   - api_test
   - ui_test
3. 给出推荐理由与边界提示
4. 规则要尽量去实现细节化，避免写成点击步骤

输出要求：
- 严格输出 JSON 数组，不要输出解释
- 每个元素格式如下：
{
  "title": "契约标题",
  "module": "模块路径，如 订单 > 优惠券叠加",
  "level": "P0|P1|P2",
  "rule": "系统应该满足什么",
  "verificationMethods": ["code_review","api_test"],
  "verificationReason": "为什么推荐这些方式",
  "boundaryHints": "边界情况，多个点可写成多行",
  "source": "可选，来源标识"
}

推荐规则：
- 纯逻辑/阈值/权限/幂等：优先 code_review
- 数值计算/状态变更/精度：优先 code_review + api_test
- 前后端联动/交互/展示一致性：优先 ui_test，必要时配合 api_test/code_review
- P0 资金、安全、核心交易链路：倾向组合验证

数量要求：
- 尽量输出 5-12 条高质量契约
- 宁可少一些，也不要泛泛而谈`;
}

function parseDrafts(text: string): GeneratedContractDraft[] {
    const match = text.match(/\[[\s\S]*\]/);
    if (!match) return [];
    try {
        const arr = JSON.parse(match[0]) as unknown[];
        if (!Array.isArray(arr)) return [];
        return arr
            .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
            .map((item) => ({
                title: String(item.title ?? '').trim(),
                module: String(item.module ?? '').trim(),
                level: String(item.level ?? 'P1').trim() || 'P1',
                rule: String(item.rule ?? '').trim(),
                verificationMethods: Array.isArray(item.verificationMethods)
                    ? item.verificationMethods
                          .map((v) => String(v).trim())
                          .filter((v) =>
                              ['code_review', 'api_test', 'ui_test'].includes(v)
                          )
                    : [],
                verificationReason: String(item.verificationReason ?? '').trim(),
                boundaryHints: String(item.boundaryHints ?? '').trim(),
                source:
                    item.source === undefined || item.source === null
                        ? undefined
                        : String(item.source).trim(),
            }))
            .filter((item) => item.title && item.module && item.rule)
            .map((item) => ({
                ...item,
                verificationMethods:
                    item.verificationMethods.length > 0 ? item.verificationMethods : ['code_review'],
            }));
    } catch {
        return [];
    }
}

function isFileLike(input: unknown): input is UploadedFileLike {
    return Boolean(
        input &&
        typeof input === 'object' &&
        'arrayBuffer' in input &&
        typeof (input as UploadedFileLike).arrayBuffer === 'function'
    );
}

function sanitizeFilename(name: string) {
    return (name || '未命名文件').replace(/[/\\]/g, '').replace(/^\.+/, '').slice(0, 160) || '未命名文件';
}

function fileExtension(name: string) {
    const match = sanitizeFilename(name).toLowerCase().match(/\.([a-z0-9]+)$/);
    return match ? `.${match[1]}` : '';
}

function formatBytes(size: number) {
    if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)}MB`;
    if (size >= 1024) return `${(size / 1024).toFixed(1)}KB`;
    return `${size}B`;
}

function truncateText(text: string, maxChars: number) {
    if (text.length <= maxChars) return text;
    return `${text.slice(0, maxChars)}\n\n[内容过长，已截断 ${text.length - maxChars} 字]`;
}

function normalizeExtractedText(text: string) {
    return text
        .replace(/\u0000/g, '')
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{4,}/g, '\n\n\n')
        .trim();
}

function isTextFile(type: string, ext: string) {
    return (
        type.startsWith('text/') ||
        [
            '.txt',
            '.md',
            '.markdown',
            '.json',
            '.csv',
            '.tsv',
            '.yaml',
            '.yml',
            '.html',
            '.htm',
            '.xml',
            '.log',
        ].includes(ext)
    );
}

function isSpreadsheetFile(type: string, ext: string) {
    return (
        [
            '.xls',
            '.xlsx',
            '.xlsm',
        ].includes(ext) ||
        type.includes('spreadsheet') ||
        type.includes('excel')
    );
}

function xmlEntitiesToText(input: string) {
    return input
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'");
}

function readZipEntries(buffer: Buffer): Map<string, Buffer> {
    const entries = new Map<string, Buffer>();
    const minOffset = Math.max(0, buffer.length - 65557);
    let eocdOffset = -1;
    for (let offset = buffer.length - 22; offset >= minOffset; offset -= 1) {
        if (buffer.readUInt32LE(offset) === 0x06054b50) {
            eocdOffset = offset;
            break;
        }
    }
    if (eocdOffset < 0) return entries;

    const centralDirSize = buffer.readUInt32LE(eocdOffset + 12);
    const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
    let pointer = centralDirOffset;
    const end = centralDirOffset + centralDirSize;

    while (pointer + 46 <= end && pointer + 46 <= buffer.length) {
        if (buffer.readUInt32LE(pointer) !== 0x02014b50) break;
        const method = buffer.readUInt16LE(pointer + 10);
        const compressedSize = buffer.readUInt32LE(pointer + 20);
        const fileNameLength = buffer.readUInt16LE(pointer + 28);
        const extraLength = buffer.readUInt16LE(pointer + 30);
        const commentLength = buffer.readUInt16LE(pointer + 32);
        const localHeaderOffset = buffer.readUInt32LE(pointer + 42);
        const nameStart = pointer + 46;
        const name = buffer.subarray(nameStart, nameStart + fileNameLength).toString('utf8');

        if (
            localHeaderOffset + 30 <= buffer.length &&
            buffer.readUInt32LE(localHeaderOffset) === 0x04034b50
        ) {
            const localNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
            const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28);
            const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
            const dataEnd = dataStart + compressedSize;
            if (dataEnd <= buffer.length) {
                const compressed = buffer.subarray(dataStart, dataEnd);
                try {
                    if (method === 0) entries.set(name, Buffer.from(compressed));
                    if (method === 8) entries.set(name, inflateRawSync(compressed));
                } catch {
                    // 跳过无法解压的 ZIP 条目
                }
            }
        }

        pointer = nameStart + fileNameLength + extraLength + commentLength;
    }

    return entries;
}

function extractDocxText(buffer: Buffer) {
    const entries = readZipEntries(buffer);
    const xmlFiles = [
        'word/document.xml',
        ...Array.from(entries.keys()).filter((name) => /^word\/(header|footer)\d+\.xml$/.test(name)),
    ];
    const parts = xmlFiles
        .map((name) => entries.get(name)?.toString('utf8') || '')
        .filter(Boolean)
        .map((xml) =>
            xmlEntitiesToText(
                xml
                    .replace(/<w:tab\/>/g, '\t')
                    .replace(/<w:br\/>/g, '\n')
                    .replace(/<\/w:p>/g, '\n')
                    .replace(/<[^>]+>/g, '')
            )
        );
    return normalizeExtractedText(parts.join('\n'));
}

function decodePdfLiteral(input: string) {
    return input
        .slice(1, -1)
        .replace(/\\([nrtbf()\\])/g, (_match, token: string) => {
            const map: Record<string, string> = {
                n: '\n',
                r: '\r',
                t: '\t',
                b: '\b',
                f: '\f',
                '(': '(',
                ')': ')',
                '\\': '\\',
            };
            return map[token] ?? token;
        })
        .replace(/\\([0-7]{1,3})/g, (_match, octal: string) =>
            String.fromCharCode(Number.parseInt(octal, 8))
        );
}

function decodePdfHex(input: string) {
    const hex = input.replace(/[<>\s]/g, '');
    if (hex.length < 2) return '';
    const bytes: number[] = [];
    for (let i = 0; i < hex.length - 1; i += 2) {
        bytes.push(Number.parseInt(hex.slice(i, i + 2), 16));
    }
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
        let text = '';
        for (let i = 2; i < bytes.length - 1; i += 2) {
            text += String.fromCharCode((bytes[i] << 8) + bytes[i + 1]);
        }
        return text;
    }
    return Buffer.from(bytes).toString('utf8');
}

function extractPdfText(buffer: Buffer) {
    const raw = buffer.toString('latin1');
    const chunks: string[] = [];
    for (const match of Array.from(raw.matchAll(/(\((?:\\.|[^\\)]){2,}\))\s*Tj/g))) {
        chunks.push(decodePdfLiteral(match[1]));
    }
    for (const match of Array.from(raw.matchAll(/(<[0-9A-Fa-f\s]{4,}>)\s*Tj/g))) {
        chunks.push(decodePdfHex(match[1]));
    }
    for (const match of Array.from(raw.matchAll(/\[((?:.|\n|\r){0,2000}?)\]\s*TJ/g))) {
        const body = match[1];
        for (const literal of Array.from(body.matchAll(/\((?:\\.|[^\\)]){2,}\)/g))) {
            chunks.push(decodePdfLiteral(literal[0]));
        }
        for (const hex of Array.from(body.matchAll(/<[0-9A-Fa-f\s]{4,}>/g))) {
            chunks.push(decodePdfHex(hex[0]));
        }
    }
    const text = normalizeExtractedText(chunks.join('\n').replace(/[^\S\n]+/g, ' '));
    return text.length >= 20 ? text : '';
}

function extractSpreadsheetText(buffer: Buffer, name: string) {
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const parts = workbook.SheetNames.slice(0, 6).map((sheetName) => {
        const sheet = workbook.Sheets[sheetName];
        const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
        return `# Sheet: ${sheetName}\n${csv}`;
    });
    return normalizeExtractedText(`【表格文件：${name}】\n${parts.join('\n\n')}`);
}

async function extractAttachment(file: UploadedFileLike) {
    const name = sanitizeFilename(file.name || '未命名文件');
    const type = file.type || 'application/octet-stream';
    const size = Number(file.size || 0);
    const ext = fileExtension(name);
    const buffer = Buffer.from(await file.arrayBuffer());

    if (type.startsWith('image/')) {
        return {
            imageDataUrl: `data:${type};base64,${buffer.toString('base64')}`,
            note: `【图片附件】${name}（${formatBytes(size)}）：已作为截图/图片输入，请识别其中的页面元素、字段、规则、交互说明和边界约束。`,
        };
    }

    let text = '';
    try {
        if (isTextFile(type, ext)) {
            text = normalizeExtractedText(new TextDecoder('utf-8', { fatal: false }).decode(buffer));
        } else if (isSpreadsheetFile(type, ext)) {
            text = extractSpreadsheetText(buffer, name);
        } else if (ext === '.docx') {
            text = extractDocxText(buffer);
        } else if (ext === '.pdf' || type === 'application/pdf') {
            text = extractPdfText(buffer);
        }
    } catch {
        text = '';
    }

    if (text) {
        return {
            note: `【文件附件】${name}（${formatBytes(size)}）\n${truncateText(text, MAX_TEXT_PER_FILE_CHARS)}`,
        };
    }

    return {
        note: `【文件附件】${name}（${formatBytes(size)}）：已上传，但当前未能提取正文。请结合文件名判断范围；如该文件包含关键需求，请同时粘贴正文或改用 txt/md/docx/xlsx/pdf 文本型文件。`,
    };
}

async function parseGenerateInput(request: NextRequest): Promise<ParsedGenerateInput> {
    const contentType = request.headers.get('content-type') || '';
    if (!contentType.includes('multipart/form-data')) {
        const body = await request.json();
        return {
            requirement: String(body.requirement || '').trim(),
            source: String(body.source || '').trim(),
            imageDataUrls: Array.isArray(body.images)
                ? body.images.map((item: unknown) => String(item)).filter(Boolean)
                : [],
            attachmentNotes: [],
        };
    }

    const formData = await request.formData();
    const requirement = String(formData.get('requirement') || '').trim();
    const source = String(formData.get('source') || '').trim();
    const fileEntries: unknown[] = [
        ...formData.getAll('attachments'),
        ...formData.getAll('files'),
        ...formData.getAll('file'),
    ];
    const files = fileEntries.filter(isFileLike);

    if (files.length > MAX_ATTACHMENT_COUNT) {
        badRequest(`附件最多支持 ${MAX_ATTACHMENT_COUNT} 个`);
    }

    const totalSize = files.reduce((sum, file) => sum + Number(file.size || 0), 0);
    if (totalSize > MAX_TOTAL_ATTACHMENT_SIZE) {
        badRequest(`附件总大小不能超过 ${formatBytes(MAX_TOTAL_ATTACHMENT_SIZE)}`);
    }

    const imageDataUrls: string[] = [];
    const attachmentNotes: string[] = [];
    for (const file of files) {
        const size = Number(file.size || 0);
        if (size <= 0) {
            badRequest(`附件 ${sanitizeFilename(file.name || '')} 是空文件`);
        }
        if (size > MAX_ATTACHMENT_SIZE) {
            badRequest(`附件 ${sanitizeFilename(file.name || '')} 超过 ${formatBytes(MAX_ATTACHMENT_SIZE)}`);
        }
        const ext = fileExtension(file.name || '');
        if (['.exe', '.bat', '.cmd', '.msi', '.scr'].includes(ext)) {
            badRequest(`不支持该类型文件：${sanitizeFilename(file.name || '')}`);
        }
        const extracted = await extractAttachment(file);
        if (extracted.imageDataUrl) imageDataUrls.push(extracted.imageDataUrl);
        if (extracted.note) attachmentNotes.push(extracted.note);
    }

    return {
        requirement,
        source,
        imageDataUrls,
        attachmentNotes,
    };
}

function buildUserContent(input: ParsedGenerateInput): string {
    const sections = [
        `请基于以下需求提取质量契约草稿，严格输出 JSON 数组。\n\n来源：${
            input.source || '未填写'
        }\n\n需求内容：\n${input.requirement || '未填写，请优先参考附件内容。'}`,
        input.attachmentNotes.length > 0
            ? `附件内容：\n${input.attachmentNotes.join('\n\n')}`
            : '',
        input.imageDataUrls.length > 0
            ? `图片输入：共 ${input.imageDataUrls.length} 张，请结合截图/图片中的文字、界面状态和交互关系提炼质量契约。`
            : '',
    ].filter(Boolean);
    return truncateText(sections.join('\n\n'), MAX_REQUIREMENT_CHARS);
}

export async function POST(request: NextRequest) {
    try {
        const input = await parseGenerateInput(request);
        const hasContent =
            Boolean(input.requirement) ||
            input.attachmentNotes.length > 0 ||
            input.imageDataUrls.length > 0;

        if (!hasContent) {
            return NextResponse.json(
                { error: '请填写需求内容，或上传图片/文件附件' },
                { status: 400 }
            );
        }

        const llmConfig = resolveLlmConfig();

        if (!llmConfig.apiKey) {
            return NextResponse.json(
                { error: buildMissingKeyMessage(llmConfig) },
                { status: 503 }
            );
        }

        const userContent = buildUserContent(input);
        const messages: ChatMessage[] = [
            { role: 'system', content: buildSystemPrompt() },
            input.imageDataUrls.length > 0
                ? {
                      role: 'user',
                      content: [
                          { type: 'text', text: userContent },
                          ...input.imageDataUrls.map((url) => ({
                              type: 'image_url' as const,
                              image_url: { url },
                          })),
                      ],
                  }
                : {
                      role: 'user',
                      content: userContent,
                  },
        ];

        const response = await fetch(resolveApiUrl(llmConfig.apiBase), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${llmConfig.apiKey}`,
            },
            body: JSON.stringify({
                model: input.imageDataUrls.length > 0 ? llmConfig.visionModel : llmConfig.model,
                messages,
                temperature: 0.2,
            }),
        });

        const data = (await response.json().catch(() => ({}))) as {
            choices?: Array<{ message?: { content?: string } }>;
            error?: { message?: string; code?: string };
            message?: string;
        };

        if (!response.ok || data.error) {
            const message = data.error?.message || data.message || `HTTP ${response.status}`;
            return NextResponse.json(
                {
                    error: buildLlmErrorMessage({
                        message,
                        status: response.status,
                        config: llmConfig,
                    }),
                },
                { status: 502 }
            );
        }

        const content = data.choices?.[0]?.message?.content?.trim() ?? '';
        const drafts = parseDrafts(content).map((item) => ({
            ...item,
            source: item.source || input.source || undefined,
        }));

        if (drafts.length === 0) {
            return NextResponse.json(
                { error: '未能从模型输出中解析出质量契约草稿' },
                { status: 422 }
            );
        }

        return NextResponse.json({ drafts });
    } catch (e) {
        if (e instanceof BadRequestError) {
            return NextResponse.json({ error: e.message }, { status: 400 });
        }
        console.error('quality-contracts generate error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
