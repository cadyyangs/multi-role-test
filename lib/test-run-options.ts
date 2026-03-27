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

/** 测试类型选项（不含"全部"占位项） */
export const TEST_TYPES: FilterOption[] = [
    { value: 'ui', label: 'ui' },
    { value: 'api', label: 'api' },
    { value: 'all', label: 'all' },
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
