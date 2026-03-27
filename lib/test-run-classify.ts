/**
 * 判断测试任务是否包含「用例库」用例（非 Playwright 内置 HOME-001 等）
 * 用于趋势分析 /test-trends 与统计 API 区分执行来源
 */

/** 与 lib/playwright-runner.ts 中 TEST_CASES 的 caseId 及系统占位一致 */
export const PLAYWRIGHT_BUILTIN_CASE_IDS = new Set([
    'HOME-001',
    'PRODUCT-001',
    'BATCH-001',
    'ORDER-001',
    'MATERIAL-001',
    'SYSTEM-ERROR',
]);

export type RunCaseSource = 'library' | 'builtin' | 'empty';

/**
 * 从 TestRun.summary JSON 读取任务来源（由「开始执行」时写入，表示是否从用例库勾选）
 */
export function parseCaseSourceFromSummary(summaryJson: string | null | undefined): 'library' | 'builtin' | undefined {
    if (!summaryJson) {
        return undefined;
    }
    try {
        const s = JSON.parse(summaryJson) as { caseSource?: string };
        if (s.caseSource === 'library' || s.caseSource === 'builtin') {
            return s.caseSource;
        }
    } catch {
        /* 非 JSON 或结构异常时回退到按结果推断 */
    }
    return undefined;
}

/**
 * 根据单次运行的结果行判断来源：含任意非内置 caseId 则视为库内用例任务
 */
export function classifyRunByResults(caseIds: string[]): RunCaseSource {
    if (caseIds.length === 0) {
        return 'empty';
    }
    const hasNonBuiltin = caseIds.some((id) => !PLAYWRIGHT_BUILTIN_CASE_IDS.has(id));
    if (hasNonBuiltin) {
        return 'library';
    }
    return 'builtin';
}

/**
 * 趋势统计用：优先 summary.caseSource（覆盖「仅勾选内置 ID 仍算库内任务」），否则按结果 caseId 推断
 */
export function resolveRunCaseSource(
    summaryJson: string | null | undefined,
    caseIds: string[],
): RunCaseSource {
    const fromSummary = parseCaseSourceFromSummary(summaryJson);
    if (fromSummary) {
        return fromSummary;
    }
    return classifyRunByResults(caseIds);
}
