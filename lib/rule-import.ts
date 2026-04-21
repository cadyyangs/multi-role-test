/**
 * 规则知识库导入辅助工具
 * 负责将钉钉表格、Excel、CSV 的表头与行内容归一化为知识库规则草稿，
 * 便于在保留原始字段语义的同时，生成可检索的 Markdown 图文内容。
 */
import { getRuleTypeDefaultPlatform, normalizeRuleTypeTab } from '@/lib/rule-type-tabs';

export type ImportedRuleDraft = {
    code: string;
    title: string;
    platform: string;
    ruleType: string;
    content: string;
    scenarios: string | null;
};

type CellRow = Record<string, unknown>;

const PLATFORM_CANDIDATES = ['平台', '所属平台', '适用平台', '渠道', 'platform'];
const RULE_TYPE_CANDIDATES = ['工作表', '规则类型', '类型', '分类', 'ruleType', 'type'];
const CODE_CANDIDATES = ['规则编号', '编号', '知识编号', 'ID', 'id', 'code'];
const TITLE_CANDIDATES = ['标题', '规则标题', '名称', '主题', 'title', 'name'];
const SCENARIO_CANDIDATES = ['适用场景', '场景', '使用场景', '备注', '说明', 'scenarios'];
const SOURCE_UPDATED_AT_CANDIDATES = ['更新时间'];
const DEFAULT_PLATFORM = '未分类';
const DEFAULT_RULE_TYPE = '业务规则';
const IMAGE_SOURCE_REGEX =
    /https?:\/\/[^\s)]+?\.(?:png|jpe?g|gif|webp|bmp|svg)(?:\?[^\s)]*)?|data:image\/(?:png|jpe?g|gif|webp|bmp|svg\+xml);base64,[A-Za-z0-9+/=]+/gi;
const SPREADSHEET_DATE_MIN = 20000;
const SPREADSHEET_DATE_MAX = 100000;

function stripHeaderDecoration(value: string): string {
    return value
        .trim()
        .replace(/^[*\s]+/, '')
        .replace(/[*\s]+$/, '')
        .replace(/\u00a0/g, ' ');
}

function normalizeHeader(value: string): string {
    return stripHeaderDecoration(value).toLowerCase().replace(/\s+/g, '');
}

function stringifyCellValue(value: unknown): string {
    if (value === null || value === undefined) {
        return '';
    }

    if (typeof value === 'string') {
        return value.trim();
    }

    if (typeof value === 'number' || typeof value === 'boolean') {
        return String(value);
    }

    if (Array.isArray(value)) {
        return value
            .map((item) => stringifyCellValue(item))
            .filter(Boolean)
            .join('、');
    }

    if (typeof value === 'object') {
        try {
            return JSON.stringify(value);
        } catch {
            return '';
        }
    }

    return '';
}

function padDatePart(value: number): string {
    return String(value).padStart(2, '0');
}

function formatSpreadsheetSerialDate(value: number): string | null {
    if (!Number.isFinite(value) || value < SPREADSHEET_DATE_MIN || value > SPREADSHEET_DATE_MAX) {
        return null;
    }

    const milliseconds = Math.round(value * 24 * 60 * 60 * 1000);
    const date = new Date(Date.UTC(1899, 11, 30) + milliseconds);

    if (Number.isNaN(date.getTime())) {
        return null;
    }

    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();
    const hours = date.getUTCHours();
    const minutes = date.getUTCMinutes();
    const seconds = date.getUTCSeconds();
    const datePart = `${year}/${padDatePart(month)}/${padDatePart(day)}`;

    if (hours === 0 && minutes === 0 && seconds === 0) {
        return datePart;
    }

    return `${datePart} ${padDatePart(hours)}:${padDatePart(minutes)}:${padDatePart(seconds)}`;
}

export function normalizeSourceUpdatedAtValue(value: unknown): string {
    const text = stringifyCellValue(value);
    if (!text) {
        return '';
    }

    const directNumber = typeof value === 'number' ? value : Number.NaN;
    const parsedNumber = Number(text);
    const formatted =
        formatSpreadsheetSerialDate(directNumber) ||
        formatSpreadsheetSerialDate(parsedNumber);

    return formatted || text;
}

function normalizeImportedFieldValue(key: string, value: unknown): string {
    if (normalizeHeader(key) === normalizeHeader(SOURCE_UPDATED_AT_CANDIDATES[0])) {
        return normalizeSourceUpdatedAtValue(value);
    }

    return stringifyCellValue(value);
}

function getCellValue(row: CellRow, candidates: string[]): string {
    const candidateSet = new Set(candidates.map(normalizeHeader));
    const keys = Object.keys(row);

    for (const key of keys) {
        if (candidateSet.has(normalizeHeader(key))) {
            const value = stringifyCellValue(row[key]);
            if (value) {
                return value;
            }
        }
    }

    return '';
}

function buildFallbackTitle(row: CellRow): string {
    const pairs = Object.entries(row)
        .map(([key, value]) => [stripHeaderDecoration(key), stringifyCellValue(value)] as const)
        .filter(([, value]) => value);

    if (pairs.length === 0) {
        return '';
    }

    if (pairs.length === 1) {
        return `${pairs[0][0]}：${pairs[0][1]}`;
    }

    return `${pairs[0][0]}：${pairs[0][1]} / ${pairs[1][0]}：${pairs[1][1]}`;
}

function slugify(value: string): string {
    const normalized = value
        .trim()
        .replace(/\s+/g, '-')
        .replace(/[^\w\u4e00-\u9fa5-]/g, '')
        .slice(0, 40);

    return normalized || 'sheet-rule';
}

export function extractImageUrls(value: unknown): string[] {
    const text = stringifyCellValue(value);
    if (!text) {
        return [];
    }

    const matches = text.match(IMAGE_SOURCE_REGEX) ?? [];

    return Array.from(new Set(matches));
}

function stripImageSources(text: string, imageSources: string[]): string {
    if (!text || imageSources.length === 0) {
        return text;
    }

    let output = text;
    for (const source of imageSources) {
        output = output.split(source).join(' ');
    }

    return output.replace(/\s+/g, ' ').trim();
}

function normalizeContentFieldKey(key: string): string {
    const trimmedKey = stripHeaderDecoration(key);
    const normalized = normalizeHeader(trimmedKey);

    if (/^贴图\d+$/.test(normalized)) {
        return '贴图';
    }

    return trimmedKey;
}

function buildMarkdownContent(row: CellRow, sourceUrl?: string): string {
    const groupedFieldMap = new Map<string, { key: string; texts: string[]; images: string[] }>();

    Object.entries(row).forEach(([key, value]) => {
        const normalizedKey = normalizeContentFieldKey(key);
        if (!normalizedKey) {
            return;
        }

        const text = stringifyCellValue(value);
        const images = extractImageUrls(value);
        const current = groupedFieldMap.get(normalizedKey) || {
            key: normalizedKey,
            texts: [],
            images: [],
        };

        if (text) {
            current.texts.push(text);
        }
        if (images.length > 0) {
            current.images.push(...images);
        }

        groupedFieldMap.set(normalizedKey, current);
    });

    const fields = Array.from(groupedFieldMap.values())
        .map((item) => ({
            key: item.key,
            text: Array.from(new Set(item.texts.filter(Boolean))).join('\n'),
            images: Array.from(new Set(item.images)),
        }))
        .filter((item) => item.key && (item.text || item.images.length > 0));

    const lines: string[] = ['## 表格原始字段'];

    for (const field of fields) {
        if (field.images.length > 0) {
            lines.push(`### ${field.key}`);
            const plainText = stripImageSources(field.text, field.images);
            if (plainText) {
                lines.push(plainText);
            }
            lines.push('');
            field.images.forEach((url, index) => {
                lines.push(`![${field.key}-${index + 1}](${url})`);
            });
            lines.push('');
            continue;
        }

        lines.push(`- **${field.key}**：${field.text}`);
    }

    if (sourceUrl) {
        lines.push('');
        lines.push('## 来源');
        lines.push(sourceUrl);
    }

    return lines.join('\n').trim();
}

export function createImportedRuleDraft(row: CellRow, rowIndex: number, sourceUrl?: string): ImportedRuleDraft | null {
    const sanitizedEntries = Object.entries(row).filter(([key]) => key.trim());
    if (sanitizedEntries.length === 0) {
        return null;
    }

    const normalizedRow = Object.fromEntries(
        sanitizedEntries.map(([key, value]) => [key, normalizeImportedFieldValue(key, value)])
    );
    const title = getCellValue(normalizedRow, TITLE_CANDIDATES) || buildFallbackTitle(normalizedRow);

    if (!title) {
        return null;
    }

    const code =
        getCellValue(normalizedRow, CODE_CANDIDATES) ||
        `DINGTALK-${slugify(title)}-${String(rowIndex + 1).padStart(3, '0')}`;
    const platform = getCellValue(normalizedRow, PLATFORM_CANDIDATES) || DEFAULT_PLATFORM;
    const ruleType = getCellValue(normalizedRow, RULE_TYPE_CANDIDATES) || DEFAULT_RULE_TYPE;
    const normalizedTabType = normalizeRuleTypeTab(ruleType);
    const scenarios =
        normalizedTabType === 'tbgr属性报错' || normalizedTabType === 'tbgr活动报名'
            ? getCellValue(normalizedRow, SOURCE_UPDATED_AT_CANDIDATES) || null
            : getCellValue(normalizedRow, SCENARIO_CANDIDATES) || null;
    const resolvedPlatform =
        platform === DEFAULT_PLATFORM && normalizedTabType
            ? getRuleTypeDefaultPlatform(normalizedTabType)
            : platform;

    return {
        code,
        title,
        platform: resolvedPlatform,
        ruleType,
        scenarios,
        content: buildMarkdownContent(normalizedRow, sourceUrl),
    };
}

export function isExistingRuleLike(value: unknown): value is ImportedRuleDraft {
    if (!value || typeof value !== 'object') {
        return false;
    }

    const candidate = value as ImportedRuleDraft;
    return Boolean(candidate.code && candidate.title && candidate.platform && candidate.ruleType && candidate.content);
}
