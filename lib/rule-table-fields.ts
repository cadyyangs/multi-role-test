/**
 * 规则列表字段提取工具
 * 从知识库规则的 Markdown 内容中提取表格化展示所需字段，
 * 用于知识库列表按“平台 / 功能 / 失败报错 / 失败原因 / 贴图 / 解决方式 / 备注”维度展示与筛选。
 */
import { extractImageUrls, normalizeSourceUpdatedAtValue } from '@/lib/rule-import';
import { normalizeRuleTypeTab } from '@/lib/rule-type-tabs';

type RuleLike = {
    code: string;
    title: string;
    platform: string;
    ruleType: string;
    content: string;
    scenarios?: string | null;
};

export type RuleTableFields = {
    type: string;
    platform: string;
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
    sourceUpdatedAt: string;
};

export type RuleTableStorageFields = {
    tabType: string;
    functionName: string;
    failureMessage: string;
    affectedInfo: string;
    problemForm: string;
    problemDescription: string;
    problemImageUrls: string;
    knowledgeType: string;
    cause: string;
    failureReason: string;
    imageUrls: string;
    solution: string;
    remark: string;
};

const TYPE_CANDIDATES = ['工作表', '类型', '分类'];
const FUNCTION_CANDIDATES = ['功能', '功能点'];
const FAILURE_MESSAGE_CANDIDATES = ['失败报错', '报错信息', '常见问题', '问题表现', '报错', '失败提示'];
const PROBLEM_FORM_CANDIDATES = ['问题表现形式', '问题状态'];
const AFFECTED_INFO_CANDIDATES = ['被影响信息', '淘宝工单编号', '淘宝工单号'];
const PROBLEM_DESCRIPTION_CANDIDATES = ['问题描述', '补充信息', '补充说明'];
const PROBLEM_IMAGE_CANDIDATES = ['问题贴图'];
const KNOWLEDGE_TYPE_CANDIDATES = ['知识点类型'];
const FAILURE_REASON_CANDIDATES = ['失败原因', '问题原因', '原因'];
const CAUSE_CANDIDATES = ['问题原因', '原因', '失败原因'];
const SOLUTION_CANDIDATES = ['解决方式', '解决方案', '处理方式'];
const REMARK_CANDIDATES = ['相关Jira/工单', '相关JIRA/工单', '相关jira/工单', 'Jira/工单', '备注', '说明', '适用场景'];
const SOURCE_UPDATED_AT_CANDIDATES = ['更新时间'];

type ParsedMarkdownField = {
    text: string;
    images: string[];
};

function stripFieldDecoration(value: string): string {
    return value
        .trim()
        .replace(/^[*\s]+/, '')
        .replace(/[*\s]+$/, '')
        .replace(/\u00a0/g, ' ');
}

function normalizeParsedFieldKey(key: string): string {
    const trimmedKey = stripFieldDecoration(key);

    if (trimmedKey.startsWith('问题贴图')) {
        return '问题贴图';
    }

    if (trimmedKey.startsWith('贴图')) {
        return '贴图';
    }

    return trimmedKey;
}

function parseMarkdownFieldMap(content: string): Record<string, ParsedMarkdownField> {
    const lines = content.split('\n');
    const result: Record<string, ParsedMarkdownField> = {};
    let currentKey = '';
    let currentValue: string[] = [];
    let currentImages: string[] = [];

    const flushCurrentField = () => {
        if (!currentKey) {
            return;
        }

        const value = currentValue.join('\n').trim();
        const existing = result[currentKey] || { text: '', images: [] };
        result[currentKey] = {
            text: [existing.text, value].filter(Boolean).join('\n').trim(),
            images: Array.from(new Set([...existing.images, ...currentImages])),
        };

        if (!result[currentKey].text && result[currentKey].images.length === 0) {
            delete result[currentKey];
        }
        currentKey = '';
        currentValue = [];
        currentImages = [];
    };

    for (const line of lines) {
        const fieldMatch = line.match(/^\s*-\s*\*+\s*(.*?)\s*\*+[:：](.*)$/);
        if (fieldMatch) {
            flushCurrentField();
            currentKey = normalizeParsedFieldKey(fieldMatch[1]);
            currentValue = [fieldMatch[2].trim()];
            currentImages = extractImageUrls(fieldMatch[2]);
            continue;
        }

        const sectionMatch = line.match(/^###\s+(.+)$/);
        if (sectionMatch) {
            flushCurrentField();
            currentKey = normalizeParsedFieldKey(sectionMatch[1]);
            continue;
        }

        if (/^##\s+/.test(line)) {
            flushCurrentField();
            continue;
        }

        if (currentKey) {
            currentImages.push(...extractImageUrls(line));
            if (!/^!\[/.test(line.trim())) {
                currentValue.push(line.trim());
            }
        }
    }

    flushCurrentField();
    return result;
}

function pickFirstValue(fieldMap: Record<string, string>, candidates: string[], fallback = ''): string {
    for (const key of candidates) {
        const value = fieldMap[key]?.trim();
        if (value) {
            return value;
        }
    }

    return fallback;
}

export function extractRuleTableFields(rule: RuleLike): RuleTableFields {
    const parsedFieldMap = parseMarkdownFieldMap(rule.content);
    const textFieldMap = Object.fromEntries(
        Object.entries(parsedFieldMap).map(([key, value]) => [key, value.text])
    ) as Record<string, string>;
    const rawType = pickFirstValue(textFieldMap, TYPE_CANDIDATES, rule.ruleType);
    const normalizedType = normalizeRuleTypeTab(rawType) || rawType;
    const isTbgrTab = normalizedType === 'tbgr属性报错' || normalizedType === 'tbgr活动报名';
    const problemImageUrls = Array.from(
        new Set(PROBLEM_IMAGE_CANDIDATES.flatMap((key) => parsedFieldMap[key]?.images || []))
    );
    const imageUrls = Array.from(new Set((parsedFieldMap['贴图']?.images || []).concat(extractImageUrls(rule.content))));
    const sourceUpdatedAt = normalizeSourceUpdatedAtValue(
        pickFirstValue(textFieldMap, SOURCE_UPDATED_AT_CANDIDATES, isTbgrTab ? rule.scenarios || '' : '')
    );

    return {
        type: normalizedType,
        platform: pickFirstValue(textFieldMap, ['平台'], rule.platform || '未分类'),
        functionName: pickFirstValue(textFieldMap, FUNCTION_CANDIDATES),
        failureMessage: pickFirstValue(textFieldMap, FAILURE_MESSAGE_CANDIDATES),
        problemForm: pickFirstValue(textFieldMap, PROBLEM_FORM_CANDIDATES),
        affectedInfo: pickFirstValue(textFieldMap, AFFECTED_INFO_CANDIDATES),
        problemDescription: pickFirstValue(textFieldMap, PROBLEM_DESCRIPTION_CANDIDATES),
        problemImageUrls,
        knowledgeType: pickFirstValue(textFieldMap, KNOWLEDGE_TYPE_CANDIDATES),
        cause: pickFirstValue(textFieldMap, CAUSE_CANDIDATES),
        failureReason: pickFirstValue(textFieldMap, FAILURE_REASON_CANDIDATES),
        imageUrls,
        solution: pickFirstValue(textFieldMap, SOLUTION_CANDIDATES),
        remark: pickFirstValue(textFieldMap, REMARK_CANDIDATES, isTbgrTab ? '' : rule.scenarios || ''),
        sourceUpdatedAt,
    };
}

export function buildRuleTableStorageFields(rule: RuleLike): RuleTableStorageFields {
    const fields = extractRuleTableFields(rule);
    const normalizedTabType = normalizeRuleTypeTab(fields.type) || normalizeRuleTypeTab(rule.ruleType);

    return {
        tabType: normalizedTabType || fields.type || rule.ruleType || '多平台失败报错',
        functionName: fields.functionName,
        failureMessage: fields.failureMessage,
        affectedInfo: fields.affectedInfo,
        problemForm: fields.problemForm,
        problemDescription: fields.problemDescription,
        problemImageUrls: JSON.stringify(fields.problemImageUrls),
        knowledgeType: fields.knowledgeType,
        cause: fields.cause,
        failureReason: fields.failureReason,
        imageUrls: JSON.stringify(fields.imageUrls),
        solution: fields.solution,
        remark: fields.remark,
    };
}

export function parseStoredImageUrls(value: string): string[] {
    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : [];
    } catch {
        return [];
    }
}
