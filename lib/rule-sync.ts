import { buildRuleTableStorageFields, extractRuleTableFields } from '@/lib/rule-table-fields';
import type { ImportedRuleDraft } from '@/lib/rule-import';
import { normalizeSourceUpdatedAtValue } from '@/lib/rule-import';
import { normalizeRuleTypeTab } from '@/lib/rule-type-tabs';

export type SyncableRule = {
    id?: string;
    code: string;
    title: string;
    platform: string;
    ruleType: string;
    content: string;
    scenarios?: string | null;
};

export type RuleSyncWriteData = ImportedRuleDraft & ReturnType<typeof buildRuleTableStorageFields>;

export type RuleSyncPlan = {
    creates: RuleSyncWriteData[];
    updates: Array<{ id: string; data: RuleSyncWriteData }>;
    duplicateCount: number;
    skippedCount: number;
    incomingCount: number;
};

function normalizeText(value: unknown): string {
    return String(value ?? '')
        .replace(/\u00a0/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

function resolveRuleTab(rule: SyncableRule): string {
    const derivedType = extractRuleTableFields(rule).type;
    return normalizeRuleTypeTab(rule.ruleType) || normalizeRuleTypeTab(derivedType) || rule.ruleType.trim();
}

function buildSignatureParts(rule: SyncableRule): string[] {
    const fields = extractRuleTableFields(rule);
    const normalizedTab = resolveRuleTab(rule);
    const normalizedScenario = normalizeSourceUpdatedAtValue(rule.scenarios || fields.sourceUpdatedAt || fields.remark || '');

    return [
        normalizedTab,
        rule.platform,
        rule.title,
        fields.functionName,
        fields.failureMessage,
        fields.problemForm,
        fields.affectedInfo,
        fields.problemDescription,
        fields.knowledgeType,
        fields.cause || fields.failureReason,
        fields.solution,
        normalizedScenario,
    ]
        .map((item) => normalizeText(item))
        .filter(Boolean);
}

function buildContentDigest(rule: SyncableRule): string {
    return JSON.stringify({
        code: normalizeText(rule.code),
        title: normalizeText(rule.title),
        platform: normalizeText(rule.platform),
        ruleType: normalizeText(resolveRuleTab(rule)),
        content: normalizeText(rule.content),
        scenarios: normalizeText(normalizeSourceUpdatedAtValue(rule.scenarios || '')),
    });
}

export function buildRuleSyncKeys(rule: SyncableRule): string[] {
    const normalizedTab = normalizeText(resolveRuleTab(rule));
    const normalizedPlatform = normalizeText(rule.platform);
    const normalizedCode = normalizeText(rule.code);
    const normalizedTitle = normalizeText(rule.title);
    const fields = extractRuleTableFields(rule);
    const functionName = normalizeText(fields.functionName);
    const failureMessage = normalizeText(fields.failureMessage);
    const problemForm = normalizeText(fields.problemForm);
    const affectedInfo = normalizeText(fields.affectedInfo);
    const knowledgeType = normalizeText(fields.knowledgeType);
    const signature = buildSignatureParts(rule).join('|');
    const keys = new Set<string>();

    if (normalizedCode) {
        keys.add(`code:${normalizedTab}:${normalizedCode}`);
    }

    if (normalizedTitle) {
        keys.add(`title:${normalizedTab}:${normalizedPlatform}:${normalizedTitle}`);
    }

    if (functionName) {
        keys.add(`function:${normalizedTab}:${normalizedPlatform}:${functionName}`);
    }

    if (functionName && failureMessage) {
        keys.add(`failure:${normalizedTab}:${normalizedPlatform}:${functionName}:${failureMessage}`);
    }

    if (functionName && problemForm) {
        keys.add(`problem-form:${normalizedTab}:${normalizedPlatform}:${functionName}:${problemForm}`);
    }

    if (affectedInfo) {
        keys.add(`affected:${normalizedTab}:${normalizedPlatform}:${affectedInfo}`);
    }

    if (knowledgeType && normalizedTitle) {
        keys.add(`knowledge:${normalizedTab}:${normalizedPlatform}:${knowledgeType}:${normalizedTitle}`);
    }

    if (signature) {
        keys.add(`signature:${signature}`);
    }

    return Array.from(keys);
}

export function buildRuleSyncWriteData(rule: ImportedRuleDraft): RuleSyncWriteData {
    return {
        ...rule,
        ...buildRuleTableStorageFields(rule),
    };
}

export function planRuleSync(existingRules: SyncableRule[], incomingRules: ImportedRuleDraft[]): RuleSyncPlan {
    const creates: RuleSyncWriteData[] = [];
    const updates: Array<{ id: string; data: RuleSyncWriteData }> = [];
    const dedupeMap = new Map<string, ImportedRuleDraft>();
    const existingByKey = new Map<string, SyncableRule>();
    let duplicateCount = 0;
    let skippedCount = 0;

    for (const existing of existingRules) {
        if (!existing.id) {
            continue;
        }

        for (const key of buildRuleSyncKeys(existing)) {
            existingByKey.set(key, existing);
        }
    }

    for (const incoming of incomingRules) {
        const keys = buildRuleSyncKeys(incoming);
        const dedupeKey = keys[0] || buildContentDigest(incoming);
        if (dedupeMap.has(dedupeKey)) {
            duplicateCount += 1;
            continue;
        }
        dedupeMap.set(dedupeKey, incoming);
    }

    for (const incoming of Array.from(dedupeMap.values())) {
        const keys = buildRuleSyncKeys(incoming);
        const matchedExisting =
            keys
                .map((key) => existingByKey.get(key))
                .find((item): item is SyncableRule => Boolean(item?.id)) || null;

        if (!matchedExisting?.id) {
            creates.push(buildRuleSyncWriteData(incoming));
            continue;
        }

        if (buildContentDigest(matchedExisting) === buildContentDigest(incoming)) {
            skippedCount += 1;
            continue;
        }

        const writeData = buildRuleSyncWriteData(incoming);
        updates.push({
            id: matchedExisting.id,
            data: writeData,
        });

        const refreshedExisting: SyncableRule = {
            id: matchedExisting.id,
            code: incoming.code,
            title: incoming.title,
            platform: incoming.platform,
            ruleType: incoming.ruleType,
            content: incoming.content,
            scenarios: incoming.scenarios,
        };

        for (const key of buildRuleSyncKeys(refreshedExisting)) {
            existingByKey.set(key, refreshedExisting);
        }
    }

    return {
        creates,
        updates,
        duplicateCount,
        skippedCount,
        incomingCount: incomingRules.length,
    };
}
