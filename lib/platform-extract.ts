/**
 * 从需求/用例标题中提取平台名称
 * 规则：标题以【xxx】开头时，提取 xxx 并映射为标准平台名
 * 示例：【抖店】支持新类型活动 → 抖音
 *
 * inferPlatformFromTaskName：新建测试未选手动平台时，从任务名称解析为 API 用的 platform 枚举（douyin/jd/…）
 */

const PLATFORM_ALIAS: Record<string, string> = {
    '抖店': '抖音',
    '抖音': '抖音',
    'douyin': '抖音',
    '京东': '京东',
    'jd': '京东',
    '京东微应用': '京东微应用',
    'jd-micro': '京东微应用',
    '微信小店': '微信小店',
    'wechat': '微信小店',
    '快手': '快手',
    'kuaishou': '快手',
    '拼多多': '拼多多',
    'pinduoduo': '拼多多',
    '小红书': '小红书',
    'xhs': '小红书',
    '多店铺': '多店铺',
    'tbgr': 'tbgr',
};

/**
 * 从标题中提取【xxx】并映射为平台名；无匹配则返回 null
 * 若 xxx 不在映射表中，原样返回（如【多店铺】→ 多店铺）
 */
export function extractPlatformFromTitle(title: string | null | undefined): string | null {
    if (!title) return null;
    const match = title.match(/^【([^】]+)】/);
    if (!match) return null;
    const raw = match[1].trim();
    return PLATFORM_ALIAS[raw] ?? raw;
}

/** 展示用中文/别名 → test-runs / Playwright 使用的 platform 字段值 */
const PLATFORM_LABEL_TO_VALUE: Record<string, string> = {
    抖音: 'douyin',
    小红书: 'xhs',
    京东: 'jd',
    京东微应用: 'jd-micro',
    微信小店: 'wechat',
    快手: 'kuaishou',
    拼多多: 'pinduoduo',
};

/**
 * 从任务名称推断平台（未下拉选择时使用）
 * 优先【xxx】前缀；否则按关键词匹配（长词优先，如「京东微」先于「京东」）
 */
const TASK_NAME_PLATFORM_RULES: Array<{ pattern: RegExp; value: string }> = [
    { pattern: /京东微应用|京东微/, value: 'jd-micro' },
    { pattern: /京东/, value: 'jd' },
    { pattern: /小红书/, value: 'xhs' },
    { pattern: /微信小店/, value: 'wechat' },
    { pattern: /拼多多/, value: 'pinduoduo' },
    { pattern: /快手/, value: 'kuaishou' },
    { pattern: /抖店|抖音/, value: 'douyin' },
];

export function inferPlatformFromTaskName(taskName: string | null | undefined): string | null {
    if (!taskName?.trim()) {
        return null;
    }
    const t = taskName.trim();
    const fromBracket = extractPlatformFromTitle(t);
    if (fromBracket) {
        const mapped = PLATFORM_LABEL_TO_VALUE[fromBracket];
        if (mapped) {
            return mapped;
        }
    }
    for (const { pattern, value } of TASK_NAME_PLATFORM_RULES) {
        if (pattern.test(t)) {
            return value;
        }
    }
    return null;
}

/**
 * 从用例标题、platformNote 猜测 Playwright platform（导入/生成时填充 steps 路径）
 */
export function guessPlatformFromCaseMeta(
    title: string | null | undefined,
    platformNote?: string | null,
): string | null {
    const note = platformNote?.trim() || '';
    if (note.includes('京东微') || note === '京东微应用') {
        return 'jd-micro';
    }
    if (note.includes('京东')) {
        return 'jd';
    }
    if (note.includes('小红书')) {
        return 'xhs';
    }
    const t = title || '';
    if (/京东微应用|京东微/.test(t)) {
        return 'jd-micro';
    }
    if (/京东/.test(t)) {
        return 'jd';
    }
    if (/小红书/.test(t)) {
        return 'xhs';
    }
    const bracket = extractPlatformFromTitle(t);
    if (bracket === '京东微应用') {
        return 'jd-micro';
    }
    if (bracket === '京东') {
        return 'jd';
    }
    if (bracket === '小红书') {
        return 'xhs';
    }
    return null;
}
