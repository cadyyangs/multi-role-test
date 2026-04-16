/**
 * 历史「仅生成 Cursor 提示词、未跑自动化」的 TestRun.summary 识别（兼容列表/详情状态展示）
 */

export function isLegacyMultiRolePromptOnlyStub(summaryJson: string | null | undefined): boolean {
    if (!summaryJson?.trim()) {
        return false;
    }
    try {
        const s = JSON.parse(summaryJson) as { executionPipeline?: string; cursorPrompt?: string };
        return s.executionPipeline === 'multi_role_test' && typeof s.cursorPrompt === 'string';
    } catch {
        return false;
    }
}
