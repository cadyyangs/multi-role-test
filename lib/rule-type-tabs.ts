/**
 * 知识库类型分组配置
 * 统一维护列表 Tab 与钉钉工作表名的映射关系，
 * 保证在线导入与前端列表分类使用同一套类型定义。
 */
export const RULE_TYPE_TABS = [
    '失败报错',
    '【问题表现形式】相关知识点',
    '【规则】相关知识点',
] as const;

export type RuleTypeTab = typeof RULE_TYPE_TABS[number];

export function normalizeRuleTypeTab(value: string): RuleTypeTab | '' {
    const normalizedValue = value.trim();

    if (!normalizedValue) {
        return '';
    }

    if (normalizedValue === '【失败报错】' || normalizedValue === '失败报错') {
        return '失败报错';
    }

    if (normalizedValue === '【问题表现形式】相关知识点') {
        return '【问题表现形式】相关知识点';
    }

    if (normalizedValue === '【规则】相关知识点') {
        return '【规则】相关知识点';
    }

    return '';
}
