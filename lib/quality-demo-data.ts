/**
 * 演示数据：未配置 PingCode 或接口无数据时展示，结构与正式报告一致
 */
import type { QualityReportPayload } from './quality-report-types';

export function getDemoQualityReport(periodLabel: string, compareLabel: string): QualityReportPayload {
    return {
        periodLabel,
        compareLabel,
        source: 'demo',
        indicators: [
            {
                name: '有效反馈问题数',
                currentValue: '204',
                previousValue: '265',
                compareNote: '整体波动较小',
                status: 'GREEN',
            },
            {
                name: '线上代码缺陷问题数',
                currentValue: '139',
                previousValue: '178',
                compareNote: '较 2024 年下降约 21%，符合预期',
                status: 'GREEN',
            },
            {
                name: '线上问题修复率',
                currentValue: '96.5%',
                previousValue: '96.3%',
                compareNote: '较 2024 年提升 0.2%，基本持平',
                status: 'GREEN',
            },
            {
                name: '线上新引入问题数（占比）',
                currentValue: '34（14.3%）',
                previousValue: '51（17.5%）',
                compareNote: '较 2024 年下降约 3.2 个百分点',
                status: 'GREEN',
            },
            {
                name: '线上P1问题数',
                currentValue: '5',
                previousValue: '5',
                compareNote: '无波动',
                status: 'GREEN',
            },
            {
                name: '线上紧急回滚数',
                currentValue: '2',
                previousValue: '6',
                compareNote: '较 2024 年下降约 67%',
                status: 'GREEN',
            },
            {
                name: '线上资损数',
                currentValue: '2',
                previousValue: '0',
                compareNote: '较 2024 年增加 2 起；金额不大但需警惕',
                status: 'RED',
            },
        ],
        financialLosses: {
            summary: '共 2 次，前端 1 次，后端 1 次',
            rows: [
                {
                    time: '2025-3-16',
                    description:
                        '#HLGISV-8930 【资损-前端】「抖店」批量修改-Excel 导入特殊字符变 42（示例）',
                    detail:
                        '发生原因：编码识别边界问题；赔偿：向受影响用户补偿会员时长。详见复盘文档。',
                },
                {
                    time: '2025-11-26',
                    description: '#HLGISV-xxxx 【资损-后端】批量修改导致商品异常下架（示例）',
                    detail: '根因：接口幂等与状态机；已修复并复盘。',
                },
            ],
        },
        rollbacks: {
            summary: '共 2 次，前端 2 次，后端 0 次',
            rows: [
                {
                    time: '2025-2-26',
                    description: '#HLGISV-8718 【回滚-前端】「抖店」类目属性值回显异常（示例）',
                    detail:
                        '引入原因：边界用例未覆盖；修复方案：补丁版本；影响范围：抖店与小商店等。',
                },
                {
                    time: '2025-11-29',
                    description: '#HLGISV-xxxx 【回滚-前端】活动页兼容问题（示例）',
                    detail: '引入原因：活动配置组合；已补充回归用例。',
                },
            ],
        },
        p1PlusBugs: {
            title: 'P1 级及以上 Bug（无 P0）分析：共 5 个',
            rows: [
                {
                    index: 1,
                    priority: 'P1',
                    platform: '抖店',
                    description:
                        '#HLGISV-8718 【回滚-前端】「抖店」类目属性值回显异常（示例链接）',
                    rootCause: '详见复盘文档；测试边界补充。',
                },
                {
                    index: 2,
                    priority: 'P1',
                    platform: '抖店',
                    description: '#HLGISV-8930 【资损-前端】批量修改导入异常（示例）',
                    rootCause: '详见复盘：乱码识别成 42 问题。',
                },
                {
                    index: 3,
                    priority: 'P1',
                    platform: 'TBGR',
                    description: '#HLGISV-xxxx 【资损-后端】批量修改导致下架（示例）',
                    rootCause: '上线前一日变更引入；已回滚与修复。',
                },
                {
                    index: 4,
                    priority: 'P1',
                    platform: '抖店',
                    description: '#HLGISV-xxxx 其它 P1 问题（示例）',
                    rootCause: '代码评审与灰度策略优化。',
                },
                {
                    index: 5,
                    priority: 'P1',
                    platform: '抖店',
                    description: '#HLGISV-xxxx 其它 P1 问题（示例）',
                    rootCause: '监控与告警补齐。',
                },
            ],
        },
        newIntroBugs: {
            summary: '共 34 个新引入问题',
            rows: [
                {
                    id: 'HLGISV-8718',
                    title: '【回滚 - 前端】「抖店」类目属性值回显异常',
                    platform: '抖店',
                    priority: 'P1',
                    state: '已关闭',
                    url: 'https://pingcode.intra.gaoding.com/pjm/items/HLGISV-8718',
                    createdAt: '2025-02-26T10:00:00.000Z',
                    description: '【回滚 - 前端】「抖店」类目属性值回显异常',
                    introductionReason:
                        '前端类目组件对平台返回的空值处理不完整，与历史数据兼容逻辑遗漏（示例）。',
                },
            ],
        },
        newIntroNote:
            '新引入问题：当前周期内标记为「新引入」的缺陷占比 14.3%，较对比周期下降。',
        charts: {
            repairRate: 96.5,
            newIntroPercent: 14.3,
            priorityPie: [
                { label: '普通', count: 118, percent: 57.84 },
                { label: '较低', count: 80, percent: 39.22 },
                { label: '较高', count: 4, percent: 1.96 },
                { label: '最低', count: 2, percent: 0.98 },
            ],
            platformRadar: [
                { label: '抖店', value: 85 },
                { label: '京东微应用', value: 42 },
                { label: '后端', value: 60 },
                { label: '淘宝', value: 35 },
                { label: '拼多多', value: 28 },
            ],
            problemCategoryPie: [
                { label: '代码缺陷', count: 80, percent: 39.22 },
                { label: '需求设计缺陷', count: 50, percent: 24.51 },
                { label: '第三方问题', count: 30, percent: 14.71 },
                { label: '无法复现', count: 20, percent: 9.80 },
                { label: 'UI 设计缺陷', count: 15, percent: 7.35 },
                { label: '非问题', count: 9, percent: 4.41 },
            ],
            defectTypePie: [
                { label: '功能', count: 100, percent: 49.02 },
                { label: '用户体验', count: 40, percent: 19.61 },
                { label: '性能', count: 25, percent: 12.25 },
                { label: '兼容性', count: 15, percent: 7.35 },
                { label: '数据', count: 10, percent: 4.90 },
                { label: '安全', count: 8, percent: 3.92 },
                { label: '埋点', count: 6, percent: 2.94 },
            ],
            monthlyTrend: [
                { month: '01', count: 18 },
                { month: '02', count: 15 },
                { month: '03', count: 27 },
                { month: '04', count: 16 },
                { month: '05', count: 19 },
                { month: '06', count: 17 },
                { month: '07', count: 14 },
                { month: '08', count: 12 },
                { month: '09', count: 16 },
                { month: '10', count: 18 },
                { month: '11', count: 20 },
                { month: '12', count: 14 },
            ],
            warningLine: 5,
            chartNotes: {
                repair: '较对比周期修复率基本持平或略升。',
                newIntro: '新引入占比下降，需持续关注大促月份波动。',
                priority:
                    'P1 及以上共 5 个，其中资损相关 2 起需重点跟进（示例口径）。',
                platform: '各平台缺陷分布与迭代节奏相关，抖店占比较高。',
                trend: '月均约 19 单，对比周期月均约 23 单；大促月（如 11 月）略高。',
                problemCategory: '问题分类分布',
                defectType: '缺陷类别分布',
            },
        },
        narrative: {
            title: '核心发现',
            summary:
                '基于 7 项核心质量指标，本期整体向好，但线上资损风险上升需立即关注。',
            bullets: [
                '6 项指标改善或持平（反馈量、代码缺陷、修复率、新引入占比、P1、回滚）。',
                '1 项恶化：线上资损由 0 增至 2，需专项复盘与防控。',
                '代码缺陷下降约 21%，紧急回滚下降约 67%，质量改进明显。',
            ],
        },
    };
}
