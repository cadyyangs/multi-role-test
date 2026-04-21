/**
 * 钉钉在线表格导入工具
 * 通过 Playwright 复用用户提供的登录态，自动打开在线表格并下载为 Excel，
 * 再交给知识库导入层按表头与内容归一化，适用于在线钉钉表格同步到本地知识库。
 */
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as XLSX from 'xlsx';
import { createImportedRuleDraft, type ImportedRuleDraft } from '@/lib/rule-import';
import { type RuleTypeTab, normalizeRuleTypeTab } from '@/lib/rule-type-tabs';
import type { Page, Frame } from 'playwright';

const DEFAULT_TIMEOUT_MS = 120000;

type DownloadedSheetResult = {
    drafts: ImportedRuleDraft[];
    workbookSheetNames: string[];
};

export type DownloadedWorkbookResult = {
    buffer: Buffer;
    workbookSheetNames: string[];
};

type StructuredSheetRow = {
    row: Record<string, unknown>;
    sourceRowIndex: number;
};

const HEADER_HINTS = ['平台', '功能', '标题', '规则', '类型', '场景', '问题', '原因', '解决方式', '备注', '贴图', '知识点'];

function parseCookieString(cookie: string) {
    return cookie
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)
        .map((pair) => {
            const equalIndex = pair.indexOf('=');
            const name = equalIndex >= 0 ? pair.slice(0, equalIndex).trim() : pair.trim();
            const value = equalIndex >= 0 ? pair.slice(equalIndex + 1).trim() : '';

            return {
                name,
                value,
                domain: '.dingtalk.com',
                path: '/',
                httpOnly: false,
                secure: true,
                sameSite: 'Lax' as const,
            };
        });
}

async function clickVisibleExactText(page: Page, frame: Frame, text: string) {
    const targetRect = await frame.evaluate((targetText: string) => {
        const normalizeText = (value: string | null | undefined) =>
            (value || '')
                .replace(/[\u00a0\u2000-\u200f\u2028-\u202f\u205f\u3000]/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();

        const isVisible = (element: Element) => {
            const rect = element.getBoundingClientRect();
            const style = window.getComputedStyle(element);
            return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
        };

        const nodes = Array.from(document.querySelectorAll('button, [role="button"], div, span'));
        const normalizedTargetText = normalizeText(targetText);
        const visibleNodes = nodes.filter((node) => isVisible(node));
        const exactMatches = visibleNodes.filter((node) => normalizeText(node.textContent) === normalizedTargetText);
        const containsMatches = visibleNodes.filter((node) => normalizeText(node.textContent).includes(normalizedTargetText));
        const target = exactMatches[0] || containsMatches[0];

        if (!target) {
            return null;
        }

        const rect = target.getBoundingClientRect();
        return {
            x: rect.x + rect.width / 2,
            y: rect.y + rect.height / 2,
        };
    }, text);

    if (!targetRect) {
        throw new Error(`未找到可点击的钉钉按钮：${text}`);
    }

    const iframeLocator = page.locator('iframe[src*="/spreadsheetv2/"]').first();
    const iframeBox = await iframeLocator.boundingBox();

    if (!iframeBox) {
        throw new Error('未找到钉钉表格 iframe 的可视区域');
    }

    await page.mouse.move(iframeBox.x + targetRect.x, iframeBox.y + targetRect.y);
    await page.mouse.down();
    await page.mouse.up();
}

async function openExportMenu(page: Page, frame: Frame) {
    try {
        await frame.getByText('菜单', { exact: true }).last().click({ force: true, timeout: 15000 });
        await frame.waitForTimeout(600);
        await frame.getByTestId('ContextMenuWrap_table').click({ force: true, timeout: 15000 });
        await frame.waitForTimeout(400);
        await frame.getByTestId('ContextMenuWrap__table_exportSub').click({ force: true, timeout: 15000 });
        await frame.waitForTimeout(400);
    } catch {
        // 兜底到基于可见文本和坐标的点击，避免钉钉菜单层级变动时完全不可用。
        await clickVisibleExactText(page, frame, '菜单');
        await frame.waitForTimeout(1000);
        await clickVisibleExactText(page, frame, '表格');
        await frame.waitForTimeout(600);
        await clickVisibleExactText(page, frame, '下载为');
        await frame.waitForTimeout(600);
    }
}

function workbookToDrafts(buffer: Buffer, sourceUrl: string, targetTab?: RuleTypeTab): DownloadedSheetResult {
    const workbook = XLSX.read(buffer, { type: 'buffer', bookFiles: true });
    const drafts: ImportedRuleDraft[] = [];

    workbook.SheetNames.forEach((sheetName, sheetIndex) => {
        const matchedType = normalizeRuleTypeTab(sheetName);
        if (!matchedType || (targetTab && matchedType !== targetTab)) {
            return;
        }

        const worksheet = workbook.Sheets[sheetName];
        if (!worksheet) {
            return;
        }

        const imageMap = extractSheetImageMap(workbook, sheetIndex);
        const rawRows = XLSX.utils.sheet_to_json<(string | number | boolean | null)[]>(worksheet, {
            header: 1,
            defval: '',
        });
        const structuredRows = normalizeSheetRows(rawRows, imageMap);

        structuredRows.forEach(({ row, sourceRowIndex }, rowIndex) => {
            const draft = createImportedRuleDraft(
                {
                    工作表: matchedType,
                    ...row,
                },
                sourceRowIndex,
                sourceUrl
            );

            if (draft) {
                drafts.push(draft);
            }
        });
    });

    return {
        drafts,
        workbookSheetNames: workbook.SheetNames,
    };
}

function normalizeCellText(value: unknown): string {
    return String(value ?? '')
        .replace(/\u00a0/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function scoreHeaderRow(row: unknown[]): number {
    const texts = row.map((cell) => normalizeCellText(cell)).filter(Boolean);
    if (texts.length < 2) {
        return -1;
    }

    const hintMatches = texts.filter((text) => HEADER_HINTS.some((hint) => text.includes(hint))).length;
    const longCellCount = texts.filter((text) => text.length > 30).length;
    const avgLength = texts.reduce((sum, text) => sum + text.length, 0) / texts.length;

    return hintMatches * 10 + texts.length * 2 - longCellCount * 4 - Math.max(0, avgLength - 12);
}

function ensureUniqueHeaders(row: unknown[]): string[] {
    const used = new Map<string, number>();

    return row.map((cell, index) => {
        const base = normalizeCellText(cell) || `__EMPTY_${index}`;
        const currentCount = used.get(base) ?? 0;
        used.set(base, currentCount + 1);
        return currentCount === 0 ? base : `${base}_${currentCount}`;
    });
}

function normalizeSheetRows(rows: unknown[][], imageMap: Map<number, Map<number, string[]>>): StructuredSheetRow[] {
    const candidateRows = rows.slice(0, 10);
    let bestHeaderIndex = 0;
    let bestScore = -1;

    candidateRows.forEach((row, index) => {
        const score = scoreHeaderRow(row);
        if (score > bestScore) {
            bestScore = score;
            bestHeaderIndex = index;
        }
    });

    const headers = ensureUniqueHeaders(rows[bestHeaderIndex] || []);
    const dataRows = rows.slice(bestHeaderIndex + 1);

    return dataRows
        .map((row, relativeIndex) => {
            const sourceRowIndex = bestHeaderIndex + relativeIndex + 1;
            const rowImages = imageMap.get(sourceRowIndex) || new Map<number, string[]>();
            const values = headers.map((_, index) => {
                const baseValue = row[index] ?? '';
                const imageSources = rowImages.get(index) ?? [];

                if (imageSources.length === 0) {
                    return baseValue;
                }

                const textValue = normalizeCellText(baseValue);
                return textValue ? `${textValue}\n${imageSources.join('\n')}` : imageSources.join('\n');
            });
            const hasAnyValue = values.some((value) => normalizeCellText(value));

            if (!hasAnyValue) {
                return null;
            }

            return {
                row: Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ''])),
                sourceRowIndex,
            };
        })
        .filter(Boolean) as StructuredSheetRow[];
}

function getWorkbookFileBuffer(workbook: XLSX.WorkBook, filePath: string): Buffer | null {
    const files = (workbook as XLSX.WorkBook & {
        files?: Record<string, { content?: Buffer | Uint8Array | string }>;
    }).files;
    const file = files?.[filePath];
    if (!file?.content) {
        return null;
    }

    return Buffer.isBuffer(file.content) ? file.content : Buffer.from(file.content);
}

function getWorkbookFileText(workbook: XLSX.WorkBook, filePath: string): string {
    const buffer = getWorkbookFileBuffer(workbook, filePath);
    return buffer ? buffer.toString('utf8') : '';
}

function resolveZipPath(basePath: string, relativePath: string): string {
    const normalizedBase = basePath.split('/').slice(0, -1);
    const parts = relativePath.split('/');

    for (const part of parts) {
        if (!part || part === '.') {
            continue;
        }
        if (part === '..') {
            normalizedBase.pop();
            continue;
        }
        normalizedBase.push(part);
    }

    return normalizedBase.join('/');
}

function parseRelationshipTargets(xmlText: string): Map<string, string> {
    const result = new Map<string, string>();
    const regex = /<Relationship\b[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"[^>]*>/g;

    for (const match of Array.from(xmlText.matchAll(regex))) {
        result.set(match[1], match[2]);
    }

    return result;
}

function mimeTypeFromPath(filePath: string): string {
    const ext = filePath.split('.').pop()?.toLowerCase();

    switch (ext) {
        case 'png':
            return 'image/png';
        case 'jpg':
        case 'jpeg':
            return 'image/jpeg';
        case 'gif':
            return 'image/gif';
        case 'webp':
            return 'image/webp';
        case 'bmp':
            return 'image/bmp';
        case 'svg':
            return 'image/svg+xml';
        default:
            return 'application/octet-stream';
    }
}

function extractSheetImageMap(workbook: XLSX.WorkBook, sheetIndex: number): Map<number, Map<number, string[]>> {
    const result = new Map<number, Map<number, string[]>>();
    const worksheetPath = `xl/worksheets/sheet${sheetIndex + 1}.xml`;
    const worksheetRelPath = `xl/worksheets/_rels/sheet${sheetIndex + 1}.xml.rels`;
    const worksheetRelsXml = getWorkbookFileText(workbook, worksheetRelPath);

    if (!worksheetRelsXml) {
        return result;
    }

    const worksheetRels = parseRelationshipTargets(worksheetRelsXml);
    const drawingRelativePath = Array.from(worksheetRels.entries()).find(([, target]) => target.includes('/drawing'))?.[1];

    if (!drawingRelativePath) {
        return result;
    }

    const drawingPath = resolveZipPath(worksheetPath, drawingRelativePath);
    const drawingXml = getWorkbookFileText(workbook, drawingPath);

    if (!drawingXml) {
        return result;
    }

    const drawingRelPath = drawingPath.replace('xl/drawings/', 'xl/drawings/_rels/') + '.rels';
    const drawingRelsXml = getWorkbookFileText(workbook, drawingRelPath);
    const drawingRels = parseRelationshipTargets(drawingRelsXml);
    const anchorRegex =
        /<xdr:(?:oneCellAnchor|twoCellAnchor)>[\s\S]*?<xdr:from>[\s\S]*?<xdr:col>(\d+)<\/xdr:col>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>[\s\S]*?<a:blip[^>]*r:embed="([^"]+)"/g;

    for (const match of Array.from(drawingXml.matchAll(anchorRegex))) {
        const colIndex = Number(match[1]);
        const rowIndex = Number(match[2]);
        const relationId = match[3];
        const mediaRelativePath = drawingRels.get(relationId);

        if (!mediaRelativePath) {
            continue;
        }

        const mediaPath = resolveZipPath(drawingPath, mediaRelativePath);
        const mediaBuffer = getWorkbookFileBuffer(workbook, mediaPath);

        if (!mediaBuffer) {
            continue;
        }

        const imageSource = `data:${mimeTypeFromPath(mediaPath)};base64,${mediaBuffer.toString('base64')}`;
        const rowImages = result.get(rowIndex) || new Map<number, string[]>();
        const colImages = rowImages.get(colIndex) || [];
        colImages.push(imageSource);
        rowImages.set(colIndex, colImages);
        result.set(rowIndex, rowImages);
    }

    return result;
}

export async function downloadDingTalkSheetWorkbookFromUrl(params: {
    url: string;
    cookie: string;
}): Promise<DownloadedWorkbookResult> {
    const { url, cookie } = params;
    const { chromium } = await import('playwright');

    const browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });

    const context = await browser.newContext({
        acceptDownloads: true,
        ignoreHTTPSErrors: true,
        viewport: { width: 1800, height: 1400 },
    });

    let tempFilePath = '';

    try {
        await context.addCookies(parseCookieString(cookie));
        const page = await context.newPage();
        page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);

        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: DEFAULT_TIMEOUT_MS });
        await page.waitForTimeout(10000);

        const frame = page
            .frames()
            .find((item) => item.name() === 'wiki-new-sheet-iframe' || item.url().includes('/spreadsheetv2/'));

        if (!frame) {
            throw new Error('未找到钉钉在线表格 iframe，请确认链接是否指向在线表格');
        }

        await frame.waitForLoadState('domcontentloaded');
        await frame.waitForTimeout(8000);

        await openExportMenu(page, frame);

        const downloadPromise = page.waitForEvent('download', { timeout: DEFAULT_TIMEOUT_MS });
        try {
            await frame.getByTestId('menu-item-mbt-export-excel').click({ force: true, timeout: 15000 });
        } catch {
            await clickVisibleExactText(page, frame, 'Excel (.xlsx，表格整体)');
        }
        const download = await downloadPromise;

        tempFilePath = path.join(os.tmpdir(), `quality-hub-dingtalk-${Date.now()}.xlsx`);
        await download.saveAs(tempFilePath);

        const buffer = await fs.readFile(tempFilePath);
        const workbook = XLSX.read(buffer, { type: 'buffer', bookFiles: true });
        return {
            buffer,
            workbookSheetNames: workbook.SheetNames,
        };
    } finally {
        if (tempFilePath) {
            await fs.unlink(tempFilePath).catch(() => undefined);
        }
        await context.close().catch(() => undefined);
        await browser.close().catch(() => undefined);
    }
}

export async function importDingTalkSheetFromUrl(params: {
    url: string;
    cookie: string;
    targetTab?: RuleTypeTab;
}): Promise<DownloadedSheetResult> {
    const { url, cookie, targetTab } = params;
    const downloaded = await downloadDingTalkSheetWorkbookFromUrl({ url, cookie });
    return workbookToDrafts(downloaded.buffer, url, targetTab);
}
