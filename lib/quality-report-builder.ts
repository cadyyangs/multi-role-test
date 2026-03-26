/**
 * 将 PingCode 归一化工作项聚合为质量报告；口径与 Insight 仪表盘说明对齐（按时间范围拉取工作项后计算）。
 * 参考：有效反馈=线上问题（不含不解决&已拒绝）；图表与指标同源字段。
 */
import type {
    PingCodeNormalizedItem,
    QualityChartsPayload,
    QualityReportPayload,
    QualityIncidentRow,
    QualityP1BugRow,
    QualityIndicatorRow,
} from './quality-report-types';
import { classifyTitle } from './pingcode-workitems';
import { getDemoQualityReport } from './quality-demo-data';
import { monthKeysInRange } from './quality-period';
import { analyzeIntroductionReasons } from './llm-new-intro-reason';

/** Insight「有效反馈问题数」与 defect 工作项可分别提供 */
export type InsightFeedbackCounts = {
    current: number | null;
    previous: number | null;
};

export type BuildQualityReportOptions = {
    /** 已配置 PingCode 且无数据时返回空结构，而非演示数据 */
    skipDemoWhenEmpty?: boolean;
    /** 当前统计区间（用于月趋势月份轴） */
    currentRange?: { start: Date; end: Date };
    /** Insight 报表「线上问题总数（不含不解决&已拒绝）」；有值时覆盖首行有效反馈问题数 */
    insightFeedback?: InsightFeedbackCounts;
};

function filterActive(items: PingCodeNormalizedItem[]): PingCodeNormalizedItem[] {
    return items.filter((i) => !i.excluded);
}

/**
 * 线上问题池：不含已拒绝&不解决。
 * 仅当配置了 PINGCODE_ISSUE_TYPE_NAME 时按名称再筛一层；未配置时不过滤「线上」字样，避免 API 返回「缺陷」等类型名导致池为空。
 */
function onlineIssuePool(items: PingCodeNormalizedItem[]): PingCodeNormalizedItem[] {
    const want = (process.env.PINGCODE_ISSUE_TYPE_NAME || '').trim();
    const base = filterActive(items);
    if (!want) {
        return base;
    }
    return base.filter((i) => {
        if (!i.issueTypeName) {
            return true;
        }
        return i.issueTypeName === want || i.issueTypeName.includes(want);
    });
}

function codeDefectOnlineItems(items: PingCodeNormalizedItem[]): PingCodeNormalizedItem[] {
    const pool = onlineIssuePool(items);
    return pool.filter((i) => {
        if (i.isCodeDefectOnline) {
            return true;
        }
        const t = `${i.issueTypeName || ''} ${i.title}`;
        return /代码缺陷/.test(t) && /线上/.test(t);
    });
}

function p1OnlineItems(items: PingCodeNormalizedItem[]): PingCodeNormalizedItem[] {
    const pool = onlineIssuePool(items);
    return pool.filter(
        (i) =>
            /^P0$/i.test(i.priority || '') ||
            /^P1$/i.test(i.priority || '') ||
            /P0|P1|【P[01]】/.test(i.title),
    );
}

function financialItems(items: PingCodeNormalizedItem[]): PingCodeNormalizedItem[] {
    return onlineIssuePool(items).filter((i) => classifyTitle(i.title).isFinancialLoss);
}

function rollbackItems(items: PingCodeNormalizedItem[]): PingCodeNormalizedItem[] {
    return onlineIssuePool(items).filter((i) => classifyTitle(i.title).isRollback);
}

function repairRatePercent(pool: PingCodeNormalizedItem[]): number {
    if (!pool.length) {
        return 0;
    }
    const resolved = pool.filter((i) => i.isResolved).length;
    return Number(((resolved / pool.length) * 100).toFixed(2));
}

function newIntroRatePercent(pool: PingCodeNormalizedItem[]): { count: number; percent: number } {
    if (!pool.length) {
        return { count: 0, percent: 0 };
    }
    const ni = pool.filter((i) => i.isNewIntro).length;
    const percent = Number(((ni / pool.length) * 100).toFixed(2));
    return { count: ni, percent };
}

function buildPriorityPie(pool: PingCodeNormalizedItem[]): QualityChartsPayload['priorityPie'] {
    if (!pool.length) {
        return [{ label: '无数据', count: 0, percent: 0 }];
    }
    const map = new Map<string, number>();
    for (const i of pool) {
        const label = (i.priority && i.priority.trim()) || '未设置';
        map.set(label, (map.get(label) || 0) + 1);
    }
    const total = pool.length;
    return Array.from(map.entries()).map(([label, count]) => ({
        label,
        count,
        percent: Number(((count / total) * 100).toFixed(2)),
    }));
}

function buildPlatformRadar(pool: PingCodeNormalizedItem[]): QualityChartsPayload['platformRadar'] {
    if (!pool.length) {
        return [{ label: '无数据', value: 0 }];
    }
    const map = new Map<string, number>();
    for (const i of pool) {
        const label = (i.platform && i.platform.trim()) || '未分类';
        map.set(label, (map.get(label) || 0) + 1);
    }
    return Array.from(map.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([label, count]) => ({
            label,
            value: count,
        }));
}

function buildProblemCategoryPie(pool: PingCodeNormalizedItem[]): QualityChartsPayload['problemCategoryPie'] {
    if (!pool.length) {
        return [{ label: '无数据', count: 0, percent: 0 }];
    }
    const map = new Map<string, number>();
    for (const i of pool) {
        const label = (i.problemCategory && i.problemCategory.trim()) || '未分类';
        map.set(label, (map.get(label) || 0) + 1);
    }
    const total = pool.length;
    return Array.from(map.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([label, count]) => ({
            label,
            count,
            percent: Number(((count / total) * 100).toFixed(2)),
        }));
}

function buildDefectTypePie(pool: PingCodeNormalizedItem[]): QualityChartsPayload['defectTypePie'] {
    if (!pool.length) {
        return [{ label: '无数据', count: 0, percent: 0 }];
    }
    const map = new Map<string, number>();
    for (const i of pool) {
        const label = (i.defectType && i.defectType.trim()) || '未分类';
        map.set(label, (map.get(label) || 0) + 1);
    }
    const total = pool.length;
    return Array.from(map.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([label, count]) => ({
            label,
            count,
            percent: Number(((count / total) * 100).toFixed(2)),
        }));
}

function buildMonthlyTrend(
    pool: PingCodeNormalizedItem[],
    rangeStart: Date,
    rangeEnd: Date,
): QualityChartsPayload['monthlyTrend'] {
    const keys = monthKeysInRange(rangeStart, rangeEnd);
    const byMonth = new Map<string, number>();
    for (const k of keys) {
        byMonth.set(k, 0);
    }
    for (const i of pool) {
        const m = i.createdAt.slice(5, 7);
        if (byMonth.has(m)) {
            byMonth.set(m, (byMonth.get(m) || 0) + 1);
        }
    }
    return keys.map((month) => ({ month, count: byMonth.get(month) || 0 }));
}

function warningLineFromTrend(trend: QualityChartsPayload['monthlyTrend']): number {
    if (!trend.length) {
        return 0;
    }
    const counts = trend.map((t) => t.count);
    const max = Math.max(...counts, 1);
    return Math.max(1, Math.ceil(max * 1.2));
}

function buildChartsFromItems(
    currentPool: PingCodeNormalizedItem[],
    previousPool: PingCodeNormalizedItem[],
    rangeStart: Date,
    rangeEnd: Date,
): QualityChartsPayload {
    const repairCur = repairRatePercent(currentPool);
    const repairPrev = repairRatePercent(previousPool);
    const niCur = newIntroRatePercent(currentPool);
    const niPrev = newIntroRatePercent(previousPool);

    const trend = buildMonthlyTrend(currentPool, rangeStart, rangeEnd);
    const wl = warningLineFromTrend(trend);

    return {
        repairRate: repairCur,
        newIntroPercent: niCur.percent,
        priorityPie: buildPriorityPie(currentPool),
        platformRadar: buildPlatformRadar(currentPool),
        problemCategoryPie: buildProblemCategoryPie(currentPool),
        defectTypePie: buildDefectTypePie(currentPool),
        monthlyTrend: trend,
        warningLine: wl,
        chartNotes: {
            repair:
                previousPool.length > 0
                    ? `本期修复率 ${repairCur}%（对比期 ${repairPrev}%）；与 Insight「线上问题修复率」同源口径（终态判定见环境变量说明）`
                    : `本期修复率 ${repairCur}%（未开启对比或无对比期数据）`,
            newIntro:
                previousPool.length > 0
                    ? `新引入 ${niCur.count} 条，占比 ${niCur.percent}%（对比期 ${niPrev.percent}%）`
                    : `新引入 ${niCur.count} 条，占比 ${niCur.percent}%`,
            priority: `按优先级分布（${currentPool.length} 条线上问题，不含已拒绝&不解决）`,
            platform: `平台/产品分布（来自 PingCode 属性或标题推断）`,
            trend: `所选周期内按月统计创建时间（${rangeStart.getFullYear()}-${String(rangeStart.getMonth() + 1).padStart(2, '0')} 至 ${rangeEnd.getFullYear()}-${String(rangeEnd.getMonth() + 1).padStart(2, '0')}）`,
            problemCategory: '问题分类分布',
            defectType: '缺陷类别分布',
        },
    };
}

function compareStatus(cur: number, prev: number, lowerIsGreen: boolean): QualityIndicatorRow['status'] {
    if (cur === prev) {
        return 'GREEN';
    }
    if (lowerIsGreen) {
        return cur <= prev ? 'GREEN' : 'RED';
    }
    return cur >= prev ? 'GREEN' : 'RED';
}

function aggregate(
    current: PingCodeNormalizedItem[],
    previous: PingCodeNormalizedItem[],
    periodLabel: string,
    compareLabel: string,
    rangeStart: Date,
    rangeEnd: Date,
    insightFeedback?: InsightFeedbackCounts | null,
): QualityReportPayload {
    const cPool = onlineIssuePool(current);
    const pPool = onlineIssuePool(previous);

    const curFb =
        insightFeedback?.current != null ? insightFeedback.current : cPool.length;
    const prevFb =
        insightFeedback?.previous != null ? insightFeedback.previous : pPool.length;
    const feedbackFromInsight =
        insightFeedback?.current != null || insightFeedback?.previous != null;

    const curCode = codeDefectOnlineItems(current).length;
    const prevCode = codeDefectOnlineItems(previous).length;

    const repairCur = repairRatePercent(cPool);
    const repairPrev = repairRatePercent(pPool);
    const niCur = newIntroRatePercent(cPool);
    const niPrev = newIntroRatePercent(pPool);

    const curP1 = p1OnlineItems(current).length;
    const prevP1 = p1OnlineItems(previous).length;

    const curRb = rollbackItems(current).length;
    const prevRb = rollbackItems(previous).length;

    const curFin = financialItems(current).length;
    const prevFin = financialItems(previous).length;

    const fmt = (n: number) => String(n);
    const rate = (fixed: number, cur: number, prev: number) => {
        if (prev === 0) {
            return cur === 0 ? '持平' : '对比期无基数';
        }
        return `变化 ${((cur / prev) * 100).toFixed(fixed)}%（较对比期）`;
    };

    const indicators: QualityIndicatorRow[] = [
        {
            name: '有效反馈问题数',
            currentValue: fmt(curFb),
            previousValue: fmt(prevFb),
            compareNote: feedbackFromInsight
                ? '与 Insight 报表「线上问题总数（不含不解决&已拒绝）」口径一致'
                : rate(1, curFb, prevFb),
            status: compareStatus(curFb, prevFb, true),
        },
        {
            name: '线上代码缺陷问题数',
            currentValue: fmt(curCode),
            previousValue: fmt(prevCode),
            compareNote: prevCode > 0 ? rate(1, curCode, prevCode) : '对比周期无基数',
            status: compareStatus(curCode, prevCode, true),
        },
        {
            name: '线上问题修复率',
            currentValue: `${repairCur}%`,
            previousValue: `${repairPrev}%`,
            compareNote: `已修复态 / 线上问题总数；${repairCur >= repairPrev ? '本期不低于对比期' : '本期低于对比期'}`,
            status: compareStatus(repairCur, repairPrev, false),
        },
        {
            name: '线上新引入问题数（占比）',
            currentValue: `${niCur.count}（${niCur.percent}%）`,
            previousValue: `${niPrev.count}（${niPrev.percent}%）`,
            compareNote: '新引入标记或标题含「新引入」',
            status: compareStatus(niCur.percent, niPrev.percent, true),
        },
        {
            name: '线上P1问题数',
            currentValue: fmt(curP1),
            previousValue: fmt(prevP1),
            compareNote: rate(1, curP1, prevP1),
            status: compareStatus(curP1, prevP1, true),
        },
        {
            name: '线上紧急回滚数',
            currentValue: fmt(curRb),
            previousValue: fmt(prevRb),
            compareNote: rate(1, curRb, prevRb),
            status: compareStatus(curRb, prevRb, true),
        },
        {
            name: '线上资损数',
            currentValue: fmt(curFin),
            previousValue: fmt(prevFin),
            compareNote: rate(1, curFin, prevFin),
            status: compareStatus(curFin, prevFin, true),
        },
    ];

    const finRows: QualityIncidentRow[] = financialItems(current)
        .slice(0, 20)
        .map((it) => ({
            time: it.createdAt.slice(0, 10),
            description: it.url ? `[${it.id}](${it.url}) ${it.title}` : `${it.id} ${it.title}`,
            detail: '请补充根因与赔偿说明（来自 PingCode 自定义字段）',
        }));

    const rbRows: QualityIncidentRow[] = rollbackItems(current)
        .slice(0, 20)
        .map((it) => ({
            time: it.createdAt.slice(0, 10),
            description: it.url ? `[${it.id}](${it.url}) ${it.title}` : `${it.id} ${it.title}`,
            detail: '请补充引入原因与防患措施（来自 PingCode 自定义字段）',
        }));

    const p1Rows: QualityP1BugRow[] = p1OnlineItems(current)
        .slice(0, 50)
        .map((it, idx) => ({
            index: idx + 1,
            priority: it.priority || 'P1',
            platform: it.platform || '—',
            description: it.url ? `[${it.id}](${it.url}) ${it.title}` : `${it.id} ${it.title}`,
            rootCause: '—',
        }));

    const charts = buildChartsFromItems(cPool, pPool, rangeStart, rangeEnd);

    const newIntroNote = `线上新引入：当前周期 ${niCur.count} 条，占线上问题 ${niCur.percent}%（对比期 ${niPrev.percent}%）。`;

    const narrative = {
        title: '核心发现（自动生成）',
        summary: `统计区间 ${periodLabel}，有效反馈问题数 ${curFb} 条${feedbackFromInsight ? '（Insight 报表）' : ''}；代码缺陷类 ${curCode} 条；修复率 ${repairCur}%。`,
        bullets: [
            `线上问题修复率 ${repairCur}%（对比期 ${repairPrev}%）。`,
            `新引入占比 ${niCur.percent}%（对比期 ${niPrev.percent}%）。`,
            `P1 ${curP1} 条，紧急回滚 ${curRb} 次，资损 ${curFin} 次（标题关键字）。`,
        ],
    };

    return {
        periodLabel,
        compareLabel,
        source: 'pingcode',
        indicators,
        financialLosses: {
            summary:
                finRows.length > 0
                    ? `共 ${finRows.length} 次（标题关键字「资损」，线上问题池内）`
                    : '本期无资损关键字命中',
            rows: finRows,
        },
        rollbacks: {
            summary:
                rbRows.length > 0
                    ? `共 ${rbRows.length} 次（标题关键字「回滚」，线上问题池内）`
                    : '本期无回滚关键字命中',
            rows: rbRows,
        },
        p1PlusBugs: {
            title: `P1 级及以上 Bug 分析：共 ${p1Rows.length} 个（线上问题池内）`,
            rows: p1Rows,
        },
        newIntroBugs: {
            summary: `共 ${niCur.count} 个新引入问题`,
            rows: cPool
                .filter((it) => {
                    // 必须是新引入
                    if (!it.isNewIntro) return false;
                    // 排除不解决&已拒绝
                    if (it.stateName && /拒绝 | 不解决 | 已取消/i.test(it.stateName)) return false;
                    if (it.excluded) return false;
                    // 反馈来源只属于：用户反馈
                    const USER_FEEDBACK_SOURCE = '6436c3742826272d7e16312c';
                    if (it.feedbackSource && it.feedbackSource !== USER_FEEDBACK_SOURCE) return false;
                    // 排除标签包含"资损"或"回滚"
                    if (it.tags?.some((t: string) => /资损 | 回滚/i.test(t))) return false;
                    return true;
                })
                .slice(0, 10)
                .map((it) => ({
                    id: it.id,
                    title: it.title,
                    platform: it.platform || '—',
                    priority: it.priority || '—',
                    state: it.stateName || '—',
                    url: it.url || '',
                    createdAt: it.createdAt,
                    description: it.title,
                    introductionReason: '待分析（离线聚合未调用 LLM）',
                    problemReason: it.problemReason,
                    fixDescription: it.fixDescription,
                })),
        },
        newIntroNote,
        charts,
        narrative,
    };
}

function buildEmptyReport(periodLabel: string, compareLabel: string | null, rangeStart: Date, rangeEnd: Date): QualityReportPayload {
    const emptyCharts: QualityChartsPayload = {
        repairRate: 0,
        newIntroPercent: 0,
        priorityPie: [{ label: '无数据', count: 0, percent: 0 }],
        platformRadar: [{ label: '—', value: 0 }],
        problemCategoryPie: [{ label: '无数据', count: 0, percent: 0 }],
        defectTypePie: [{ label: '无数据', count: 0, percent: 0 }],
        monthlyTrend: monthKeysInRange(rangeStart, rangeEnd).map((m) => ({ month: m, count: 0 })),
        warningLine: 1,
        chartNotes: {
            repair: '无数据',
            newIntro: '无数据',
            priority: '无数据',
            platform: '无数据',
            trend: '无数据',
            problemCategory: '问题分类分布',
            defectType: '缺陷类别分布',
        },
    };
    return {
        periodLabel,
        compareLabel,
        source: 'pingcode',
        indicators: [
            {
                name: '有效反馈问题数',
                currentValue: '0',
                previousValue: '0',
                compareNote: '所选周期内无工单或未拉到数据',
                status: 'GREEN',
            },
            {
                name: '线上代码缺陷问题数',
                currentValue: '0',
                previousValue: '0',
                compareNote: '—',
                status: 'GREEN',
            },
            {
                name: '线上问题修复率',
                currentValue: '0%',
                previousValue: '0%',
                compareNote: '—',
                status: 'GREEN',
            },
            {
                name: '线上新引入问题数（占比）',
                currentValue: '0（0%）',
                previousValue: '0（0%）',
                compareNote: '—',
                status: 'GREEN',
            },
            {
                name: '线上P1问题数',
                currentValue: '0',
                previousValue: '0',
                compareNote: '—',
                status: 'GREEN',
            },
            {
                name: '线上紧急回滚数',
                currentValue: '0',
                previousValue: '0',
                compareNote: '—',
                status: 'GREEN',
            },
            {
                name: '线上资损数',
                currentValue: '0',
                previousValue: '0',
                compareNote: '—',
                status: 'GREEN',
            },
        ],
        financialLosses: { summary: '无数据', rows: [] },
        rollbacks: { summary: '无数据', rows: [] },
        p1PlusBugs: { title: 'P1 级及以上 Bug：0 个', rows: [] },
        newIntroBugs: { summary: '无新引入问题', rows: [] },
        newIntroNote: '无线上问题数据。',
        charts: emptyCharts,
        narrative: {
            title: '核心发现',
            summary: '当前周期未获取到 PingCode 工作项，请检查查询 ID、时间范围与权限。',
            bullets: ['确认 PINGCODE_QUERY_ID 与缺陷视图一致', '确认 criteria 时间字段与创建时间范围匹配'],
        },
    };
}

export function buildQualityReport(
    currentItems: PingCodeNormalizedItem[],
    previousItems: PingCodeNormalizedItem[],
    periodLabel: string,
    compareLabel: string,
    comparePrevious = true,
    opts?: BuildQualityReportOptions,
): QualityReportPayload {
    const rangeStart = opts?.currentRange?.start ?? new Date(new Date().getFullYear(), 0, 1);
    const rangeEnd = opts?.currentRange?.end ?? new Date(new Date().getFullYear(), 11, 31, 23, 59, 59, 999);
    const skipDemo = opts?.skipDemoWhenEmpty === true;

    const noData = currentItems.length === 0 && previousItems.length === 0;
    const insight = opts?.insightFeedback;
    const hasInsightFeedback =
        insight?.current != null || insight?.previous != null;

    if (noData && skipDemo && !hasInsightFeedback) {
        return buildEmptyReport(
            periodLabel,
            comparePrevious ? compareLabel : null,
            rangeStart,
            rangeEnd,
        );
    }

    if (noData && !hasInsightFeedback) {
        return getDemoQualityReport(periodLabel, compareLabel);
    }

    if (!comparePrevious) {
        const r = aggregate(
            currentItems,
            [],
            periodLabel,
            '',
            rangeStart,
            rangeEnd,
            insight ? { current: insight.current, previous: null } : null,
        );
        return {
            ...r,
            compareLabel: null,
            indicators: r.indicators.map((row) => ({
                ...row,
                previousValue: '—',
                compareNote: '未开启同比',
            })),
        };
    }

    return aggregate(
        currentItems,
        previousItems,
        periodLabel,
        compareLabel,
        rangeStart,
        rangeEnd,
        insight ?? null,
    );
}
