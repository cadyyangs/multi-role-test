import fs from 'node:fs';
import path from 'node:path';

let cachedGuangdadaSkillPath: string | null = null;

/**
 * 逛答答分析 skill 目录（用于提示词中的「严格遵循 skill」路径）。
 * - 优先 `GUANGDADA_ANALYSIS_SKILL_PATH`
 * - 否则若存在 `~/.cursor/skills/guangdada-analysis` 则用其（本机 Cursor）
 * - 否则若存在 `~/.openclaw/workspace/skills/guangdada-analysis` 则用其（与服务器 OpenClaw 同步后的位置）
 */
export function getGuangdadaSkillPath(): string {
    if (cachedGuangdadaSkillPath) {
        return cachedGuangdadaSkillPath;
    }
    const fromEnv = process.env.GUANGDADA_ANALYSIS_SKILL_PATH?.trim();
    if (fromEnv) {
        cachedGuangdadaSkillPath = fromEnv;
        return cachedGuangdadaSkillPath;
    }
    const home = process.env.HOME || '';
    const cursorPath = path.join(home, '.cursor/skills/guangdada-analysis');
    const openclawWorkspacePath = path.join(home, '.openclaw/workspace/skills/guangdada-analysis');
    try {
        if (fs.existsSync(cursorPath)) {
            cachedGuangdadaSkillPath = cursorPath;
        } else if (fs.existsSync(openclawWorkspacePath)) {
            cachedGuangdadaSkillPath = openclawWorkspacePath;
        } else {
            cachedGuangdadaSkillPath = cursorPath;
        }
    } catch {
        cachedGuangdadaSkillPath = cursorPath;
    }
    return cachedGuangdadaSkillPath;
}

export type GuangdadaPromptInput = {
    rawText: string;
    issueDescription: string;
    screenshotRefs: string[];
    platformHint: string;
    functionScenario: string;
    issueCategory: string;
    requiredInputStatus: 'complete' | 'incomplete';
    missingRequiredInputs: string[];
    knowledge: string;
    knowledgeTitle: string;
    knowledgeReason: string;
    knowledgeSolution: string;
    codebaseContext: string;
};

export type GuangdadaMerchantReplyPromptInput = {
    rawText: string;
    troubleshootingResult: string;
    missingRequiredInputs: string[];
};

export type GuangdadaKnowledgeDraftTemplateInput = {
    summary: string;
    issueDescription: string;
    troubleshootingResult: string;
    followUpChecklist: string[];
    matched: boolean;
};

export type GuangdadaPingCodeDraftTemplateInput = {
    registerMode: 'issue' | 'requirement';
    rawText: string;
    summary: string;
    sellerId: string;
    itemId: string;
    activityId: string;
    orderNo: string;
    issueDescription: string;
    /** 解析出的「需求详情」字段；转需求单标题优先用此字段 */
    requirementDetail: string;
    screenshotRefs: string[];
    troubleshootingResult: string;
    followUpChecklist: string[];
};

export function buildGuangdadaSkillPrompt(input: GuangdadaPromptInput) {
    const hasKnowledge = Boolean(input.knowledgeTitle && input.knowledgeSolution && input.knowledgeSolution.trim() !== '无');

    const system = `你是"逛答答"问题分析助手，当前必须严格遵循 skill：${getGuangdadaSkillPath()}。

核心原则:
- 知识库优先：命中知识库时，只输出知识库的解决方式，不要引入代码分析;
- 代码仅作补充：只有知识库无匹配时，才用代码上下文推断;
- 不编造：没有依据时直接说不知道，不要假装已排查。`;

    const user = `请根据下面信息输出"问题分析结果"。

【问题原文】
${input.rawText}

【解析后问题情况】
${input.issueDescription || '未提取到问题情况'}

【截图引用】
${input.screenshotRefs.length > 0 ? input.screenshotRefs.join('\n') : '无'}

【平台判断】
${input.platformHint}

【功能场景】
${input.functionScenario}

【问题分类】
${input.issueCategory}

【必要输入检查】
${input.requiredInputStatus === 'complete' ? 'complete' : `incomplete：${input.missingRequiredInputs.join('、')}`}

【知识库支撑】
${input.knowledge || '无匹配知识'}

【当前命中的知识库标题】
${input.knowledgeTitle || '无'}

【当前命中的知识库原因】
${input.knowledgeReason || '无'}

【当前命中的知识库解决方式】
${input.knowledgeSolution || '无'}

【代码仓库辅助上下文】
${input.codebaseContext || '无'}

输出要求（二选一）:

**情况 A：命中知识库（有标题且解决方式不是"无"）**
- 第一段：直接输出知识库的解决方式，翻译成自然语言，不要加"根据知识库""处理方式是"这类前缀;
- 第二段：写"建议……"开头的下一步建议;
- 不要引入代码仓库上下文，不要写"从代码看"这类话。

**情况 B：知识库无匹配（标题或解决方式为"无"）**
- 第一段：如果有代码上下文，写"从代码逻辑看……"的推断;如果没有，写"暂未命中知识库，无法直接定位原因";
- 第二段：写"建议……"开头的下一步建议;
- 语气用"初步更像是……""可能……"，不要说成已证实的事实。

通用要求:
- 不要重复输出平台判断、功能场景、问题分类、必要输入检查、知识库标题这些抬头;
- 知识库的解决方式如果是原始表格字段或无效元信息，直接忽略，说明这条知识没有可执行内容;
- 语气干脆，去掉"这边帮您""我们先""的话"这类客套话。`;

    console.log('[guangdada-skill-prompt] hasKnowledge:', hasKnowledge);

    return { system, user };
}

export function buildGuangdadaMerchantReplyPrompt(input: GuangdadaMerchantReplyPromptInput) {
    const system = `你是"逛答答"商家回复话术助手,当前必须严格遵循 skill:${getGuangdadaSkillPath()}。

你的任务是把已有的排查结果改写成客服可直接回复商家的话术。
请遵循这些原则:
1. 用自然语言回复,只给有用信息,不要废话;
2. 不要使用"命中知识库""规则匹配""排查链路"等内部术语;
3. 不要承诺没有证据支撑的修复结果;
4. 如果信息不足,直接说需要补充什么;
5. 去掉"这边帮您""我们先""辛苦""麻烦"这类客套话,语气干脆。`;

    const user = `请把下面内容改写成客服回复商家的话术。

【问题原文】
${input.rawText}

【排查建议/结果】
${input.troubleshootingResult}

【当前缺少的信息】
${input.missingRequiredInputs.length > 0 ? input.missingRequiredInputs.join('、') : '无'}

直接输出可发送给商家的一段话,不要加标题,不要解释过程,不要客套话。`;

    return { system, user };
}

export function buildGuangdadaKnowledgeDraftTemplate(
    input: GuangdadaKnowledgeDraftTemplateInput,
) {
    const checklistSection =
        input.followUpChecklist.length > 0
            ? input.followUpChecklist.map((item) => `- ${item}`).join('\n')
            : '- 待补充排查步骤';

    return {
        title: input.matched
            ? input.summary.replace(/^匹配到[^:]+:/, '').trim() || input.summary
            : input.summary,
        platform: '多平台',
        ruleType: input.matched ? '业务规则' : '技术规则',
        scenarios: input.summary,
        content: `## 问题现象\n${input.issueDescription || '待补充'}\n\n## 建议结论\n${input.troubleshootingResult}\n\n## 排查建议\n${checklistSection}`,
    };
}

export function buildGuangdadaPingCodeDraftTemplate(
    input: GuangdadaPingCodeDraftTemplateInput,
) {
    const title = buildPingCodeTitle(input);
    const description = buildPingCodeDescription(input);

    return {
        mode: input.registerMode,
        title,
        description,
        suggestedAction:
            input.registerMode === 'issue'
                ? '建议登记为问题单,进入排查与跟进流程。'
                : '建议转为需求,进入产品评估与排期流程。',
    } as const;
}

function buildPingCodeTitle(input: GuangdadaPingCodeDraftTemplateInput) {
    // 1. 提取功能前缀
    let prefix = '';
    const funcMatch = input.rawText.match(/\*?【功能】\s*[:：]\s*(.+?)\n/);
    if (funcMatch?.[1]) {
        prefix = `【${funcMatch[1].trim()}】`;
    }

    // 2. 尝试从解析出的 issueDescription 提取（排除包含多行元数据的“大杂烩”文本）
    const isDump = input.issueDescription && (input.issueDescription.split('\n').length > 2 || input.issueDescription.length > 60);
    if (input.issueDescription && !isDump) {
        const issueDescTitle = formatPingCodeTitleFromIssueDescription(input.issueDescription);
        if (issueDescTitle) {
            return prefix ? `${prefix}${issueDescTitle.slice(0, 80)}` : issueDescTitle.slice(0, 80);
        }
    }

    // 3. 需求单优先从【需求详情】提取
    if (input.registerMode === 'requirement') {
        const fromRequirementDetail = firstNonEmpty([
            formatPingCodeTitleFromRequirementDetail(input.requirementDetail),
            extractRequirementDetailLineTitle(input.rawText),
            extractRequirementDetailLineTitle(input.issueDescription),
        ]);
        if (fromRequirementDetail) {
            return prefix ? `${prefix}${fromRequirementDetail.slice(0, 80)}` : fromRequirementDetail.slice(0, 80);
        }
    }

    // 4. 兜底：从原文中提取包含“问题情况/反馈/描述/现象”的行
    const lines = normalizePingCodeText(input.rawText).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    for (const line of lines) {
        if (/问题(情况|描述|反馈|现象)[:：]/.test(line)) {
            const content = line.replace(/^.*?问题(情况|描述|反馈|现象)\s*[:：]\s*/, '');
            if (content) {
                const summary = content.split(/[。！？!?；；]/)[0]?.trim() || content;
                return prefix ? `${prefix}${summary.slice(0, 80)}` : summary.slice(0, 80);
            }
        }
    }
    // 如果包含“反馈”、“异常”、“报错”等关键信息的长句，作为备选
    for (const line of lines) {
        if (line.length > 10 && /(反馈|异常|报错|问题|无法|失败)/.test(line)) {
            let content = line.replace(/^.*?[:：]\s*/, '');
            content = content.replace(/^\*?【[^】]+】\s*/, ''); // 移除 *【xxx】 标签
            content = content.replace(/^(用户反馈|问题)[：:，,]?\s*/, '');
            if (content.length > 5) {
                const summary = content.split(/[。！？!?；；]/)[0]?.trim() || content;
                return prefix ? `${prefix}${summary.slice(0, 80)}` : summary.slice(0, 80);
            }
        }
    }

    // 5. 最终兜底
    const source = firstNonEmpty([
        extractTitleCandidate(input.rawText),
        extractTitleCandidate(input.issueDescription),
    ]);
    const fallback = input.registerMode === 'requirement' ? '需求待确认' : '问题待确认';
    const baseTitle = (source || fallback).slice(0, 80);
    return prefix ? `${prefix}${baseTitle}` : baseTitle;
}

function formatPingCodeTitleFromIssueDescription(value: string) {
    const cleaned = String(value || '')
        .replace(/@\S+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) {
        return '';
    }
    // 取第一句话作为标题
    const sentence = cleaned.split(/[。！？!?；；]/)[0]?.trim() || cleaned;
    return sentence || cleaned;
}

function formatPingCodeTitleFromRequirementDetail(value: string) {
    const cleaned = String(value || '')
        .replace(/@\S+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) {
        return '';
    }
    const sentence = cleaned.split(/[。！？!?；;]/)[0]?.trim() || cleaned;
    return sentence || cleaned;
}

/** 从全文或片段中匹配「需求详情：xxx」一行，用于未单独解析出字段时的兜底 */
function extractRequirementDetailLineTitle(text: string) {
    const m = String(text || '').match(/\*?\s*需求详情\s*[:：]\s*([^\n]+)/i);
    if (!m?.[1]) {
        return '';
    }
    return formatPingCodeTitleFromRequirementDetail(m[1]);
}

function extractTitleCandidate(text: string) {
    const lines = extractMeaningfulPingCodeLines(text, { keepMetadataLines: false });
    const bestLine = lines
        .slice()
        .sort((left, right) => scorePingCodeTitleLine(right) - scorePingCodeTitleLine(left))[0] || '';
    if (!bestLine) {
        return '';
    }

    const cleaned = bestLine
        .replace(/^用户反馈[:：]?\s*/i, '')
        .replace(/^问题(描述|现象|反馈)[:：]?\s*/i, '')
        .replace(/^从当前描述看[，,:：]?\s*/, '')
        .replace(/^当前问题现象是[“"]?/, '')
        .replace(/[”"]$/, '')
        .replace(/用户反馈/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    const sentence = cleaned.split(/[。！？!?；;]/)[0]?.trim() || cleaned;
    return sentence || cleaned;
}

function buildPingCodeDescription(input: GuangdadaPingCodeDraftTemplateInput) {
    const bodyLines: string[] = [];

    const originalFeedbackLines = dedupePingCodeLines(extractOriginalFeedbackLines(input.rawText));
    if (originalFeedbackLines.length > 0) {
        bodyLines.push(...originalFeedbackLines);
    } else {
        const fallbackLines = dedupePingCodeLines(extractOriginalFeedbackLines(input.issueDescription));
        if (fallbackLines.length > 0) {
            bodyLines.push(...fallbackLines);
        }
    }

    const lines = dedupePingCodeLines(bodyLines);

    const screenshotRefs = dedupePingCodeLines((input.screenshotRefs || []).map((item) => String(item || '').trim()).filter(Boolean));
    if (screenshotRefs.length > 0) {
        if (lines.length > 0) {
            lines.push('');
        }
        lines.push('问题截图：');
        screenshotRefs.forEach((ref, index) => {
            lines.push(`截图${index + 1}：`);
            lines.push(ref);
        });
    }

    return lines.join('\n').trim();
}

function normalizePingCodeText(text: string) {
    return String(text || '')
        .split(/\r?\n/)
        .map((line) =>
            line
                .trim()
                .replace(/^@(逛逛助手|逛答答|狂逛助手)\s*/g, '')
                .replace(/^(登记问题|转需求|转为需求)[:：\s-]*/i, '')
                .replace(/\[图片\]/g, '')
                .trim(),
        )
        .filter(Boolean)
        .join('\n')
        .trim();
}

function isIdentifierOnlyLine(line: string) {
    return /^(id|卖家id|商家id|店铺id|sellerid|宝贝id|商品id|活动id|订单号|工单编号|单号)[:：]/i.test(line.trim());
}

function extractMeaningfulPingCodeLines(
    text: string,
    options: { keepMetadataLines: boolean },
) {
    return normalizePingCodeText(text)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .filter((line) => !isPingCodeNoiseLine(line))
        .filter((line) => options.keepMetadataLines || !looksLikeMetadataLine(line));
}

function extractOriginalFeedbackLines(text: string) {
    return normalizePingCodeText(text)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .filter((line) => !isPingCodeStructuralNoiseLine(line));
}

function isPingCodeNoiseLine(line: string) {
    if (!line) {
        return true;
    }

    return (
        isIdentifierOnlyLine(line) ||
        /^问题截图[:：]/.test(line) ||
        /^已粘贴图片\d*$/i.test(line) ||
        /^(登记问题|转需求|转为需求)$/i.test(line) ||
        /^#?(openclaw|agent)$/i.test(line)
    );
}

function isPingCodeStructuralNoiseLine(line: string) {
    if (!line) {
        return true;
    }

    return (
        /^问题截图[:：]/.test(line) ||
        /^已粘贴图片\d*$/i.test(line) ||
        /^(登记问题|转需求|转为需求)$/i.test(line) ||
        /^#?(openclaw|agent)$/i.test(line)
    );
}

function looksLikeMetadataLine(line: string) {
    if (!line) {
        return false;
    }
    if (isIdentifierOnlyLine(line) || /^问题截图[:：]/.test(line)) {
        return true;
    }

    return /^[^:：\n]{1,24}[:：]\s*[A-Za-z0-9_-]{1,16}$/.test(line.trim());
}

function scorePingCodeTitleLine(line: string) {
    const trimmed = String(line || '').trim();
    if (!trimmed) {
        return -999;
    }

    let score = Math.min(trimmed.length, 80);
    if (/【.+?】/.test(trimmed)) {
        score += 30;
    }
    if (/^(问题描述|问题情况|现象描述)[:：]/.test(trimmed)) {
        score += 40;
    }
    if (!/[:：]/.test(trimmed)) {
        score += 10;
    }
    if (/(错误|失败|异常|报错|提示|执行|终止|卡住|没结束|未结束|无法|一直|仍|搜索|复制|提交|审核)/.test(trimmed)) {
        score += 25;
    }
    if (looksLikeMetadataLine(trimmed)) {
        score -= 40;
    }
    return score;
}

function dedupePingCodeLines(lines: string[]) {
    const result: string[] = [];
    const seen = new Set<string>();

    for (const rawLine of lines) {
        const line = String(rawLine || '').trim();
        if (!line) {
            continue;
        }
        const key = line.replace(/\s+/g, ' ').trim();
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        result.push(line);
    }

    return result;
}

function firstNonEmpty(values: string[]) {
    return values.find((value) => String(value || '').trim()) || '';
}
