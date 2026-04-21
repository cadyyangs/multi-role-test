import * as XLSX from 'xlsx';
import { extractRuleTableFields } from '@/lib/rule-table-fields';
import { createImportedRuleDraft, extractImageUrls, normalizeSourceUpdatedAtValue, type ImportedRuleDraft } from '@/lib/rule-import';
import { downloadDingTalkSheetWorkbookFromUrl } from '@/lib/dingtalk-sheet-import';
import { planRuleSync } from '@/lib/rule-sync';
import { getRuleTypeImportSheetNames, normalizeRuleTypeTab, type RuleTypeTab } from '@/lib/rule-type-tabs';
import type { Frame, Page } from 'playwright';

type SheetSnapshot = {
    sheetName: string;
    rawRows: unknown[][];
    headerIndex: number;
    headers: string[];
    lastDataRowIndex: number;
    rowEntries: Array<{
        id: string;
        sourceRowIndex: number;
        row: Record<string, string>;
        draft: ImportedRuleDraft;
    }>;
};

type HeaderResolveResult = {
    matched: boolean;
    value: string;
};

const PLATFORM_CANDIDATES = ['平台', '所属平台', '适用平台', '渠道', 'platform'];
const RULE_TYPE_CANDIDATES = ['工作表', '规则类型', '类型', '分类', 'ruleType', 'type'];
const CODE_CANDIDATES = ['规则编号', '编号', '知识编号', 'ID', 'id', 'code'];
const TITLE_CANDIDATES = ['标题', '规则标题', '名称', '主题', 'title', 'name'];
const FUNCTION_CANDIDATES = ['功能', '功能点'];
const FAILURE_MESSAGE_CANDIDATES = ['失败报错', '报错信息', '常见问题', '问题表现', '报错', '失败提示'];
const PROBLEM_FORM_CANDIDATES = ['问题表现形式', '问题状态'];
const AFFECTED_INFO_CANDIDATES = ['被影响信息', '淘宝工单编号', '淘宝工单号'];
const PROBLEM_DESCRIPTION_CANDIDATES = ['问题描述', '补充信息', '补充说明'];
const PROBLEM_IMAGE_CANDIDATES = ['问题贴图'];
const KNOWLEDGE_TYPE_CANDIDATES = ['知识点类型'];
const CAUSE_CANDIDATES = ['问题原因', '原因', '失败原因'];
const FAILURE_REASON_CANDIDATES = ['失败原因', '问题原因', '原因'];
const RULE_CANDIDATES = ['规则'];
const SOLUTION_CANDIDATES = ['解决方式', '解决方案', '处理方式'];
const REMARK_CANDIDATES = ['相关Jira/工单', '相关JIRA/工单', '相关jira/工单', 'Jira/工单', '备注', '说明', '适用场景', '场景'];
const SOURCE_UPDATED_AT_CANDIDATES = ['更新时间'];
const HEADER_HINTS = ['平台', '功能', '标题', '规则', '类型', '场景', '问题', '原因', '解决方式', '备注', '贴图', '知识点'];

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

function normalizeCellText(value: unknown): string {
    return String(value ?? '')
        .replace(/\u00a0/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function flattenCellValue(value: unknown): string {
    return String(value ?? '')
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((item) => item.trim())
        .filter(Boolean)
        .join(' / ');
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

function detectHeaderIndex(rows: unknown[][]): number {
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

    return bestHeaderIndex;
}

function parseMarkdownFieldMap(content: string): Record<string, string> {
    const lines = content.split('\n');
    const result: Record<string, string[]> = {};
    let currentKey = '';

    const pushLine = (value: string) => {
        if (!currentKey) {
            return;
        }
        result[currentKey] = result[currentKey] || [];
        if (value) {
            result[currentKey].push(value);
        }
    };

    for (const line of lines) {
        const inlineMatch = line.match(/^\s*-\s*\*+\s*(.*?)\s*\*+[:：](.*)$/);
        if (inlineMatch) {
            currentKey = normalizeHeader(inlineMatch[1]);
            pushLine(inlineMatch[2].trim());
            continue;
        }

        const sectionMatch = line.match(/^###\s+(.+)$/);
        if (sectionMatch) {
            currentKey = normalizeHeader(sectionMatch[1]);
            continue;
        }

        if (/^##\s+/.test(line)) {
            currentKey = '';
            continue;
        }

        if (currentKey && !/^!\[/.test(line.trim())) {
            pushLine(line.trim());
        }
    }

    return Object.fromEntries(
        Object.entries(result).map(([key, values]) => [key, values.filter(Boolean).join('\n').trim()])
    );
}

function getSheetSnapshot(buffer: Buffer, targetTab: RuleTypeTab): SheetSnapshot {
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const targetSheetName =
        workbook.SheetNames.find((sheetName) => normalizeRuleTypeTab(sheetName) === targetTab) ||
        workbook.SheetNames.find((sheetName) => getRuleTypeImportSheetNames(targetTab).includes(sheetName));

    if (!targetSheetName) {
        throw new Error(`未在工作簿中找到 ${targetTab} 对应的 sheet`);
    }

    const worksheet = workbook.Sheets[targetSheetName];
    if (!worksheet) {
        throw new Error(`未找到 sheet：${targetSheetName}`);
    }

    const rawRows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
        header: 1,
        defval: '',
        blankrows: true,
    });
    const headerIndex = detectHeaderIndex(rawRows);
    const headers = ensureUniqueHeaders(rawRows[headerIndex] || []);
    const rowEntries = rawRows
        .slice(headerIndex + 1)
        .map((row, relativeIndex) => {
            const sourceRowIndex = headerIndex + relativeIndex + 1;
            const rowRecord = Object.fromEntries(headers.map((header, index) => [header, flattenCellValue(row[index] ?? '')]));
            const draft = createImportedRuleDraft(
                {
                    工作表: targetTab,
                    ...rowRecord,
                },
                sourceRowIndex,
            );

            if (!draft) {
                return null;
            }

            return {
                id: `sheet:${sourceRowIndex}`,
                sourceRowIndex,
                row: rowRecord,
                draft,
            };
        })
        .filter(Boolean) as SheetSnapshot['rowEntries'];
    const lastDataRowIndex = rowEntries.reduce((max, item) => Math.max(max, item.sourceRowIndex), headerIndex);

    return {
        sheetName: targetSheetName,
        rawRows,
        headerIndex,
        headers,
        lastDataRowIndex,
        rowEntries,
    };
}

function isHeaderMatch(header: string, candidates: string[]): boolean {
    const normalizedHeader = normalizeHeader(header).replace(/_\d+$/, '');
    return candidates.some((candidate) => normalizeHeader(candidate) === normalizedHeader);
}

function resolveIndexedImageValue(header: string, images: string[]): string | null {
    const normalizedHeader = normalizeHeader(header).replace(/_\d+$/, '');
    const match = normalizedHeader.match(/^贴图(\d+)$/);
    if (!match) {
        return null;
    }

    const index = Number(match[1]) - 1;
    return images[index] || '';
}

function resolveHeaderValue(header: string, rule: ImportedRuleDraft, currentValue = ''): HeaderResolveResult {
    const fields = extractRuleTableFields(rule);
    const markdownFieldMap = parseMarkdownFieldMap(rule.content);
    const normalizedHeaderKey = normalizeHeader(header).replace(/_\d+$/, '');
    const allImageUrls = Array.from(new Set([...fields.problemImageUrls, ...fields.imageUrls, ...extractImageUrls(rule.content)]));
    const mappedMarkdownValue = flattenCellValue(markdownFieldMap[normalizedHeaderKey] || '');
    const sourceUpdatedAt = normalizeSourceUpdatedAtValue(rule.scenarios || fields.sourceUpdatedAt || '');

    if (isHeaderMatch(header, CODE_CANDIDATES)) {
        return { matched: true, value: rule.code };
    }
    if (isHeaderMatch(header, TITLE_CANDIDATES)) {
        return { matched: true, value: rule.title };
    }
    if (isHeaderMatch(header, PLATFORM_CANDIDATES)) {
        return { matched: true, value: rule.platform };
    }
    if (isHeaderMatch(header, RULE_TYPE_CANDIDATES)) {
        return { matched: true, value: normalizeRuleTypeTab(rule.ruleType) || rule.ruleType };
    }
    if (isHeaderMatch(header, FUNCTION_CANDIDATES)) {
        return { matched: true, value: fields.functionName || mappedMarkdownValue };
    }
    if (isHeaderMatch(header, FAILURE_MESSAGE_CANDIDATES)) {
        return { matched: true, value: fields.failureMessage || mappedMarkdownValue };
    }
    if (isHeaderMatch(header, PROBLEM_FORM_CANDIDATES)) {
        return { matched: true, value: fields.problemForm || mappedMarkdownValue };
    }
    if (isHeaderMatch(header, AFFECTED_INFO_CANDIDATES)) {
        return { matched: true, value: fields.affectedInfo || mappedMarkdownValue };
    }
    if (isHeaderMatch(header, PROBLEM_DESCRIPTION_CANDIDATES)) {
        return { matched: true, value: fields.problemDescription || mappedMarkdownValue };
    }
    if (isHeaderMatch(header, PROBLEM_IMAGE_CANDIDATES)) {
        return { matched: true, value: fields.problemImageUrls.join(' / ') };
    }
    if (isHeaderMatch(header, KNOWLEDGE_TYPE_CANDIDATES)) {
        return { matched: true, value: fields.knowledgeType || mappedMarkdownValue };
    }
    if (isHeaderMatch(header, RULE_CANDIDATES)) {
        return { matched: true, value: mappedMarkdownValue || fields.failureMessage || rule.title };
    }
    if (isHeaderMatch(header, CAUSE_CANDIDATES)) {
        return { matched: true, value: fields.cause || fields.failureReason || mappedMarkdownValue };
    }
    if (isHeaderMatch(header, FAILURE_REASON_CANDIDATES)) {
        return { matched: true, value: fields.failureReason || fields.cause || mappedMarkdownValue };
    }
    if (isHeaderMatch(header, SOLUTION_CANDIDATES)) {
        return { matched: true, value: fields.solution || mappedMarkdownValue };
    }
    if (isHeaderMatch(header, REMARK_CANDIDATES)) {
        return { matched: true, value: rule.scenarios || fields.remark || mappedMarkdownValue };
    }
    if (isHeaderMatch(header, SOURCE_UPDATED_AT_CANDIDATES)) {
        return { matched: true, value: sourceUpdatedAt };
    }
    if (normalizedHeaderKey === '贴图') {
        return { matched: true, value: allImageUrls.join(' / ') };
    }

    const indexedImageValue = resolveIndexedImageValue(header, allImageUrls);
    if (indexedImageValue !== null) {
        return { matched: true, value: indexedImageValue };
    }

    if (mappedMarkdownValue) {
        return { matched: true, value: mappedMarkdownValue };
    }

    return {
        matched: false,
        value: currentValue,
    };
}

function buildRowRecordFromRule(headers: string[], rule: ImportedRuleDraft, currentRow?: Record<string, string>): Record<string, string> {
    return Object.fromEntries(
        headers.map((header) => {
            const existingValue = currentRow?.[header] || '';
            const resolved = resolveHeaderValue(header, rule, existingValue);
            return [header, flattenCellValue(resolved.value)];
        })
    );
}

function rowsToTsv(rows: unknown[][]): string {
    return rows
        .map((row) =>
            row
                .map((cell) =>
                    String(cell ?? '')
                        .replace(/\t/g, ' ')
                        .replace(/\r\n/g, '\n')
                        .replace(/\n/g, ' / ')
                )
                .join('\t')
        )
        .join('\n');
}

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

        const nodes = Array.from(document.querySelectorAll('button, [role="button"], div, span, input'));
        const normalizedTargetText = normalizeText(targetText);
        const visibleNodes = nodes.filter((node) => isVisible(node));
        const exactMatches = visibleNodes.filter((node) => {
            const value = node instanceof HTMLInputElement ? node.value : node.textContent;
            return normalizeText(value) === normalizedTargetText;
        });
        const containsMatches = visibleNodes.filter((node) => {
            const value = node instanceof HTMLInputElement ? node.value : node.textContent;
            return normalizeText(value).includes(normalizedTargetText);
        });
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

async function openSheetFrame(page: Page, url: string) {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForTimeout(10000);
    const frame = page
        .frames()
        .find((item) => item.name() === 'wiki-new-sheet-iframe' || item.url().includes('/spreadsheetv2/'));

    if (!frame) {
        throw new Error('未找到钉钉在线表格 iframe，请确认链接是否指向在线表格');
    }

    await frame.waitForLoadState('domcontentloaded');
    await frame.waitForTimeout(8000);
    return frame;
}

async function activateTargetSheet(page: Page, frame: Frame, sheetName: string) {
    await clickVisibleExactText(page, frame, sheetName);
    await frame.waitForTimeout(1200);
}

async function pasteSheetRows(page: Page, frame: Frame, tsv: string) {
    const canvas = frame.locator('canvas').nth(1);
    await canvas.click({ position: { x: 64, y: 48 }, force: true, timeout: 10000 });
    await frame.waitForTimeout(300);

    const pasted = await frame.evaluate((text: string) => {
        const target = (document.activeElement as HTMLElement | null) || document.body;
        const DataTransferCtor = window.DataTransfer;
        const ClipboardEventCtor = window.ClipboardEvent;

        if (!DataTransferCtor || !ClipboardEventCtor) {
            return false;
        }

        const transfer = new DataTransferCtor();
        transfer.setData('text/plain', text);
        const event = new ClipboardEventCtor('paste', {
            clipboardData: transfer,
            bubbles: true,
            cancelable: true,
        });

        target.dispatchEvent(event);
        if (target !== document.body) {
            document.body.dispatchEvent(event);
        }

        return true;
    }, tsv);

    if (!pasted) {
        throw new Error('未能触发钉钉表格粘贴事件');
    }

    await frame.waitForTimeout(4000);
}

export async function syncRulesToDingTalkSheet(params: {
    url: string;
    cookie: string;
    targetTab: RuleTypeTab;
    rules: ImportedRuleDraft[];
}) {
    const { url, cookie, targetTab, rules } = params;
    const downloaded = await downloadDingTalkSheetWorkbookFromUrl({ url, cookie });
    const snapshot = getSheetSnapshot(downloaded.buffer, targetTab);
    const existingRemoteRules = snapshot.rowEntries.map((item) => ({
        id: item.id,
        code: item.draft.code,
        title: item.draft.title,
        platform: item.draft.platform,
        ruleType: item.draft.ruleType,
        content: item.draft.content,
        scenarios: item.draft.scenarios,
    }));
    const syncPlan = planRuleSync(existingRemoteRules, rules);
    const rowMap = new Map(snapshot.rowEntries.map((item) => [item.id, { ...item.row }]));

    for (const update of syncPlan.updates) {
        const currentRow = rowMap.get(update.id) || {};
        rowMap.set(update.id, buildRowRecordFromRule(snapshot.headers, update.data, currentRow));
    }

    for (const item of syncPlan.creates) {
        const nextId = `sheet:new:${rowMap.size + 1}`;
        rowMap.set(nextId, buildRowRecordFromRule(snapshot.headers, item));
    }

    const orderedRows = [
        ...snapshot.rowEntries.map((item) => rowMap.get(item.id) || item.row),
        ...syncPlan.creates.map((item, index) => rowMap.get(`sheet:new:${snapshot.rowEntries.length + index + 1}`) || buildRowRecordFromRule(snapshot.headers, item)),
    ];
    const trailingRows = snapshot.rawRows.slice(snapshot.lastDataRowIndex + 1);
    const nextRawRows = [
        ...snapshot.rawRows.slice(0, snapshot.headerIndex + 1),
        ...orderedRows.map((row) => snapshot.headers.map((header) => row[header] ?? '')),
        ...trailingRows,
    ];
    const tsv = rowsToTsv(nextRawRows);
    const { chromium } = await import('playwright');
    const browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const context = await browser.newContext({
        ignoreHTTPSErrors: true,
        viewport: { width: 1800, height: 1400 },
    });

    try {
        await context.addCookies(parseCookieString(cookie));
        const page = await context.newPage();
        page.setDefaultTimeout(120000);
        const frame = await openSheetFrame(page, url);
        await activateTargetSheet(page, frame, snapshot.sheetName);
        await pasteSheetRows(page, frame, tsv);
    } finally {
        await context.close().catch(() => undefined);
        await browser.close().catch(() => undefined);
    }

    return {
        sheetName: snapshot.sheetName,
        workbookSheetNames: downloaded.workbookSheetNames,
        createdCount: syncPlan.creates.length,
        updatedCount: syncPlan.updates.length,
        duplicateCount: syncPlan.duplicateCount,
        skippedCount: syncPlan.skippedCount,
    };
}
