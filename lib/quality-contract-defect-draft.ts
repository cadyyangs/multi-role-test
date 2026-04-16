function methodLabel(method: string) {
    if (method === 'code_review') return '代码走查';
    if (method === 'api_test') return '接口测试';
    if (method === 'ui_test') return 'UI测试';
    return method;
}

export function buildDefectPriority(level?: string | null) {
    if (level === 'P0') return 'P0';
    if (level === 'P1') return 'P1';
    return 'P2';
}

function parseDetails(raw: string | null) {
    if (!raw) return {};
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

export function buildDefectDraft(execution: {
    verificationMethod: string;
    conclusion: string;
    evidence: string | null;
    reviewNote: string | null;
    details: string | null;
    testRun: {
        runId: string;
        taskName: string | null;
        taskDescription: string | null;
        platform: string | null;
        environment: string;
        startTime: Date;
    };
    contract: {
        code: string;
        title: string;
        module: string;
        level: string;
        rule: string;
        boundaryHints: string | null;
        source: string | null;
        relatedDefects: string | null;
    };
}) {
    const details = parseDetails(execution.details) as Record<string, unknown>;
    const fileHits = Array.isArray(details.fileHits) ? details.fileHits.slice(0, 5) : [];
    const matchedTokens = Array.isArray(details.matchedTokens) ? details.matchedTokens.slice(0, 8) : [];
    const failedCaseIds = Array.isArray(details.failedCaseIds) ? details.failedCaseIds.slice(0, 10) : [];
    const matchScore = typeof details.matchScore === 'number' ? details.matchScore : null;

    const defectPriority = buildDefectPriority(execution.contract.level);
    const defectDraftTitle = `[${defectPriority}] ${execution.contract.code} ${execution.contract.title} 契约验证失败`;
    const lines = [
        `标题：${execution.contract.code} ${execution.contract.title}`,
        '',
        '一、运行背景',
        `- 契约编号：${execution.contract.code}`,
        `- 契约模块：${execution.contract.module}`,
        `- 契约级别：${execution.contract.level}`,
        `- 验证方式：${methodLabel(execution.verificationMethod)}`,
        `- 执行结论：${execution.conclusion}`,
        `- 运行 ID：${execution.testRun.runId}`,
        `- 任务名称：${execution.testRun.taskName || '-'}`,
        `- 任务描述：${execution.testRun.taskDescription || '-'}`,
        `- 环境：${execution.testRun.environment}`,
        `- 平台：${execution.testRun.platform || '-'}`,
        `- 执行时间：${execution.testRun.startTime.toLocaleString('zh-CN')}`,
        '',
        '二、质量契约',
        execution.contract.rule,
        '',
        '三、现象与证据',
        execution.evidence || '暂无结构化证据，请结合执行详情补充。',
    ];

    if (execution.contract.boundaryHints) {
        lines.push('', '四、边界提示', execution.contract.boundaryHints);
    }

    if (failedCaseIds.length > 0) {
        lines.push('', '五、相关失败用例', failedCaseIds.map((item) => `- ${String(item)}`).join('\n'));
    }

    if (fileHits.length > 0) {
        lines.push('', '六、疑似相关文件', fileHits.map((item) => `- ${String(item)}`).join('\n'));
    }

    if (matchedTokens.length > 0 || matchScore !== null) {
        lines.push('', '七、AI 命中信息');
        if (matchScore !== null) {
            lines.push(`- 命中分数：${matchScore}`);
        }
        if (matchedTokens.length > 0) {
            lines.push(`- 命中词：${matchedTokens.map((item) => String(item)).join('、')}`);
        }
    }

    lines.push('', '八、处理建议', '- 结合契约规则与执行证据复核实现', '- 修复后至少回归本契约对应验证方式');

    if (execution.reviewNote) {
        lines.push('', '九、QA 备注', execution.reviewNote);
    }

    if (execution.contract.source || execution.contract.relatedDefects) {
        lines.push('', '十、关联信息');
        if (execution.contract.source) {
            lines.push(`- 来源：${execution.contract.source}`);
        }
        if (execution.contract.relatedDefects) {
            lines.push(`- 历史缺陷：${execution.contract.relatedDefects}`);
        }
    }

    return {
        defectPriority,
        defectDraftTitle,
        defectDraftBody: lines.join('\n'),
    };
}

export function buildPingCodeDraftPayload(input: {
    defectPriority: string;
    defectDraftTitle: string;
    defectDraftBody: string;
    contract: {
        code: string;
        module: string;
        level: string;
    };
    testRun: {
        runId: string;
        environment: string;
        platform: string | null;
        taskName: string | null;
    };
}) {
    return {
        title: input.defectDraftTitle,
        description: input.defectDraftBody,
        priority: input.defectPriority,
        labels: [
            '质量契约',
            input.contract.code,
            input.contract.module,
            input.testRun.environment,
            input.testRun.platform || 'unknown-platform',
        ],
        customFields: {
            contractCode: input.contract.code,
            contractLevel: input.contract.level,
            module: input.contract.module,
            runId: input.testRun.runId,
            environment: input.testRun.environment,
            platform: input.testRun.platform,
            taskName: input.testRun.taskName,
        },
    };
}
