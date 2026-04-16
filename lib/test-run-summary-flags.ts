/**
 * TestRun.summary JSON 中与执行模式相关的标记解析
 * builtinFullSuite：testType=all 且未勾选库内用例时，跑满内置 Playwright 冒烟用例（非 Cursor multi-role-test 技能）
 */

export function parseBuiltinFullSuiteFromSummary(summaryJson: string | null | undefined): boolean {
    if (!summaryJson?.trim()) {
        return false;
    }
    try {
        const s = JSON.parse(summaryJson) as {
            builtinFullSuite?: boolean;
            /** 历史字段，与 builtinFullSuite 同义 */
            multiRoleAll?: boolean;
        };
        return s.builtinFullSuite === true || s.multiRoleAll === true;
    } catch {
        return false;
    }
}
