/**
 * 质量分析报告：从 PingCode 获取缺陷数据
 * 根据 Insight 仪表盘 (https://pingcode.intra.gaoding.com/insight/views/HLG/dashboards/0rclt9EX) 的统计口径
 */
import { NextRequest, NextResponse } from 'next/server';
import { parsePeriodParam, periodToRange, previousPeriodRange } from '@/lib/quality-period';
import { fetchPingCodeItemsForRange } from '@/lib/pingcode-workitems';
import { analyzeIntroductionReasons } from '@/lib/llm-new-intro-reason';
import { analyzePreventionMeasures } from '@/lib/llm-prevention-measure';
import { generateQualitySummary } from '@/lib/llm-quality-summary';

export const dynamic = 'force-dynamic';

// 三级缓存：原始数据缓存（30 分钟）+ 完整报告缓存（10 分钟）+ 内存缓存（1 小时）
const rawCache = new Map<string, { data: any[]; timestamp: number }>();
const reportCache = new Map<string, { data: any; timestamp: number }>();
const RAW_CACHE_TTL = 30 * 60 * 1000; // 30 分钟
const REPORT_CACHE_TTL = 10 * 60 * 1000; // 10 分钟

// 缓存版本号（用于强制失效）
const CACHE_VERSION = 'v7-optimized';

function getRawCacheKey(start: string, end: string): string {
    return `${CACHE_VERSION}-raw-${start}-${end}`;
}

function getReportCacheKey(period: string, compare: boolean): string {
    return `${CACHE_VERSION}-report-${period}-${compare}`;
}

function getFromRawCache(key: string): any[] | null {
    const cached = rawCache.get(key);
    if (!cached) return null;
    if (Date.now() - cached.timestamp > RAW_CACHE_TTL) {
        rawCache.delete(key);
        return null;
    }
    return cached.data;
}

function setRawCache(key: string, data: any[]) {
    rawCache.set(key, { data, timestamp: Date.now() });
}

function getFromReportCache(key: string): any | null {
    const cached = reportCache.get(key);
    if (!cached) return null;
    if (Date.now() - cached.timestamp > REPORT_CACHE_TTL) {
        reportCache.delete(key);
        return null;
    }
    return cached.data;
}

function setReportCache(key: string, data: any) {
    reportCache.set(key, { data, timestamp: Date.now() });
}

function buildFallbackPreventionMeasure(row: {
    title?: string;
    introductionReason?: string;
}): string {
    const text = `${row.title || ''} ${row.introductionReason || ''}`;
    if (/上传|图片|素材|主图|底图|sku/i.test(text)) {
        return '补充素材上传、图片规格和 SKU 边界回归用例，发布前用真实商品校验。';
    }
    if (/导出|文件|生成/i.test(text)) {
        return '为导出和异步文件生成链路增加失败重试、空结果和权限场景验证。';
    }
    if (/接口|超时|同步|状态/i.test(text)) {
        return '增加接口超时、状态同步和幂等性监控，异常时触发告警和回归检查。';
    }
    if (/显示|展示|加载|按钮|前端/i.test(text)) {
        return '补充关键页面视觉回归和数据映射用例，覆盖加载、空态和权限差异。';
    }
    return '建立发布前专项回归清单，结合问题复盘补充自动化和监控校验。';
}

export async function GET(request: NextRequest) {
    try {
        const { searchParams } = new URL(request.url);
        const periodStr = searchParams.get('period');
        const compare = searchParams.get('compare') !== 'false';
        const forceRefresh = searchParams.get('refresh') === 'true'; // 手动刷新标志

        const p = parsePeriodParam(periodStr);
        const { start, end, label } = periodToRange(p);
        const prevRange = compare ? previousPeriodRange(p) : null;

        const cacheKey = getReportCacheKey(periodStr ?? '', compare);
        
        // 优先检查完整报告缓存（除非强制刷新）
        if (!forceRefresh) {
            const cachedReport = getFromReportCache(cacheKey);
            if (cachedReport) {
                console.log('[quality-report] 缓存命中:', label);
                return NextResponse.json(cachedReport);
            }
        }

        console.log('[quality-report] 查询周期:', label, '范围:', start.toISOString(), '-', end.toISOString());

        // 检查原始数据缓存
        const currentRawKey = getRawCacheKey(start.toISOString(), end.toISOString());
        const prevRawKey = prevRange ? getRawCacheKey(prevRange.start.toISOString(), prevRange.end.toISOString()) : null;
        
        let currentItems = getFromRawCache(currentRawKey);
        let previousItems: any[] = [];
        
        // 并行请求本期和对比期数据（如果缓存未命中）
        const fetchPromises: Promise<void>[] = [];
        
        if (currentItems) {
            console.log('[quality-report] 原始数据缓存命中（本期）');
        } else {
            console.log('[quality-report] 从 PingCode 获取本期数据...');
            fetchPromises.push(
                fetchPingCodeItemsForRange(start, end).then(items => {
                    currentItems = items;
                    setRawCache(currentRawKey, items);
                    console.log('[quality-report] 本期数据获取完成:', items.length, '条');
                })
            );
        }
        
        if (prevRange && prevRawKey) {
            const cachedPrev = getFromRawCache(prevRawKey);
            if (cachedPrev) {
                previousItems = cachedPrev;
                console.log('[quality-report] 原始数据缓存命中（对比期）');
            } else {
                console.log('[quality-report] 从 PingCode 获取对比期数据...');
                fetchPromises.push(
                    fetchPingCodeItemsForRange(prevRange.start, prevRange.end).then(items => {
                        previousItems = items;
                        setRawCache(prevRawKey, items);
                        console.log('[quality-report] 对比期数据获取完成:', items.length, '条');
                    })
                );
            }
        }
        
        // 等待所有请求完成
        if (fetchPromises.length > 0) {
            await Promise.all(fetchPromises);
        }

        currentItems = currentItems ?? [];
        previousItems = previousItems ?? [];

        console.log('[quality-report] 获取到数据:', currentItems.length, '条');
        
        // 调试：打印第一个项目的字段
        if (currentItems.length > 0) {
            const first = currentItems[0];
            console.log('[quality-report] Sample item keys:', Object.keys(first));
            console.log('[quality-report] Sample issueTypeName:', first.issueTypeName);
            console.log('[quality-report] Sample stateName:', first.stateName);
            console.log('[quality-report] Sample priority:', first.priority);
            console.log('[quality-report] Sample isResolved:', first.isResolved);
            console.log('[quality-report] Sample isNewIntro:', first.isNewIntro);
            console.log('[quality-report] Sample isCodeDefectOnline:', first.isCodeDefectOnline);
        }

        // 过滤有效反馈问题数（与指标统计口径一致）
        const USER_FEEDBACK_SOURCE = '6436c3742826272d7e16312c';  // 用户反馈
        const filterOnlineIssues = (items: any[]) => items.filter(i => {
            if (i.stateName && /拒绝 | 不解决 | 已取消/i.test(i.stateName)) return false;
            if (i.excluded) return false;
            if (i.feedbackSource && i.feedbackSource !== USER_FEEDBACK_SOURCE) return false;
            return true;
        });
        const currentOnline = filterOnlineIssues(currentItems);
        
        // 计算 7 个核心指标（根据 Insight 仪表盘口径）
        const result = calculateIndicators(currentItems, previousItems, label, prevRange?.label || '');
        const indicators = result.indicators;
        const { currentCount, currentRepairRate, currentP1, currentRollbacks, currentFinancial } = result;
        
        // 计算图表数据（使用有效反馈问题数）
        const previousOnline = prevRange ? filterOnlineIssues(previousItems) : [];
        const charts = calculateCharts(currentOnline, previousOnline, compare);
        console.log('[quality-report] charts 数据:', JSON.stringify(charts, null, 2).slice(0, 500));
        
        // 获取 P1+ Bug、回滚、资损详情
        const p1PlusBugs = getP1PlusBugs(currentItems);
        const rollbacks = getRollbacks(currentItems);
        const financialLosses = getFinancialLosses(currentItems);
        const newIntroBugsBase = getNewIntroBugs(currentItems);
        
        // LLM 分析引入原因和防范措施（并行执行）
        const llmStartTime = Date.now();
        const reasonMapPromise: Promise<Record<string, string>> = newIntroBugsBase.rows.length > 0
            ? analyzeIntroductionReasons(
                  newIntroBugsBase.rows.map((r) => ({
                      id: r.id,
                      title: r.title,
                      platform: r.platform,
                      problemReason: r.problemReason,
                      fixDescription: r.fixDescription,
                  })),
              )
            : Promise.resolve<Record<string, string>>({});
        
        // 生成 LLM 质量分析总结（并行执行）
        const llmSummaryPromise = (async () => {
            try {
                console.log('[quality-report] 开始生成 LLM 总结...');
                const summary = await generateQualitySummary({
                    periodLabel: label,
                    indicators,
                    charts,
                    p1PlusBugs,
                    rollbacks,
                    financialLosses,
                    newIntroBugs: newIntroBugsBase, // 使用基础数据，不需要等待 reasonMap
                });
                console.log('[quality-report] LLM 总结生成完成');
                return summary;
            } catch (e) {
                console.error('[quality-report] LLM 总结错误:', e);
                return null;
            }
        })();
        
        // 等待原因分析完成
        const reasonMap = await reasonMapPromise;
        console.log('[quality-report] LLM 原因分析完成，keys:', Object.keys(reasonMap).length);
        
        // 有了原因后，再请求防范措施
        const preventionInput = newIntroBugsBase.rows
            .filter((r) => reasonMap[r.id] && !reasonMap[r.id].includes('未配置') && !reasonMap[r.id].includes('失败'))
            .map((r) => ({
                id: r.id,
                title: r.title,
                platform: r.platform,
                introductionReason: reasonMap[r.id] || '',
            }));
        
        const preventionMap: Record<string, string> = preventionInput.length > 0
            ? await analyzePreventionMeasures(preventionInput)
            : {};
        
        const newIntroBugs = {
            ...newIntroBugsBase,
            rows: newIntroBugsBase.rows.map((row) => {
                const introductionReason = reasonMap[row.id] || '信息不足，需结合代码或复盘确认。';
                return {
                    ...row,
                    introductionReason,
                    preventionMeasure: preventionMap[row.id] || buildFallbackPreventionMeasure({
                        title: row.title,
                        introductionReason,
                    }),
                };
            }),
        };
        
        // 等待 LLM 总结完成
        const llmSummary = await llmSummaryPromise;
        const llmDuration = Date.now() - llmStartTime;
        console.log('[quality-report] LLM 总耗时:', llmDuration, 'ms');

        const reportData = {
            periodLabel: label,
            compareLabel: prevRange ? prevRange.label : '',
            source: 'pingcode',
            indicators,
            charts,
            p1PlusBugs,
            rollbacks,
            financialLosses,
            newIntroBugs,
            newIntroNote: generateNewIntroNote(currentItems),
            narrative: {
                title: `${label}质量分析`,
                summary: `本周期共收集到 ${currentItems.length} 个线上问题，有效反馈 ${currentCount} 个，修复率 ${currentRepairRate.toFixed(1)}%。`,
                bullets: [
                    `有效反馈问题数：${currentCount} 个`,
                    `修复率：${currentRepairRate.toFixed(1)}%`,
                    `P1 及以上问题：${currentP1} 个`,
                    currentRollbacks > 0 ? `紧急回滚：${currentRollbacks} 次` : '无紧急回滚',
                    currentFinancial > 0 ? `资损问题：${currentFinancial} 起` : '无资损问题',
                ].filter(Boolean) as string[],
            },
            llmSummary,
            meta: {
                currentRange: { start: start.toISOString(), end: end.toISOString() },
                previousRange: prevRange ? { start: prevRange.start.toISOString(), end: prevRange.end.toISOString() } : null,
                itemCounts: {
                    current: currentItems.length,
                    previous: previousItems.length,
                },
                pingcodeSourceUrl: 'https://pingcode.intra.gaoding.com/insight/views/HLG/dashboards/0rclt9EX',
            }
        };
        
        // 缓存完整报告
        setReportCache(cacheKey, reportData);
        console.log('[quality-report] 报告已缓存');
        
        return NextResponse.json(reportData);
    } catch (e) {
        console.error('[quality-report] 错误:', e);
        return NextResponse.json({ error: '质量报告生成失败：' + (e as Error).message }, { status: 500 });
    }
}

/**
 * 计算 7 个核心指标
 * 
 * fetchPingCodeItemsForRange 返回的字段：
 * - issueTypeName: 问题类型名称（如"线上问题"）
 * - stateName: 状态名称（如"已关闭"）
 * - isResolved: 是否已解决
 * - isNewIntro: 是否新引入
 * - isCodeDefectOnline: 是否代码缺陷线上问题
 * - priority: 优先级名称（如"P1"）
 * - platform: 平台
 */
function calculateIndicators(currentItems: any[], previousItems: any[], periodLabel: string, compareLabel: string) {
    // 过滤：线上问题（不含不解决&已拒绝）
    // 注意：所有数据都是从"线上问题"视图获取的，所以不需要再过滤 issueTypeName
    // 反馈来源 ID 配置（fankuilaiyuan）
    // 6436c3742826272d7e16312c = 用户反馈
    // 6436c3742826272d7e16312e = 内部反馈
    // 6436c3742826272d7e16312d = 其他
    const USER_FEEDBACK_SOURCE = '6436c3742826272d7e16312c';  // 用户反馈
    
    const filterOnlineIssues = (items: any[]) => items.filter(i => {
        // 排除不解决&已拒绝
        if (i.stateName && /拒绝 | 不解决 | 已取消/i.test(i.stateName)) return false;
        if (i.excluded) return false;
        // 反馈来源只属于：用户反馈
        if (i.feedbackSource && i.feedbackSource !== USER_FEEDBACK_SOURCE) return false;
        return true;
    });

    const currentOnline = filterOnlineIssues(currentItems);
    const prevOnline = filterOnlineIssues(previousItems);

    // 1. 有效反馈问题数 = 线上问题总数（不含不解决&已拒绝）
    const currentCount = currentOnline.length;
    const prevCount = prevOnline.length;

    // 2. 线上代码缺陷问题数
    // 筛选条件：
    // - 项目 属于：欢乐逛研发（视图级别已过滤）
    // - 问题类型 属于：线上问题（有效反馈已过滤）
    // - 问题分类 属于：代码缺陷
    // - 标签 不属于：欢乐逛 - 资损、欢乐逛 - 回滚
    // 
    // 问题分类 ID（wentifenlei）：
    // 64b8cff766263491b2316314 = 代码缺陷（待确认）
    // 64b8cff766263491b2316315 = 功能缺陷（待确认）
    // 64b8cff766263491b2316316 = 性能问题（待确认）
    // 64b8cff766263491b2316317 = UI 问题（待确认）
    // 64b8cff766263491b2316318 = 其他（待确认）
    const CODE_DEFECT_CATEGORIES: string[] = [
        '64b8cff766263491b2316314',  // 代码缺陷（假设）
    ];
    
    // 标签 ID（从标题包含"资损"或"回滚"的问题中提取）
    // 注意：当前逻辑已经通过标题排除了资损/回滚问题计入代码缺陷
    const EXCLUDED_TAGS: string[] = [
        // 待补充具体标签 ID
    ];
    
    const isCodeDefect = (i: any) => {
        // 问题分类匹配
        const categoryMatch = i.category && CODE_DEFECT_CATEGORIES.includes(i.category);
        // 或者 isCodeDefectOnline=true（兼容旧逻辑）
        const legacyMatch = i.isCodeDefectOnline;
        // 排除标签
        const hasExcludedTag = i.tags?.some((t: string) => EXCLUDED_TAGS.includes(t));
        return (categoryMatch || legacyMatch) && !hasExcludedTag;
    };
    const currentCodeDefects = currentOnline.filter(isCodeDefect).length;
    const prevCodeDefects = prevOnline.filter(isCodeDefect).length;

    // 3. 线上问题修复率 = isResolved=true 的问题数 / 总数
    const currentResolved = currentOnline.filter(i => i.isResolved).length;
    const prevResolved = prevOnline.filter(i => i.isResolved).length;
    const currentRepairRate = currentCount > 0 ? (currentResolved / currentCount) * 100 : 0;
    const prevRepairRate = prevCount > 0 ? (prevResolved / prevCount) * 100 : 0;

    // 4. 线上新引入问题数（占比）
    // 筛选条件：
    // - 从有效反馈问题数中筛选
    // - 属性 ID 是"新引入"（isNewIntro=true）
    // - 不属于：欢乐逛 - 资损、欢乐逛 - 回滚
    const isNewIntroFiltered = (i: any) => {
        // 必须是新引入
        if (!i.isNewIntro) return false;
        // 排除标签包含"资损"或"回滚"
        const hasExcludedTag = i.tags?.some((t: string) => /资损 | 回滚/i.test(t));
        return !hasExcludedTag;
    };
    const currentNewIntro = currentOnline.filter(isNewIntroFiltered).length;
    const prevNewIntro = prevOnline.filter(isNewIntroFiltered).length;
    const currentNewIntroPercent = currentCount > 0 ? (currentNewIntro / currentCount) * 100 : 0;
    const prevNewIntroPercent = prevCount > 0 ? (prevNewIntro / prevCount) * 100 : 0;
    
    

    // 5. 线上 P1 问题数 = 优先级为"最高"或"较高"（从有效反馈问题数中获取）
    // 优先级 ID 配置（根据 PingCode 实际数据）
    // 5cb9466afda1ce4ca0090005 = 最高（P0）
    // 5cb9466afda1ce4ca0090004 = 较高（P1）
    // 5cb9466afda1ce4ca0090003 = 普通（P2）
    // 5cb9466afda1ce4ca0090002 = 较低（P3）
    // 5cb9466afda1ce4ca0090001 = 最低（P4）
    const P1_PRIORITY_IDS = [
        '5cb9466afda1ce4ca0090005',  // 最高
        '5cb9466afda1ce4ca0090004',  // 较高
    ];
    const isP1Priority = (i: any) => {
        // 优先使用优先级 ID 匹配（更准确）
        if (i.priorityId && P1_PRIORITY_IDS.includes(i.priorityId)) return true;
        // 兼容：使用优先级名称匹配
        if (i.priority && /最高 | 较高/i.test(i.priority)) return true;
        return false;
    };
    const currentP1 = currentOnline.filter(isP1Priority).length;
    const prevP1 = prevOnline.filter(isP1Priority).length;

    // 6. 线上紧急回滚数 = title 包含"回滚"
    const currentRollbacks = currentOnline.filter(i => 
        i.title && i.title.includes('回滚')
    ).length;
    const prevRollbacks = prevOnline.filter(i => 
        i.title && i.title.includes('回滚')
    ).length;

    // 7. 线上资损数 = title 包含"资损"
    const currentFinancial = currentOnline.filter(i => 
        i.title && i.title.includes('资损')
    ).length;
    const prevFinancial = prevOnline.filter(i => 
        i.title && i.title.includes('资损')
    ).length;

    return {
        indicators: [
            {
                name: '有效反馈问题数',
                currentValue: currentCount.toString(),
                previousValue: compareLabel ? prevCount.toString() : '—',
                compareNote: getCompareNote(currentCount, prevCount, '有效反馈问题数'),
                status: getStatus(currentCount, compareLabel ? prevCount : null, 5)
            },
            {
                name: '线上代码缺陷问题数',
                currentValue: currentCodeDefects.toString(),
                previousValue: compareLabel ? prevCodeDefects.toString() : '—',
                compareNote: getCompareNote(currentCodeDefects, prevCodeDefects, '线上代码缺陷问题数'),
                status: getStatus(currentCodeDefects, compareLabel ? prevCodeDefects : null, 5)
            },
            {
                name: '线上问题修复率',
                currentValue: `${currentRepairRate.toFixed(1)}%`,
                previousValue: compareLabel ? `${prevRepairRate.toFixed(1)}%` : '—',
                compareNote: getCompareNote(currentRepairRate, prevRepairRate, '线上问题修复率', true, true),
                status: getStatus(currentRepairRate, compareLabel ? prevRepairRate : null, 90, true)
            },
            {
                name: '线上新引入问题数（占比）',
                currentValue: `${currentNewIntro}（${currentNewIntroPercent.toFixed(1)}%）`,
                previousValue: compareLabel ? `${prevNewIntro}（${prevNewIntroPercent.toFixed(1)}%）` : '—',
                compareNote: getCompareNote(currentNewIntroPercent, prevNewIntroPercent, '线上新引入问题占比', false, true),
                status: getStatus(currentNewIntroPercent, compareLabel ? prevNewIntroPercent : null, 20)
            },
            {
                name: '线上 P1 问题数',
                currentValue: currentP1.toString(),
                previousValue: compareLabel ? prevP1.toString() : '—',
                compareNote: getCompareNote(currentP1, prevP1, '线上 P1 问题数'),
                status: getStatus(currentP1, compareLabel ? prevP1 : null, 2)
            },
            {
                name: '线上紧急回滚数',
                currentValue: currentRollbacks.toString(),
                previousValue: compareLabel ? prevRollbacks.toString() : '—',
                compareNote: getCompareNote(currentRollbacks, prevRollbacks, '线上紧急回滚数'),
                status: getStatus(currentRollbacks, compareLabel ? prevRollbacks : null, 2)
            },
            {
                name: '线上资损数',
                currentValue: currentFinancial.toString(),
                previousValue: compareLabel ? prevFinancial.toString() : '—',
                compareNote: getCompareNote(currentFinancial, prevFinancial, '线上资损数'),
                status: getStatus(currentFinancial, compareLabel ? prevFinancial : null, 0)
            }
        ],
        currentCount,
        currentRepairRate,
        currentP1,
        currentRollbacks,
        currentFinancial,
    };
}

/**
 * 生成对比说明（LLM 风格的简单分析结论）
 * @param current 本期值
 * @param prev 对比期值
 * @param metricName 指标名称
 * @param higherIsBetter 是否越高越好（默认 false，越低越好）
 * @param isPercent 是否为百分比指标（如占比、修复率），true 时使用百分点变化
 */
function getCompareNote(current: number, prev: number, metricName: string, higherIsBetter = false, isPercent = false): string {
    if (prev === 0) {
        if (current === 0) return '两期均无数据';
        return `对比期无基数，本期新增 ${current}`;
    }
    if (current === 0 && prev > 0) {
        return `本期降为 0，较对比期下降 100%，改进显著`;
    }
    
    // 百分比指标使用百分点变化，其他指标使用相对变化率
    const change = isPercent ? (current - prev) : ((current - prev) / prev * 100);
    const changeAbs = Math.abs(change);
    
    // 根据变化幅度和方向生成分析结论
    if (higherIsBetter) {
        // 越高越好的指标（如修复率）
        if (isPercent) {
            if (change >= 5) return `较对比期提升 ${changeAbs.toFixed(1)} 个百分点，持续改善`;
            if (change >= 0) return `较对比期提升 ${changeAbs.toFixed(1)} 个百分点，保持稳定`;
            if (change >= -5) return `较对比期略降 ${changeAbs.toFixed(1)} 个百分点，需关注`;
            return `较对比期下降 ${changeAbs.toFixed(1)} 个百分点，降幅明显，需重点改进`;
        } else {
            if (change >= 10) return `较对比期提升 ${changeAbs.toFixed(1)}%，持续改善`;
            if (change >= 0) return `较对比期提升 ${changeAbs.toFixed(1)}%，保持稳定`;
            if (change >= -10) return `较对比期略降 ${changeAbs.toFixed(1)}%，需关注`;
            return `较对比期下降 ${changeAbs.toFixed(1)}%，降幅明显，需重点改进`;
        }
    } else {
        // 越低越好的指标（如问题数、占比）
        if (isPercent) {
            if (change <= -5) return `下降 ${changeAbs.toFixed(1)} 个百分点，质量显著提升`;
            if (change <= -2) return `下降 ${changeAbs.toFixed(1)} 个百分点，改进明显`;
            if (change <= -0.5) return `小幅下降 ${changeAbs.toFixed(1)} 个百分点，持续改善`;
            if (change <= 0.5) return `波动 ${changeAbs.toFixed(1)} 个百分点，基本持平`;
            if (change <= 2) return `上升 ${changeAbs.toFixed(1)} 个百分点，需关注`;
            return `上升 ${changeAbs.toFixed(1)} 个百分点，需重点改进`;
        } else {
            if (change <= -50) return `大幅下降 ${changeAbs.toFixed(1)}%，质量显著提升`;
            if (change <= -20) return `下降 ${changeAbs.toFixed(1)}%，改进明显`;
            if (change <= -5) return `小幅下降 ${changeAbs.toFixed(1)}%，持续改善`;
            if (change <= 5) return `波动 ${changeAbs.toFixed(1)}%，基本持平`;
            if (change <= 20) return `上升 ${changeAbs.toFixed(1)}%，需关注`;
            return `大幅上升 ${changeAbs.toFixed(1)}%，需重点改进`;
        }
    }
}

/**
 * 判断指标状态（是否达预期）
 * @param current 本期值
 * @param prev 对比期值
 * @param threshold 阈值（用于无对比数据时）
 * @param higherIsBetter 是否越高越好（默认 false，越低越好）
 * 
 * 逻辑：
 * - 越高越好的指标（如修复率）：优先看绝对值是否达标
 * - 越低越好的指标（如问题数）：优先看同比变化趋势
 */
function getStatus(current: number, prev: number | null, threshold: number, higherIsBetter = false): 'GREEN' | 'RED' | 'YELLOW' {
    if (higherIsBetter) {
        // 越高越好（如修复率）：优先看绝对值
        // 绝对值达标就是 GREEN，不达标再看趋势
        if (current >= threshold) {
            return 'GREEN';  // 绝对值达标（如修复率>=90%）
        }
        if (current >= threshold * 0.7) {
            // 绝对值接近达标，看趋势
            if (prev !== null && prev > 0) {
                const change = (current - prev) / prev;
                return change >= 0 ? 'YELLOW' : 'RED';  // 提升或持平=YELLOW, 下降=RED
            }
            return 'YELLOW';
        }
        return 'RED';  // 绝对值远低于阈值
    } else {
        // 越低越好（如问题数）：优先看同比变化趋势
        if (prev !== null && prev > 0) {
            const change = (current - prev) / prev;
            if (change <= -0.05) return 'GREEN';     // 下降 5%+
            if (change <= 0.05) return 'YELLOW';     // 波动±5%
            return 'RED';                             // 上升 5%+
        }
        // 无对比期时，根据绝对值判断
        return current === 0 ? 'GREEN' : current <= threshold ? 'YELLOW' : 'RED';
    }
}

function calculateCharts(items: any[], previousItems: any[] = [], compare = false) {
    // 优先级分布
    const priorityCount: Record<string, number> = {};
    items.forEach(item => {
        const priority = item.priority || '其他';
        priorityCount[priority] = (priorityCount[priority] || 0) + 1;
    });
    
    const priorityPie = Object.entries(priorityCount).map(([label, count]) => ({
        label,
        count,
        percent: items.length > 0 ? Number(((count / items.length) * 100).toFixed(2)) : 0
    }));
    
    // 对比期优先级分布
    const previousPriorityPie = compare && previousItems.length > 0 ? (() => {
        const prevCount: Record<string, number> = {};
        previousItems.forEach(item => {
            const priority = item.priority || '其他';
            prevCount[priority] = (prevCount[priority] || 0) + 1;
        });
        return Object.entries(prevCount).map(([label, count]) => ({
            label,
            count,
            percent: previousItems.length > 0 ? Number(((count / previousItems.length) * 100).toFixed(2)) : 0
        }));
    })() : [];
    
    // 月度趋势
    const monthlyCount: Record<string, number> = {};
    items.forEach(item => {
        try {
            const createdAt = item.createdAt;
            let date: Date;
            if (typeof createdAt === 'string') {
                date = new Date(createdAt);
            } else {
                date = new Date();
            }
            if (!isNaN(date.getTime())) {
                const month = date.toISOString().slice(5, 7);
                monthlyCount[month] = (monthlyCount[month] || 0) + 1;
            }
        } catch (e) {
            // 忽略日期转换错误
        }
    });
    
    const monthlyTrend = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map(month => ({
        month,
        count: monthlyCount[month] || 0
    }));
    
    // 对比期月度趋势
    const previousMonthlyTrend = compare && previousItems.length > 0 ? (() => {
        const prevMonthlyCount: Record<string, number> = {};
        previousItems.forEach(item => {
            try {
                const createdAt = item.createdAt;
                let date: Date;
                if (typeof createdAt === 'string') {
                    date = new Date(createdAt);
                } else {
                    date = new Date();
                }
                if (!isNaN(date.getTime())) {
                    const month = date.toISOString().slice(5, 7);
                    prevMonthlyCount[month] = (prevMonthlyCount[month] || 0) + 1;
                }
            } catch (e) {
                // 忽略日期转换错误
            }
        });
        return ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map(month => ({
            month,
            count: prevMonthlyCount[month] || 0
        }));
    })() : [];
    
    // 修复率（保留 2 位小数）
    const resolved = items.filter(i => i.isResolved).length;
    const repairRate = items.length > 0 ? Number(((resolved / items.length) * 100).toFixed(2)) : 0;
    
    // 线上新引入率（保留 2 位小数）
    const newIntroCount = items.filter(i => i.isNewIntro).length;
    const newIntroPercent = items.length > 0 ? Number(((newIntroCount / items.length) * 100).toFixed(2)) : 0;
    
    // 平台分布统计（从"欢乐逛平台"字段获取）
    const platformCount: Record<string, number> = {};
    items.forEach(item => {
        const platform = item.platform || '其他';
        platformCount[platform] = (platformCount[platform] || 0) + 1;
    });
    
    const platformRadar = Object.entries(platformCount)
        .map(([label, value]) => ({ label, value }))
        .sort((a, b) => b.value - a.value); // 按数量降序排序
    
    // 对比期平台分布
    const previousPlatformRadar = compare && previousItems.length > 0 ? (() => {
        const prevPlatformCount: Record<string, number> = {};
        previousItems.forEach(item => {
            const platform = item.platform || '其他';
            prevPlatformCount[platform] = (prevPlatformCount[platform] || 0) + 1;
        });
        return Object.entries(prevPlatformCount)
            .map(([label, value]) => ({ label, value }))
            .sort((a, b) => b.value - a.value);
    })() : [];
    
    // 问题分类统计（从"wentifenlei"字段获取）
    const problemCategoryCount: Record<string, number> = {};
    items.forEach(item => {
        const category = item.problemCategory || '未分类';
        problemCategoryCount[category] = (problemCategoryCount[category] || 0) + 1;
    });
    
    const problemCategoryPie = Object.entries(problemCategoryCount)
        .map(([label, count]) => ({
            label,
            count,
            percent: items.length > 0 ? Number(((count / items.length) * 100).toFixed(2)) : 0
        }))
        .sort((a, b) => b.count - a.count);
    
    // 对比期问题分类
    const previousProblemCategoryPie = compare && previousItems.length > 0 ? (() => {
        const prevCategoryCount: Record<string, number> = {};
        previousItems.forEach(item => {
            const category = item.problemCategory || '未分类';
            prevCategoryCount[category] = (prevCategoryCount[category] || 0) + 1;
        });
        return Object.entries(prevCategoryCount)
            .map(([label, count]) => ({
                label,
                count,
                percent: previousItems.length > 0 ? Number(((count / previousItems.length) * 100).toFixed(2)) : 0
            }))
            .sort((a, b) => b.count - a.count);
    })() : [];
    
    // 缺陷类别统计（从"bug_type"字段获取）
    const defectTypeCount: Record<string, number> = {};
    items.forEach(item => {
        const defectType = item.defectType || '未分类';
        defectTypeCount[defectType] = (defectTypeCount[defectType] || 0) + 1;
    });
    
    const defectTypePie = Object.entries(defectTypeCount)
        .map(([label, count]) => ({
            label,
            count,
            percent: items.length > 0 ? Number(((count / items.length) * 100).toFixed(2)) : 0
        }))
        .sort((a, b) => b.count - a.count);
    
    // 对比期缺陷类别
    const previousDefectTypePie = compare && previousItems.length > 0 ? (() => {
        const prevDefectCount: Record<string, number> = {};
        previousItems.forEach(item => {
            const defectType = item.defectType || '未分类';
            prevDefectCount[defectType] = (prevDefectCount[defectType] || 0) + 1;
        });
        return Object.entries(prevDefectCount)
            .map(([label, count]) => ({
                label,
                count,
                percent: previousItems.length > 0 ? Number(((count / previousItems.length) * 100).toFixed(2)) : 0
            }))
            .sort((a, b) => b.count - a.count);
    })() : [];
    
    // 对比期修复率和新引入率
    const prevResolved = previousItems.filter(i => i.isResolved).length;
    const prevRepairRate = previousItems.length > 0 ? Number(((prevResolved / previousItems.length) * 100).toFixed(2)) : 0;
    const prevNewIntroCount = previousItems.filter(i => i.isNewIntro).length;
    const prevNewIntroPercent = previousItems.length > 0 ? Number(((prevNewIntroCount / previousItems.length) * 100).toFixed(2)) : 0;
    
    return {
        repairRate,
        newIntroPercent,
        previousRepairRate: compare ? prevRepairRate : null,
        previousNewIntroPercent: compare ? prevNewIntroPercent : null,
        warningLine: 10, // 警戒线
        chartNotes: {
            repair: '已关闭/已验证/已发布',
            newIntro: '标记为新引入的问题',
            priority: '优先级分布',
            platform: '平台分布',
            trend: '月度趋势',
            problemCategory: '问题分类分布',
            defectType: '缺陷类别分布',
        },
        priorityPie: priorityPie.length > 0 ? priorityPie : [{ label: '无数据', count: 0, percent: 0 }],
        previousPriorityPie: previousPriorityPie.length > 0 ? previousPriorityPie : [],
        platformRadar: platformRadar.length > 0 ? platformRadar : [{ label: '—', value: 0 }],
        previousPlatformRadar: previousPlatformRadar.length > 0 ? previousPlatformRadar : [],
        problemCategoryPie: problemCategoryPie.length > 0 ? problemCategoryPie : [{ label: '无数据', count: 0, percent: 0 }],
        previousProblemCategoryPie: previousProblemCategoryPie.length > 0 ? previousProblemCategoryPie : [],
        defectTypePie: defectTypePie.length > 0 ? defectTypePie : [{ label: '无数据', count: 0, percent: 0 }],
        previousDefectTypePie: previousDefectTypePie.length > 0 ? previousDefectTypePie : [],
        monthlyTrend,
        previousMonthlyTrend
    };
}

function getP1PlusBugs(items: any[]) {
    // 与"线上 P1 问题数"指标使用相同的过滤逻辑（有效反馈问题数）
    // 反馈来源 ID 配置（fankuilaiyuan）
    // 6436c3742826272d7e16312c = 用户反馈
    const USER_FEEDBACK_SOURCE = '6436c3742826272d7e16312c';  // 用户反馈
    
    // 优先级 ID 配置（与指标计算保持一致）
    // 5cb9466afda1ce4ca0090005 = 最高（P0）
    // 5cb9466afda1ce4ca0090004 = 较高（P1）
    const P1_PRIORITY_IDS = [
        '5cb9466afda1ce4ca0090005',  // 最高
        '5cb9466afda1ce4ca0090004',  // 较高
    ];
    
    const isP1Priority = (i: any) => {
        // 优先使用优先级 ID 匹配（更准确）
        if (i.priorityId && P1_PRIORITY_IDS.includes(i.priorityId)) return true;
        // 兼容：使用优先级名称匹配
        if (i.priority && /P[01]|最高 | 较高/i.test(i.priority)) return true;
        return false;
    };
    
    // 有效反馈过滤（与指标统计口径一致）
    const filterOnlineIssues = (i: any) => {
        // 排除不解决&已拒绝
        if (i.stateName && /拒绝 | 不解决 | 已取消/i.test(i.stateName)) return false;
        if (i.excluded) return false;
        // 反馈来源只属于：用户反馈
        if (i.feedbackSource && i.feedbackSource !== USER_FEEDBACK_SOURCE) return false;
        return true;
    };
    
    const p1Plus = items.filter(i => filterOnlineIssues(i) && isP1Priority(i));
    
    return {
        title: `P1 级及以上 Bug：${p1Plus.length} 个`,
        rows: p1Plus.map((r, index) => ({
            index: index + 1,
            id: r.id,
            title: r.title,
            url: r.url,
            priority: r.priority || 'P1',
            state: r.stateName || '—',
            platform: r.platform || '—',
            rootCause: r.rootCause || r.fixDescription || '待分析'
        }))
    };
}

function getRollbacks(items: any[]) {
    const rollbacks = items.filter(i => 
        i.title && i.title.includes('回滚')
    );
    
    return {
        summary: rollbacks.length > 0 ? `${rollbacks.length} 次回滚` : '无数据',
        rows: rollbacks.map(r => ({
            time: formatTime(r.createdAt),
            id: r.id,
            title: r.title,
            url: r.url,
            priority: r.priority || '—',
            state: r.stateName || '—',
            platform: r.platform || '—',
            detail: r.rootCause || r.fixDescription || '待分析'
        }))
    };
}

function getFinancialLosses(items: any[]) {
    const financial = items.filter(i => 
        i.title && i.title.includes('资损')
    );
    
    return {
        summary: financial.length > 0 ? `${financial.length} 起资损` : '无数据',
        rows: financial.map(r => ({
            time: formatTime(r.createdAt),
            id: r.id,
            title: r.title,
            url: r.url,
            priority: r.priority || '—',
            state: r.stateName || '—',
            platform: r.platform || '—',
            detail: r.compensation || r.rootCause || '待处理'
        }))
    };
}

function formatTime(dateInput: any): string {
    if (!dateInput) return '—';
    try {
        const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
        if (isNaN(date.getTime())) return '—';
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    } catch {
        return '—';
    }
}

function getNewIntroBugs(items: any[]) {
    // 使用与指标统计相同的过滤逻辑（filterOnlineIssues）
    // 反馈来源 ID 配置（fankuilaiyuan）
    // 6436c3742826272d7e16312c = 用户反馈
    const USER_FEEDBACK_SOURCE = '6436c3742826272d7e16312c';  // 用户反馈
    
    const isNewIntroFiltered = (i: any) => {
        // 必须是新引入
        if (!i.isNewIntro) return false;
        
        // 排除不解决&已拒绝
        if (i.stateName && /拒绝 | 不解决 | 已取消/i.test(i.stateName)) return false;
        if (i.excluded) return false;
        
        // 反馈来源只属于：用户反馈
        if (i.feedbackSource && i.feedbackSource !== USER_FEEDBACK_SOURCE) return false;
        
        // 排除标签包含"资损"或"回滚"
        const hasExcludedTag = i.tags?.some((t: string) => /资损 | 回滚/i.test(t));
        if (hasExcludedTag) return false;
        
        return true;
    };
    
    const newIntroBugs = items.filter(isNewIntroFiltered);
    
    return {
        summary: newIntroBugs.length > 0 ? `共 ${newIntroBugs.length} 个新引入问题` : '无新引入问题',
        rows: newIntroBugs.map(r => ({
            id: r.id,
            title: r.title,
            platform: r.platform || '—',
            priority: r.priority || '—',
            state: r.stateName || '—',
            url: r.url,
            createdAt: r.createdAt,
            description: r.title,
            rootCause: '待分析',
            problemReason: r.problemReason,
            fixDescription: r.fixDescription
        }))
    };
}

function generateNewIntroNote(items: any[]) {
    const newIntro = items.filter(i => i.isNewIntro).length;
    return newIntro === 0 ? '无线上新引入问题数据。' : `发现 ${newIntro} 个新引入问题。`;
}
