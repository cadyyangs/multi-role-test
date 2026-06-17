/**
 * 测试执行相关的下拉选项统一定义
 * 所有涉及平台、环境、测试类型、状态的页面均从此处引用，确保一致性
 */

export interface FilterOption {
    value: string;
    label: string;
}

/** 平台选项（不含"全部"占位项） */
export const PLATFORMS: FilterOption[] = [
    { value: 'douyin', label: '抖音' },
    { value: 'xhs', label: '小红书' },
    { value: 'jd', label: '京东' },
    { value: 'jd-micro', label: '京东微应用' },
    { value: 'wechat', label: '微信小店' },
    { value: 'kuaishou', label: '快手' },
    { value: 'pinduoduo', label: '拼多多' },
];

/** 环境选项（不含"全部"占位项） */
export const ENVIRONMENTS: FilterOption[] = [
    { value: 'dev', label: 'dev' },
    { value: 'stage', label: 'stage' },
    { value: 'pro', label: 'pro' },
];

/** 与 Prisma / API 约定的 multi-role-test：本机 OpenClaw orchestrate.js 编排，非内置 Chromium 用例循环 */
export const MULTI_ROLE_TEST_TYPE_VALUE = 'multi_role_test';

/** Hermes 浏览器探索式测试模式 */
export const HERMES_BROWSER_TEST_TYPE_VALUE = 'hermes-browser';

/**
 * 是否为 multi-role-test 类型（由 lib/multi-role-orchestrator 调用 OpenClaw 工作区）
 */
export function isMultiRoleTestType(testType: string | null | undefined): boolean {
    return testType === MULTI_ROLE_TEST_TYPE_VALUE;
}

/** 测试类型选项（不含"全部"占位项） */
export const TEST_TYPES: FilterOption[] = [
    { value: 'ui', label: 'ui' },
    { value: 'api', label: 'api' },
    /** 跑满内置 Playwright 冒烟用例；不按任务关键词裁剪 */
    { value: 'all', label: 'all（内置全量）' },
    /** OpenClaw multi-role-test 编排（orchestrate.js），任务写入临时需求文件 */
    { value: MULTI_ROLE_TEST_TYPE_VALUE, label: 'multi-role-test（OpenClaw 编排）' },
    /** AI 驱动的浏览器探索式测试 */
    { value: HERMES_BROWSER_TEST_TYPE_VALUE, label: 'Hermes 浏览器（AI 探索式）' },
];

/** 状态选项（不含"全部"占位项） */
export const STATUSES: FilterOption[] = [
    { value: 'running', label: '执行中' },
    { value: 'success', label: '成功' },
    { value: 'failure', label: '失败' },
];

/** 在选项列表前追加"全部"占位项，用于筛选/表单场景 */
export function withAll(options: FilterOption[], allLabel = '全部'): FilterOption[] {
    return [{ value: '', label: allLabel }, ...options];
}

/** 根据平台 value 返回中文展示名；未知时回退为原字符串 */
export function getPlatformLabel(platform: string | null | undefined): string {
    if (!platform?.trim()) {
        return '未指定';
    }
    const v = platform.trim();
    const hit = PLATFORMS.find((p) => p.value === v);
    return hit?.label ?? v;
}
