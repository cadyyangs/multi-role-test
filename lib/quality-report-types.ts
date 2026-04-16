/**
 * 质量分析报告数据结构（PingCode 聚合或演示数据）
 */

export type QualityPeriod =
    | { kind: 'quarter'; year: number; quarter: 1 | 2 | 3 | 4 }
    | { kind: 'half'; year: number; half: 1 | 2 }
    | { kind: 'year'; year: number };

export type IndicatorStatus = 'GREEN' | 'RED';

export interface QualityIndicatorRow {
    name: string;
    currentValue: string;
    previousValue: string;
    compareNote: string;
    status: IndicatorStatus;
}

export interface QualityIncidentRow {
    time: string;
    description: string;
    detail: string;
}

export interface QualityP1BugRow {
    index: number;
    id?: string;
    title?: string;
    url?: string;
    priority: string;
    state?: string;
    platform: string;
    description: string;
    rootCause: string;
}

export interface PrioritySlice {
    label: string;
    count: number;
    percent: number;
}

export interface PlatformRadarPoint {
    label: string;
    value: number;
}

export interface MonthlyTrendPoint {
    month: string;
    count: number;
}

export interface QualityChartsPayload {
    repairRate: number;
    newIntroPercent: number;
    previousRepairRate?: number | null;
    previousNewIntroPercent?: number | null;
    priorityPie: PrioritySlice[];
    previousPriorityPie?: PrioritySlice[];
    platformRadar: PlatformRadarPoint[];
    previousPlatformRadar?: PlatformRadarPoint[];
    monthlyTrend: MonthlyTrendPoint[];
    previousMonthlyTrend?: MonthlyTrendPoint[];
    warningLine: number;
    problemCategoryPie: PrioritySlice[];
    previousProblemCategoryPie?: PrioritySlice[];
    defectTypePie: PrioritySlice[];
    previousDefectTypePie?: PrioritySlice[];
    chartNotes: {
        repair: string;
        newIntro: string;
        priority: string;
        platform: string;
        trend: string;
        problemCategory: string;
        defectType: string;
    };
}

export interface NewIntroBugRow {
    id: string;
    title: string;
    platform: string;
    priority: string;
    state: string;
    url: string;
    createdAt: string;
    description: string;
    /** LLM 根据标题与平台推断的缺陷引入原因 */
    introductionReason: string;
    /** LLM 根据问题推断的防范未然措施 */
    preventionMeasure?: string;
    /** 问题原因（从 PingCode properties.wentiyuanyin 提取） */
    problemReason?: string;
    /** 修复描述问题（从 PingCode properties.xiufumiaoshuwenti 提取） */
    fixDescription?: string;
}

export interface QualityAnalysisSummary {
    /** 核心发现问题（3-5 条） */
    keyFindings: string[];
    /** 风险识别（按高/中/低分级） */
    risks: Array<{ level: '高' | '中' | '低'; description: string }>;
    /** 改进建议（3-5 条可执行建议） */
    recommendations: string[];
    /** 行动计划（具体的下一步行动） */
    actionPlan: Array<{ priority: 'P0' | 'P1' | 'P2'; action: string; owner?: string }>;
    /** 综合评分（0-100） */
    overallScore: number;
    /** 综合评级 */
    overallRating: '优秀' | '良好' | '一般' | '需改进';
}

export interface QualityReportPayload {
    periodLabel: string;
    compareLabel: string | null;
    source: 'pingcode' | 'demo' | 'mixed';
    indicators: QualityIndicatorRow[];
    financialLosses: { summary: string; rows: QualityIncidentRow[] };
    rollbacks: { summary: string; rows: QualityIncidentRow[] };
    p1PlusBugs: { title: string; rows: QualityP1BugRow[] };
    newIntroBugs: { summary: string; rows: NewIntroBugRow[] };
    newIntroNote: string;
    charts: QualityChartsPayload;
    narrative: { title: string; summary: string; bullets: string[] };
    /** LLM 生成的质量分析总结 */
    llmSummary?: QualityAnalysisSummary;
}

/** PingCode 拉取后归一化的缺陷/工作项（字段名可按实际 API 映射） */
export interface PingCodeNormalizedItem {
    id: string;
    title: string;
    createdAt: string;
    /** 状态中文名（用于修复率、排除口径） */
    stateName?: string;
    /** 优先级名称（如"最高"、"较高"） */
    priority?: string;
    /** 优先级 ID（用于精确匹配） */
    priorityId?: string;
    /** 平台/产品（属性或标题推断，用于分布图） */
    platform?: string;
    url?: string;
    /** 问题类型名称（如「线上问题」），来自 type / work_item_type / 自定义属性 */
    issueTypeName?: string;
    /** 是否为终态「已修复/已关闭」等（与 Insight「线上问题修复率」分子口径一致） */
    isResolved?: boolean;
    /** 是否标记为「新引入」（属性或标题） */
    isNewIntro?: boolean;
    /** 是否归类为「代码缺陷」类线上问题（与 Insight「代码缺陷线上问题」对齐） */
    isCodeDefectOnline?: boolean;
    /** 是否计入「已拒绝」「不解决」等排除项 */
    excluded?: boolean;
    /** 问题分类（用于代码缺陷筛选） */
    category?: string;
    /** 标签列表（用于排除资损/回滚） */
    tags?: string[];
    /** 反馈来源 ID（用于用户反馈筛选） */
    feedbackSource?: string;
    /** 问题分类（wentifenlei） */
    problemCategory?: string;
    /** 缺陷类别（bug_type） */
    defectType?: string;
    /** 问题原因（wentiyuanyin） */
    problemReason?: string;
    /** 修复描述问题（xiufumiaoshuwenti） */
    fixDescription?: string;
}
