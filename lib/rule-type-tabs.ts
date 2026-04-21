/**
 * 知识库类型分组配置
 * 统一维护列表 Tab 与钉钉工作表名的映射关系，
 * 保证在线导入、列表分类和匹配逻辑使用同一套类型定义。
 */
export const RULE_TYPE_TABS = [
    'tbgr属性报错',
    'tbgr活动报名',
    '多平台失败报错',
    '【问题表现形式】相关知识点',
    '【规则】相关知识点',
] as const;

export type RuleTypeTab = typeof RULE_TYPE_TABS[number];

type RuleTypeTabMeta = {
    aliases: string[];
    importSheetNames: string[];
    defaultPlatform?: string;
};

export const RULE_TYPE_TAB_META: Record<RuleTypeTab, RuleTypeTabMeta> = {
    tbgr属性报错: {
        aliases: ['tbgr属性报错', '属性报错'],
        importSheetNames: ['属性报错', 'tbgr属性报错'],
        defaultPlatform: 'tbgr',
    },
    tbgr活动报名: {
        aliases: ['tbgr活动报名', '活动报名（试用看看）', '活动报名'],
        importSheetNames: ['活动报名（试用看看）', '活动报名', 'tbgr活动报名'],
        defaultPlatform: 'tbgr',
    },
    多平台失败报错: {
        aliases: ['多平台失败报错', '多平台失败tab', '【失败报错】', '失败报错'],
        importSheetNames: ['多平台失败报错', '多平台失败tab', '【失败报错】', '失败报错'],
    },
    '【问题表现形式】相关知识点': {
        aliases: ['【问题表现形式】相关知识点'],
        importSheetNames: ['【问题表现形式】相关知识点'],
    },
    '【规则】相关知识点': {
        aliases: ['【规则】相关知识点'],
        importSheetNames: ['【规则】相关知识点'],
    },
};

export function normalizeRuleTypeTab(value: string): RuleTypeTab | '' {
    const normalizedValue = value.trim();

    if (!normalizedValue) {
        return '';
    }

    const matchedEntry = Object.entries(RULE_TYPE_TAB_META).find(([, meta]) =>
        meta.aliases.some((alias) => alias === normalizedValue),
    );

    return (matchedEntry?.[0] as RuleTypeTab | undefined) || '';
}

export function getRuleTypeTabAliases(tab: RuleTypeTab): string[] {
    return RULE_TYPE_TAB_META[tab]?.aliases ?? [tab];
}

export function getRuleTypeImportSheetNames(tab: RuleTypeTab): string[] {
    return RULE_TYPE_TAB_META[tab]?.importSheetNames ?? [tab];
}

export function getRuleTypeDefaultPlatform(tab: RuleTypeTab): string {
    return RULE_TYPE_TAB_META[tab]?.defaultPlatform ?? '未分类';
}

export function isTbgrRuleTypeTab(value: string): boolean {
    const normalized = normalizeRuleTypeTab(value);
    return normalized === 'tbgr属性报错' || normalized === 'tbgr活动报名';
}
