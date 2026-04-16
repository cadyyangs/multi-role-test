import { access } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { prisma } from '@/lib/db';
import {
    buildGuangdadaKnowledgeDraftTemplate,
    buildGuangdadaMerchantReplyPrompt,
    buildGuangdadaPingCodeDraftTemplate,
    buildGuangdadaSkillPrompt,
} from '@/lib/guangdada-skill-prompt';
import { extractRuleTableFields } from '@/lib/rule-table-fields';

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_API_BASE =
    process.env.OPENAI_API_BASE || 'https://dashscope.aliyuncs.com/compatible-mode/v1';
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'qwen-plus';
const MIN_KNOWLEDGE_CONFIDENCE = 0.85;
const MUSTANG_VIEW_COMMON_PATH = '/Users/yanghuangmei/mustang_view/common';
const RG_BINARY_PATH = process.env.RG_BINARY_PATH || '/Applications/Codex.app/Contents/Resources/rg';
const execFileAsync = promisify(execFile);

export type GuangdadaFunctionScenario =
    | '复制商品'
    | '克隆商品'
    | '批量修改'
    | '主图图标/主图打标'
    | '商品管理'
    | '海报投放'
    | '未识别功能场景';

export type GuangdadaIssueCategory =
    | '失败报错类'
    | '操作后效果不对'
    | '平台规则或业务规则限制'
    | '图片、主图、海报、SKU 结构问题'
    | '链接、插件、登录、授权问题'
    | '价格、库存、活动与投放类'
    | '订购、权益、点数与版本规则'
    | '功能差异与数量限制'
    | '快捷答复或路径说明'
    | '未知或混合问题';

export type GuangdadaPlatform =
    | '淘宝'
    | '天猫'
    | '抖音'
    | '京东'
    | '小红书'
    | '京东微应用'
    | '微信小店'
    | '拼多多'
    | '快手'
    | '多店铺'
    | '多平台'
    | '有赞'
    ;

export type GuangdadaResolvedPlatform = GuangdadaPlatform | '未明确平台';

export type GuangdadaReport = {
    rawText: string;
    platformHint: GuangdadaResolvedPlatform;
    sellerId: string;
    itemId: string;
    activityId: string;
    orderNo: string;
    businessIdBundle: string;
    issueDescription: string;
    screenshotRefs: string[];
    summary: string;
    missingFields: string[];
};

export type GuangdadaMatch = {
    id: string;
    code: string;
    title: string;
    platform: string;
    module: string;
    functionName: string;
    failureMessage: string;
    problemDescription: string;
    remark: string;
    sopContent: string;
    cause: string;
    failureReason: string;
    solution: string;
    commands: string | null;
    links: string | null;
    confidence: number;
    platformMatched: boolean;
    strongIssueMatch: boolean;
    sourceType: 'problem_scenario' | 'rule';
    sourceLabel: string;
};

export type GuangdadaAnalysisResult = {
    report: GuangdadaReport;
    platformHint: string;
    functionScenario: GuangdadaFunctionScenario;
    issueCategory: GuangdadaIssueCategory;
    requiredInputStatus: 'complete' | 'incomplete';
    requiredInputs: string[];
    missingRequiredInputs: string[];
    knowledgeSupport: string[];
    matched: boolean;
    needsHuman: boolean;
    registerMode: 'none' | 'issue' | 'requirement';
    summary: string;
    answer: string;
    troubleshootingResult: string;
    followUpChecklist: string[];
    matchedScenarios: GuangdadaMatch[];
    mentions: Array<{ name: string; userId: string }>;
    merchantServiceScript: string;
    verificationNote: string;
    matchedKnowledge: {
        title: string;
        sourceLabel: string;
        platform: string;
        platformMatched: boolean;
        module: string;
        functionName: string;
        failureMessage: string;
        reason: string;
        solution: string;
    } | null;
    knowledgeDraft: {
        code: string;
        title: string;
        platform: string;
        ruleType: string;
        content: string;
        scenarios: string;
    };
    pingcodeDrafts: {
        issue: {
            mode: 'issue';
            title: string;
            description: string;
            suggestedAction: string;
        };
        requirement: {
            mode: 'requirement';
            title: string;
            description: string;
            suggestedAction: string;
        };
    };
    pingcodeDraft: {
        mode: 'issue' | 'requirement';
        title: string;
        description: string;
        suggestedAction: string;
    } | null;
};

const FIELD_LABELS = {
    sellerId: ['卖家ID', '商家ID', '店铺', '店铺信息', 'ID'],
    itemId: ['宝贝ID', '商品ID', '宝贝id', '商品id'],
    activityId: ['活动ID'],
    orderNo: ['订单号'],
    issueDescription: ['问题情况', '问题描述', '现象描述'],
    screenshot: ['问题截图', '截图', '图片'],
};

export async function analyzeGuangdadaText(input: {
    text: string;
    manualOwner?: { name?: string; userId?: string };
    taxonomyOverrides?: {
        platformHint?: GuangdadaPlatform;
        functionScenario?: GuangdadaFunctionScenario;
        issueCategory?: GuangdadaIssueCategory;
    };
}) {
    const detectedReport = parseIssueReport(input.text);
    const report =
        input.taxonomyOverrides?.platformHint != null
            ? { ...detectedReport, platformHint: input.taxonomyOverrides.platformHint }
            : detectedReport;
    const platformHints =
        input.taxonomyOverrides?.platformHint != null
            ? [input.taxonomyOverrides.platformHint]
            : detectPlatforms(report.rawText);
    const functionScenario =
        input.taxonomyOverrides?.functionScenario || detectFunctionScenario(report);
    const issueCategory =
        input.taxonomyOverrides?.issueCategory || classifyProblem(report, functionScenario);
    const requiredInputs = getRequiredInputs(issueCategory, functionScenario);
    const registerMode = detectRegisterMode(input.text);
    const matchedScenarios = await findMatchedScenarios(report, {
        issueCategory,
        functionScenario,
        platformHints,
    });
    const topMatch = matchedScenarios[0] ?? null;
    const matched = Boolean(topMatch && topMatch.confidence >= MIN_KNOWLEDGE_CONFIDENCE);
    const needsHuman = !matched;
    const missingRequiredInputs = collectRequiredInputGaps({
        report,
        functionScenario,
        requiredInputs,
    });
    const requiredInputStatus =
        missingRequiredInputs.length === 0 ? ('complete' as const) : ('incomplete' as const);
    const followUpChecklist = topMatch
        ? extractChecklist(topMatch.sopContent)
        : missingRequiredInputs.length > 0
          ? missingRequiredInputs.map((field) => `补充${field}`)
          : report.missingFields.map((field) => `补充${field}`);
    const summary = matched
        ? `匹配到${topMatch?.sourceLabel}：${topMatch?.title}`
        : '未命中高置信度知识库内容';
    const knowledgeSupport = buildKnowledgeSupport(matchedScenarios);
    const matchedKnowledge =
        matched && topMatch
            ? {
                  title: topMatch.title,
                  sourceLabel: topMatch.sourceLabel,
                  platform: topMatch.platform,
                  platformMatched: topMatch.platformMatched,
                  module: topMatch.module,
                  functionName: topMatch.functionName,
                  failureMessage: topMatch.failureMessage,
                  reason: resolveKnowledgeReason(topMatch),
                  solution: resolveKnowledgeSolution(topMatch),
              }
            : null;
    const troubleshootingResult = await buildTroubleshootingResult({
        report,
        functionScenario,
        issueCategory,
        requiredInputStatus,
        missingRequiredInputs,
        matched,
        matchedScenarios,
        followUpChecklist,
        matchedKnowledge,
    });
    const answer = matched
        ? `已结合知识库完成分析，建议优先按排查建议处理。`
        : '当前未命中高置信度知识库内容，建议转人工排查。';
    const mentions =
        needsHuman && input.manualOwner?.name
            ? [
                  {
                      name: input.manualOwner.name,
                      userId: input.manualOwner.userId ?? '',
                  },
              ]
            : [];
    const merchantServiceScript = await buildMerchantServiceScript({
        report,
        troubleshootingResult,
        matched,
        missingRequiredInputs,
        followUpChecklist,
    });

    const pingcodeDrafts = {
        issue: buildPingCodeDraft({
            report,
            registerMode: 'issue',
            summary,
            answer: troubleshootingResult,
            followUpChecklist,
        }),
        requirement: buildPingCodeDraft({
            report,
            registerMode: 'requirement',
            summary,
            answer: troubleshootingResult,
            followUpChecklist,
        }),
    };

    return {
        report,
        platformHint: report.platformHint,
        functionScenario,
        issueCategory,
        requiredInputStatus,
        requiredInputs,
        missingRequiredInputs,
        knowledgeSupport,
        matched,
        needsHuman,
        registerMode,
        summary,
        answer,
        troubleshootingResult,
        followUpChecklist,
        matchedScenarios,
        mentions,
        merchantServiceScript,
        verificationNote: buildVerificationNote({
            matched,
            needsHuman,
            missingRequiredInputs,
            matchedScenarios,
        }),
        matchedKnowledge,
        knowledgeDraft: buildKnowledgeDraft({
            report,
            matched,
            summary,
            answer: troubleshootingResult,
            followUpChecklist,
        }),
        pingcodeDrafts,
        pingcodeDraft:
            registerMode === 'none'
                ? null
                : pingcodeDrafts[registerMode],
    } satisfies GuangdadaAnalysisResult;
}

async function buildTroubleshootingResult(input: {
    report: GuangdadaReport;
    functionScenario: GuangdadaFunctionScenario;
    issueCategory: GuangdadaIssueCategory;
    requiredInputStatus: 'complete' | 'incomplete';
    missingRequiredInputs: string[];
    matched: boolean;
    matchedScenarios: GuangdadaMatch[];
    followUpChecklist: string[];
    matchedKnowledge: GuangdadaAnalysisResult['matchedKnowledge'];
}) {
    const codebaseContext = input.matched
        ? ''
        : await buildCodebaseContext(input.report, input.functionScenario, input.issueCategory);
    const codebaseConclusion =
        input.matched || !codebaseContext
            ? null
            : buildCodebaseDrivenConclusion({
                  report: input.report,
                  functionScenario: input.functionScenario,
                  codebaseContext,
              });
    const topMatch = input.matchedScenarios[0] ?? null;
    const knowledge = input.matchedScenarios
        .slice(0, 3)
        .map(
            (item, index) =>
                [
                    `【${index + 1}】${item.title}`,
                    `平台：${item.platform}`,
                    `类型：${item.module}`,
                    `原因：${resolveKnowledgeReason(item)}`,
                    `解决方式：${resolveKnowledgeSolution(item)}`,
                    `内容：${item.sopContent}`,
                ].join('\n'),
        )
        .join('\n\n');

    const fallbackLines = input.matched
        ? buildMatchedTroubleshootingFallback({
              report: input.report,
              topMatch,
              requiredInputStatus: input.requiredInputStatus,
              missingRequiredInputs: input.missingRequiredInputs,
              followUpChecklist: input.followUpChecklist,
          })
        : buildUnmatchedTroubleshootingFallback({
              report: input.report,
              requiredInputStatus: input.requiredInputStatus,
              missingRequiredInputs: input.missingRequiredInputs,
              codebaseContext,
              functionScenario: input.functionScenario,
          });

    if (codebaseConclusion) {
        return normalizeTroubleshootingResult(codebaseConclusion.join('\n'));
    }

    if (!OPENAI_API_KEY || (input.matchedScenarios.length === 0 && !codebaseContext)) {
        return normalizeTroubleshootingResult(fallbackLines.join('\n'));
    }

    const { system, user } = buildGuangdadaSkillPrompt({
        rawText: input.report.rawText,
        issueDescription: input.report.issueDescription || '未提取到问题情况',
        platformHint: input.report.platformHint,
        functionScenario: input.functionScenario,
        issueCategory: input.issueCategory,
        requiredInputStatus: input.requiredInputStatus,
        missingRequiredInputs: input.missingRequiredInputs,
        knowledge,
        knowledgeTitle: input.matchedKnowledge?.title || '',
        knowledgeReason: input.matchedKnowledge?.reason || '',
        knowledgeSolution: input.matchedKnowledge?.solution || '',
        codebaseContext,
    });

    try {
        const response = await fetch(resolveChatCompletionsUrl(), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${OPENAI_API_KEY}`,
            },
            body: JSON.stringify({
                model: OPENAI_MODEL,
                messages: [
                    { role: 'system', content: system },
                    { role: 'user', content: user },
                ],
                max_tokens: 700,
                temperature: 0.2,
            }),
        });
        const data = (await response.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
            error?: { message?: string };
        };

        if (!response.ok || data.error) {
            return normalizeTroubleshootingResult(fallbackLines.join('\n'));
        }

        return normalizeTroubleshootingResult(
            data.choices?.[0]?.message?.content?.trim() || fallbackLines.join('\n'),
        );
    } catch {
        return normalizeTroubleshootingResult(fallbackLines.join('\n'));
    }
}

function normalizeTroubleshootingResult(text: string) {
    const redundantPrefixes = [
        '平台判断：',
        '功能场景：',
        '问题分类：',
        '必要输入检查：',
        '知识库支撑：',
        '已命中知识库：',
        '分析摘要：',
    ];

    const normalizedLines = text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .filter((line) => !redundantPrefixes.some((prefix) => line.startsWith(prefix)))
        .map((line) => line.replace(/^排查建议\/结果：\s*/, ''))
        .map((line) => line.replace(/^问题分析结果：\s*/, ''))
        .map((line) => line.replace(/^可直接参考的处理方式是[:：]\s*/, ''));

    return normalizedLines.join('\n').trim();
}

function buildMatchedTroubleshootingFallback(input: {
    report: GuangdadaReport;
    topMatch: GuangdadaMatch | null;
    requiredInputStatus: 'complete' | 'incomplete';
    missingRequiredInputs: string[];
    followUpChecklist: string[];
}) {
    const reason = input.topMatch ? resolveKnowledgeReason(input.topMatch) : '';
    const solution = input.topMatch ? resolveKnowledgeSolution(input.topMatch) : '';
    const followUpText = buildActionableChecklistText(input.followUpChecklist);

    return [
        solution
            ? `${solution}${solution.endsWith('。') ? '' : '。'}`
            : reason
              ? `当前更接近的原因是：${reason}${reason.endsWith('。') ? '' : '。'}`
              : '当前虽然命中了知识库，但这条知识没有沉淀出明确、可直接执行的处理方式。',
        input.requiredInputStatus === 'complete'
            ? followUpText
                ? `结合你这次的情况，建议先按上面的处理方式核对，并重点确认：${followUpText}。如果确认后仍未恢复，再补充具体操作时间、报错细节和截图继续判断。`
                : '结合你这次的情况，建议先按上面的处理方式核对；如果确认后仍未恢复，再补充具体操作时间、报错细节和截图继续判断。'
            : `不过当前信息还不完整，还缺少：${input.missingRequiredInputs.join('、')}。建议先补齐这些信息，再继续按知识库思路判断。`,
    ];
}

function buildUnmatchedTroubleshootingFallback(input: {
    report: GuangdadaReport;
    requiredInputStatus: 'complete' | 'incomplete';
    missingRequiredInputs: string[];
    codebaseContext: string;
    functionScenario: GuangdadaFunctionScenario;
}) {
    const symptom = input.report.issueDescription || '当前问题现象还没有被完整描述';
    const codebaseConclusion = buildCodebaseDrivenConclusion({
        report: input.report,
        functionScenario: input.functionScenario,
        codebaseContext: input.codebaseContext,
    });

    if (codebaseConclusion) {
        return codebaseConclusion;
    }

    return [
        `从当前描述看，问题现象是“${symptom}”。`,
        '我先对照了现有知识库，但暂时没有找到高置信度、可以直接套用的处理结论。',
        input.requiredInputStatus === 'complete'
            ? '目前必要信息基本齐全，但还需要结合更完整的现场上下文继续排查，所以暂时不建议直接下最终结论。'
            : `当前还缺少关键信息：${input.missingRequiredInputs.join('、')}，这会影响后续判断准确性。`,
        input.requiredInputStatus === 'complete'
            ? '建议下一步继续补充异常出现的具体时间点、操作路径和截图证据，再结合人工排查继续确认。'
            : '建议先补齐缺失信息后再继续分析；如果现场影响持续，建议升级人工进一步跟进。',
    ];
}

async function buildCodebaseContext(
    report: GuangdadaReport,
    functionScenario: GuangdadaFunctionScenario,
    issueCategory: GuangdadaIssueCategory,
) {
    try {
        await access(MUSTANG_VIEW_COMMON_PATH);
    } catch {
        return '';
    }

    const searchTerms = buildCodebaseSearchTerms(
        `${report.issueDescription}\n${report.rawText}`,
        functionScenario,
        issueCategory,
    );
    if (searchTerms.length === 0) {
        return '';
    }

    const snippets: Array<{ file: string; lines: string[] }> = [];
    const seenFiles = new Set<string>();

    for (const term of searchTerms) {
        try {
            const { stdout } = await execFileAsync(
                RG_BINARY_PATH,
                ['-n', '-i', '-m', '4', term, MUSTANG_VIEW_COMMON_PATH],
                {
                    maxBuffer: 512 * 1024,
                },
            );
            const lines = stdout
                .split('\n')
                .map((line) => line.trim())
                .filter(Boolean)
                .slice(0, 6);

            for (const line of lines) {
                const matched = line.match(/^(.+?):(\d+):(.*)$/);
                if (!matched) {
                    continue;
                }
                const file = matched[1];
                if (seenFiles.has(file)) {
                    const existing = snippets.find((item) => item.file === file);
                    if (existing && existing.lines.length < 3) {
                        existing.lines.push(`${matched[2]}: ${matched[3].trim()}`);
                    }
                    continue;
                }

                snippets.push({
                    file,
                    lines: [`${matched[2]}: ${matched[3].trim()}`],
                });
                seenFiles.add(file);

                if (snippets.length >= 4) {
                    break;
                }
            }

            if (snippets.length >= 4) {
                break;
            }
        } catch {
            continue;
        }
    }

    if (snippets.length === 0) {
        return '';
    }

    return snippets
        .map(
            (item, index) =>
                `【代码片段${index + 1}】${item.file.replace(`${MUSTANG_VIEW_COMMON_PATH}/`, '')}\n${item.lines.join('\n')}`,
        )
        .join('\n\n');
}

function resolveKnowledgeReason(match: GuangdadaMatch) {
    return firstUsefulKnowledgeText([
        match.failureReason,
        match.cause,
        extractSectionFromContent(match.sopContent, ['失败原因', '问题原因', '原因', '根本原因']),
        match.problemDescription,
        match.remark,
    ]);
}

function resolveKnowledgeSolution(match: GuangdadaMatch) {
    return firstUsefulKnowledgeText([
        match.solution,
        extractSectionFromContent(match.sopContent, ['解决方式', '解决方案', '处理方式', '处理建议', '排查建议']),
        inferActionFromKnowledge(match),
        buildInlineChecklist(match.sopContent),
        match.remark,
    ]);
}

function firstUsefulKnowledgeText(candidates: Array<string | null | undefined>) {
    for (const candidate of candidates) {
        const cleaned = sanitizeKnowledgeText(candidate ?? '');
        if (isUsefulKnowledgeText(cleaned)) {
            return cleaned;
        }
    }
    return '';
}

function extractSectionFromContent(content: string, headings: string[]) {
    const lines = content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

    for (const heading of headings) {
        const directLine = lines.find((line) => {
            const normalized = line.replace(/^[-*#\d.\s]+/, '');
            return normalized.startsWith(`${heading}：`) || normalized.startsWith(`${heading}:`);
        });
        if (directLine) {
            const cleaned = sanitizeKnowledgeText(
                directLine.replace(/^[-*#\d.\s]*/, '').replace(/^[^:：]+[:：]\s*/, '').trim(),
            );
            if (isUsefulKnowledgeText(cleaned)) {
                return cleaned;
            }
        }

        const headingIndex = lines.findIndex((line) => {
            const normalized = line.replace(/^#+\s*/, '').trim();
            return normalized === heading;
        });
        if (headingIndex >= 0) {
            const collected: string[] = [];
            for (let index = headingIndex + 1; index < lines.length; index += 1) {
                const nextLine = lines[index];
                if (/^#+\s*/.test(nextLine)) {
                    break;
                }
                if (headings.some((item) => nextLine.startsWith(`${item}：`) || nextLine.startsWith(`${item}:`))) {
                    break;
                }
                const cleaned = sanitizeKnowledgeText(nextLine.replace(/^[-*]\s*/, '').trim());
                if (!isUsefulKnowledgeText(cleaned)) {
                    continue;
                }
                collected.push(cleaned);
                if (collected.join('；').length > 120) {
                    break;
                }
            }
            if (collected.length > 0) {
                return collected.join('；');
            }
        }
    }

    return '';
}

function buildInlineChecklist(content: string) {
    const items = extractChecklist(content)
        .map((item) => sanitizeKnowledgeText(item))
        .filter((item) => isUsefulKnowledgeText(item) && looksActionable(item))
        .slice(0, 3);
    return items.length > 0 ? items.join('；') : '';
}

function inferActionFromKnowledge(match: GuangdadaMatch) {
    const combined = sanitizeKnowledgeText(
        [
            match.failureMessage,
            match.problemDescription,
            match.cause,
            match.failureReason,
            match.remark,
            match.sopContent,
        ].join('\n'),
    );
    const normalized = normalizeText(combined);

    if (
        normalized.includes(normalizeText('主图审核过了才会抓取新的')) ||
        normalized.includes(normalizeText('没审核过就是旧的')) ||
        normalized.includes(normalizeText('裂变商品会在真正发布的的时候取最新数据'))
    ) {
        return '先确认源商品最新主图是否已经审核通过；如果主图还在审核中，复制/上货时仍可能继续抓取旧图，建议等审核通过后再重新复制或重新上货';
    }

    if (
        normalized.includes(normalizeText('删除第一张主图')) ||
        normalized.includes(normalizeText('主图为空')) ||
        normalized.includes(normalizeText('pic不能为空')) ||
        normalized.includes(normalizeText('上传主图有缺失'))
    ) {
        return '先检查原商品主图是否完整，以及模板里是否勾选了删除第一张主图；如果主图不足，可以考虑改用详情图填充后再重试';
    }

    if (
        normalized.includes(normalizeText('app或者mobile开头')) ||
        normalized.includes(normalizeText('app，mobile的位置改成www'))
    ) {
        return '先把要复制的链接调整成 www 开头的标准链接，再重新复制';
    }

    if (normalized.includes(normalizeText('插件离线了'))) {
        return '先刷新页面并确认插件在线、登录状态正常，再到失败列表重试';
    }

    return '';
}

function sanitizeKnowledgeText(text: string) {
    return text
        .replace(/!\[[^\]]*]\([^)]*\)/g, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/^#+\s*/g, '')
        .replace(/\s*-\s*(失败原因[:：])/g, '\n$1')
        .replace(/\s*-\s*(解决方式[:：])/g, '\n$1')
        .replace(/\s*-\s*(处理方式[:：])/g, '\n$1')
        .replace(/\s*-\s*(这个情况是因为[:：])/g, '\n$1')
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{2,}/g, '\n')
        .trim();
}

function isUsefulKnowledgeText(text: string) {
    if (!text || text.length < 4) {
        return false;
    }
    if (looksLikeRuleMetadata(text)) {
        return false;
    }
    if (/^(工作表|平台|功能|失败报错|问题表现形式|被影响信息|问题贴图|知识点类型|备注|表格原始字段)\b/.test(text)) {
        return false;
    }
    return true;
}

function looksLikeRuleMetadata(text: string) {
    const normalized = text.replace(/\s+/g, '');
    const metadataHints = [
        '表格原始字段',
        '工作表：',
        '平台：',
        '功能：',
        '失败报错：',
        '问题表现形式：',
        '被影响信息：',
        '问题贴图：',
        '知识点类型：',
        '备注：',
    ];
    return metadataHints.some((item) => normalized.startsWith(item.replace(/\s+/g, '')));
}

function looksActionable(text: string) {
    return /(检查|确认|设置|点击|进入|同步|刷新|重试|重新|关闭|开启|授权|安装|上传|导入|修改|补充|核对|查看|排查|处理)/.test(
        text,
    );
}

function buildActionableChecklistText(items: string[]) {
    return items
        .map((item) => sanitizeKnowledgeText(item))
        .filter((item) => isUsefulKnowledgeText(item))
        .slice(0, 3)
        .join('；');
}

export function parseIssueReport(text = ''): GuangdadaReport {
    const lines = text
        .split(/\r?\n/)
        .map((item) => item.trim())
        .filter(Boolean);
    const report: GuangdadaReport = {
        rawText: text.trim(),
        platformHint: detectPlatformHint(text),
        sellerId: '',
        itemId: '',
        activityId: '',
        orderNo: '',
        businessIdBundle: '',
        issueDescription: '',
        screenshotRefs: [],
        summary: '',
        missingFields: [],
    };

    const freeTextLines: string[] = [];

    for (const line of lines) {
        const parsedField = parseFieldLine(line);
        if (!parsedField) {
            if (line.trim()) {
                freeTextLines.push(stripBotMention(line));
            }
            continue;
        }

        const { value, labels } = parsedField;

        if (labels.some((item) => isKnownField(item, FIELD_LABELS.sellerId))) {
            report.sellerId = value;
            continue;
        }

        if (
            labels.some(
                (item) =>
                    isKnownField(item, FIELD_LABELS.itemId) ||
                    isKnownField(item, FIELD_LABELS.activityId) ||
                    isKnownField(item, FIELD_LABELS.orderNo),
            )
        ) {
            fillBusinessIds(report, labels, value);
            continue;
        }

        if (labels.some((item) => isKnownField(item, FIELD_LABELS.issueDescription))) {
            report.issueDescription = value;
            continue;
        }

        if (labels.some((item) => isKnownField(item, FIELD_LABELS.screenshot))) {
            if (value) {
                report.screenshotRefs.push(value);
            }
        }
    }

    if (!report.issueDescription && freeTextLines.length > 0) {
        report.issueDescription = freeTextLines.join('\n').trim();
    }

    report.screenshotRefs = Array.from(new Set(report.screenshotRefs.filter(Boolean)));
    report.summary = buildSummary(report);
    report.missingFields = collectMissingFields(report);
    return report;
}

async function findMatchedScenarios(
    report: GuangdadaReport,
    context: {
        issueCategory: GuangdadaIssueCategory;
        functionScenario: GuangdadaFunctionScenario;
        platformHints: GuangdadaPlatform[];
    },
): Promise<GuangdadaMatch[]> {
    const rules = await prisma.rule.findMany({
        orderBy: { updatedAt: 'desc' },
    });

    const searchableText = buildSearchableText(report);
    const keywords = extractKeywords(report);
    const ruleMatches = rules.map((rule) => {
        const derivedFields = extractRuleTableFields({
            code: rule.code,
            title: rule.title,
            platform: rule.platform,
            ruleType: rule.ruleType,
            content: rule.content,
            scenarios: rule.scenarios ?? null,
        });

        return createMatch({
            id: rule.id,
            code: rule.code,
            title: rule.title,
            platform: rule.platform,
            module: rule.ruleType,
            issueDescription: report.issueDescription,
            functionName: rule.functionName || derivedFields.functionName,
            failureMessage: rule.failureMessage || derivedFields.failureMessage,
            problemDescription: rule.problemDescription || derivedFields.problemDescription,
            remark: rule.remark || derivedFields.remark,
            sopContent: rule.content,
            cause: rule.cause || derivedFields.cause,
            failureReason: rule.failureReason || derivedFields.failureReason,
            solution: rule.solution || derivedFields.solution,
            commands: null,
            links: rule.scenarios ?? null,
            sourceType: 'rule',
            sourceLabel: '知识库规则',
            searchableText,
            keywords,
            issueCategory: context.issueCategory,
            functionScenario: context.functionScenario,
            platformHints: context.platformHints,
        });
    });

    return ruleMatches
        .filter((item) => item.confidence >= MIN_KNOWLEDGE_CONFIDENCE)
        .sort((left, right) => {
            if (right.confidence !== left.confidence) {
                return right.confidence - left.confidence;
            }
            return matchPriority(right.sourceType) - matchPriority(left.sourceType);
        })
        .slice(0, 5);
}

function buildSummary(report: GuangdadaReport) {
    const issuePart = report.issueDescription || '未提取到问题情况';
    const sellerPart = report.sellerId ? `卖家 ${report.sellerId}` : '未知卖家';
    return `${sellerPart} - ${issuePart}`.slice(0, 100);
}

async function buildMerchantServiceScript(input: {
    report: GuangdadaReport;
    troubleshootingResult: string;
    matched: boolean;
    missingRequiredInputs: string[];
    followUpChecklist: string[];
}) {
    if (OPENAI_API_KEY) {
        const { system, user } = buildGuangdadaMerchantReplyPrompt({
            rawText: input.report.rawText,
            troubleshootingResult: input.troubleshootingResult,
            missingRequiredInputs: input.missingRequiredInputs,
        });

        try {
            const response = await fetch(resolveChatCompletionsUrl(), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${OPENAI_API_KEY}`,
                },
                body: JSON.stringify({
                    model: OPENAI_MODEL,
                    messages: [
                        { role: 'system', content: system },
                        { role: 'user', content: user },
                    ],
                    max_tokens: 500,
                    temperature: 0.3,
                }),
            });
            const data = (await response.json()) as {
                choices?: Array<{ message?: { content?: string } }>;
                error?: { message?: string };
            };
            const content = data.choices?.[0]?.message?.content?.trim();
            if (response.ok && !data.error && content) {
                return content;
            }
        } catch {
            // Fall back to template wording below.
        }
    }

    const lines: string[] = [];

    if (input.matched) {
        lines.push('这边先帮您初步核对了一下。');
        lines.push(input.troubleshootingResult);
        if (input.followUpChecklist.length > 0) {
            lines.push(`建议您优先确认：${input.followUpChecklist.slice(0, 2).join('；')}`);
        }
        lines.push('如果补充信息后仍未恢复，我们会继续协助跟进。');
    } else {
        lines.push('这边已先帮您记录并初步核查。');
        lines.push('目前暂未命中已有知识库答案，已转人工进一步排查。');
        if (input.missingRequiredInputs.length > 0) {
            lines.push(`辛苦补充一下 ${input.missingRequiredInputs.join('、')}，方便我们更快确认原因。`);
        }
    }

    return lines.join('\n');
}

function buildVerificationNote(input: {
    matched: boolean;
    needsHuman: boolean;
    missingRequiredInputs: string[];
    matchedScenarios: GuangdadaMatch[];
}) {
    return [
        '内部备注：',
        `- 是否需要人工复核：${input.needsHuman ? 'yes' : 'no'}`,
        `- 是否建议沉淀知识库：${input.matchedScenarios.length === 0 ? 'yes' : 'no'}`,
        `- 建议补充信息：${input.missingRequiredInputs.length > 0 ? input.missingRequiredInputs.join('、') : '无'}`,
    ].join('\n');
}

function buildKnowledgeDraft(input: {
    report: GuangdadaReport;
    matched: boolean;
    summary: string;
    answer: string;
    followUpChecklist: string[];
}) {
    const template = buildGuangdadaKnowledgeDraftTemplate({
        summary: input.matched ? input.summary : input.report.summary,
        issueDescription: input.report.issueDescription || '待补充',
        troubleshootingResult: input.answer,
        followUpChecklist: input.followUpChecklist,
        matched: input.matched,
    });

    return {
        code: `GD-${createCompactTimestamp()}`,
        title: template.title,
        platform: template.platform,
        ruleType: template.ruleType,
        scenarios: template.scenarios,
        content: template.content,
    };
}

function buildPingCodeDraft<T extends 'issue' | 'requirement'>(input: {
    report: GuangdadaReport;
    registerMode: T;
    summary: string;
    answer: string;
    followUpChecklist: string[];
}) {
    return buildGuangdadaPingCodeDraftTemplate({
        registerMode: input.registerMode,
        summary: input.report.summary,
        sellerId: input.report.sellerId || '未提供',
        itemId: input.report.itemId || '未提供',
        activityId: input.report.activityId || '未提供',
        orderNo: input.report.orderNo || '未提供',
        issueDescription: input.report.issueDescription || '未提供',
        troubleshootingResult: `${input.summary}\n${input.answer}`.trim(),
        followUpChecklist: input.followUpChecklist,
    }) as {
        mode: T;
        title: string;
        description: string;
        suggestedAction: string;
    };
}

function detectRegisterMode(text: string): 'none' | 'issue' | 'requirement' {
    const normalized = text.replace(/\s+/g, '');
    if (normalized.includes('转需求') || normalized.includes('转为需求')) {
        return 'requirement';
    }
    if (normalized.includes('登记问题') || normalized.includes('提问题')) {
        return 'issue';
    }
    return 'none';
}

function matchPriority(sourceType: GuangdadaMatch['sourceType']) {
    return sourceType === 'rule' ? 2 : 1;
}

function createCompactTimestamp() {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const hh = String(now.getHours()).padStart(2, '0');
    const mi = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    return `${yyyy}${mm}${dd}${hh}${mi}${ss}`;
}

function collectMissingFields(report: GuangdadaReport) {
    const missingFields: string[] = [];
    if (!report.sellerId) {
        missingFields.push('卖家ID');
    }
    if (!report.issueDescription) {
        missingFields.push('问题情况');
    }
    if (!report.orderNo && !report.itemId && !report.activityId) {
        missingFields.push('宝贝ID/活动ID/订单号');
    }
    if (report.screenshotRefs.length === 0) {
        missingFields.push('问题截图');
    }
    return missingFields;
}

function parseFieldLine(line: string) {
    const bracketMatch = line.match(/^\s*\*?\s*((?:【[^】]+】)+)[:：]?\s*(.*)\s*$/);
    if (bracketMatch) {
        const rawLabel = bracketMatch[1].trim();
        return {
            value: bracketMatch[2].trim(),
            labels: collectBracketLabels(rawLabel),
        };
    }

    const plainMatch = line.match(/^\s*\*?\s*([^:：]+?)\s*[:：]\s*(.*)\s*$/);
    if (!plainMatch) {
        return null;
    }

    const labels = plainMatch[1]
        .split(/[、/,，]/)
        .map((item) => item.trim())
        .filter(Boolean);

    return {
        value: plainMatch[2].trim(),
        labels: labels.length > 0 ? labels : [plainMatch[1].trim()],
    };
}

function fillBusinessIds(report: GuangdadaReport, labels: string[], rawValue: string) {
    report.businessIdBundle = rawValue;
    const values = rawValue
        .split(/[，,|/]/)
        .map((item) => item.trim())
        .filter(Boolean);

    let valueIndex = 0;
    for (const label of labels) {
        const nextValue = values[valueIndex] ?? rawValue;
        if (isKnownField(label, FIELD_LABELS.itemId) && !report.itemId) {
            report.itemId = values.length >= labels.length ? nextValue : rawValue;
            if (values.length >= labels.length) {
                valueIndex += 1;
            }
            continue;
        }
        if (isKnownField(label, FIELD_LABELS.activityId) && !report.activityId) {
            report.activityId = values.length >= labels.length ? nextValue : '';
            if (values.length >= labels.length) {
                valueIndex += 1;
            }
            continue;
        }
        if (isKnownField(label, FIELD_LABELS.orderNo) && !report.orderNo) {
            report.orderNo = values.length >= labels.length ? nextValue : inferLongId(rawValue);
            if (values.length >= labels.length) {
                valueIndex += 1;
            }
        }
    }
}

function inferLongId(rawValue: string) {
    const matched = rawValue.match(/\d{8,}/);
    return matched?.[0] ?? '';
}

function stripBotMention(line: string) {
    return line.replace(/@\S+/g, '').trim();
}

function isKnownField(label: string, aliases: string[]) {
    const normalizedLabel = normalizeText(label);
    return aliases.some((alias) => normalizeText(alias) === normalizedLabel);
}

function extractKeywords(report: GuangdadaReport) {
    const raw = report.issueDescription || report.summary;

    const phrases = [
        ...extractChinesePhrases(raw),
        ...raw
            .split(/[^a-zA-Z0-9\u4e00-\u9fa5]+/)
            .map((item) => item.trim().toLowerCase())
            .filter((item) => item.length >= 2),
    ];

    return Array.from(new Set(phrases)).slice(0, 16);
}

function extractChecklist(sopContent: string) {
    const lines = sopContent
        .split(/\r?\n/)
        .map((item) => item.replace(/^[-*]\s*/, '').trim())
        .filter(Boolean);
    return lines.slice(0, 4);
}

function createMatch(input: {
    id: string;
    code: string;
    title: string;
    platform: string;
    module: string;
    issueDescription: string;
    functionName: string;
    failureMessage: string;
    problemDescription: string;
    remark: string;
    sopContent: string;
    cause: string;
    failureReason: string;
    solution: string;
    commands: string | null;
    links: string | null;
    sourceType: 'problem_scenario' | 'rule';
    sourceLabel: string;
    searchableText: string;
    keywords: string[];
    issueCategory: GuangdadaIssueCategory;
    functionScenario: GuangdadaFunctionScenario;
    platformHints: string[];
}): GuangdadaMatch {
    const titleText = normalizeText(input.title);
    const primaryCandidateText = normalizeText(`${input.failureMessage}\n${input.problemDescription}`);
    const supportText = normalizeText(
        `${input.platform}\n${input.module}\n${input.functionName}\n${input.remark}\n${input.sopContent}\n${input.cause}\n${input.failureReason}\n${input.solution}\n${input.commands ?? ''}\n${input.links ?? ''}`,
    );
    const categoryText = normalizeText(`${input.platform}\n${input.module}\n${input.title}`);

    let score = 0;
    let maxScore = 0;

    for (const keyword of input.keywords) {
        if (!keyword) {
            continue;
        }

        maxScore += 5;

        if (primaryCandidateText.includes(keyword)) {
            score += 5;
            continue;
        }

        if (titleText.includes(keyword)) {
            score += 2;
            continue;
        }

        if (supportText.includes(keyword)) {
            score += 1;
        }
    }

    const baseConfidence = maxScore > 0 ? score / maxScore : 0;
    const categoryBonus = matchCategoryBonus(input.issueCategory, categoryText);
    const functionBonus = matchFunctionScenarioBonus(
        input.functionScenario,
        `${titleText}${primaryCandidateText}${supportText}`,
    );
    const platformMatched = hasPlatformMatch(
        input.platformHints,
        `${normalizeText(input.platform)}${titleText}${primaryCandidateText}${supportText}`,
    );
    const platformBonus = platformMatched ? 0.08 : 0;
    const exactPhraseBonus = buildExactPhraseBonus(
        input.searchableText,
        `${primaryCandidateText}${titleText}${supportText}`,
    );
    const failureMessageBonus = matchFailureMessageBonus(
        input.issueDescription,
        input.failureMessage,
        input.problemDescription,
        input.functionName,
    );
    const strongIssueMatch =
        failureMessageBonus >= 0.4 ||
        (failureMessageBonus >= 0.28 && baseConfidence >= 0.5) ||
        (baseConfidence >= 0.72 && exactPhraseBonus >= 0.12);

    let confidence = Number(
        Math.min(
            0.99,
            baseConfidence + categoryBonus + functionBonus + platformBonus + exactPhraseBonus + failureMessageBonus,
        ).toFixed(2),
    );

    if (!platformMatched && strongIssueMatch) {
        confidence = Math.max(confidence, MIN_KNOWLEDGE_CONFIDENCE);
    }

    return {
        id: input.id,
        code: input.code,
        title: input.title,
        platform: input.platform,
        module: input.module,
        functionName: input.functionName,
        failureMessage: input.failureMessage,
        problemDescription: input.problemDescription,
        remark: input.remark,
        sopContent: input.sopContent,
        cause: input.cause,
        failureReason: input.failureReason,
        solution: input.solution,
        commands: input.commands,
        links: input.links,
        confidence,
        platformMatched,
        strongIssueMatch,
        sourceType: input.sourceType,
        sourceLabel: input.sourceLabel,
    };
}

function normalizeText(text: string) {
    return text.replace(/\s+/g, '').toLowerCase();
}

function buildSearchableText(report: GuangdadaReport) {
    return normalizeText(report.issueDescription || report.summary);
}

function extractChinesePhrases(text: string) {
    const matched = text.match(/[\u4e00-\u9fa5]{2,12}/g) ?? [];
    return matched.map((item) => item.trim()).filter(Boolean);
}

function buildCodebaseSearchTerms(
    issueDescription: string,
    functionScenario: GuangdadaFunctionScenario,
    issueCategory: GuangdadaIssueCategory,
) {
    const raw = issueDescription || '';
    const normalized = normalizeText(raw);
    const terms = new Set<string>();

    if (functionScenario === '复制商品') {
        terms.add('类目映射配置');
        terms.add('categoryMap');
        terms.add('fetchMoveCategoryConfig');
        terms.add('syncCategoryConfig2List');
        terms.add('getConfigCategoryByItem');
        terms.add('platformCategoryId');
        terms.add('自动填写');
        terms.add('授权复制商品');
        terms.add('搬家');
    }

    if (functionScenario === '克隆商品') {
        terms.add('类目映射配置');
        terms.add('categoryMap');
        terms.add('fetchMoveCategoryConfig');
        terms.add('syncCategoryConfig2List');
        terms.add('getConfigCategoryByItem');
        terms.add('platformCategoryId');
        terms.add('裂变商品');
    }

    if (issueCategory === '链接、插件、登录、授权问题') {
        terms.add('授权');
        terms.add('token');
    }

    if (normalized.includes('1688')) {
        terms.add('1688');
    }
    if (normalized.includes('refreshtoken')) {
        terms.add('refreshToken');
    }
    if (normalized.includes('invalidrequest')) {
        terms.add('invalid_request');
    }
    if (normalized.includes(normalizeText('爬取失败'))) {
        terms.add('爬取失败');
    }
    if (normalized.includes(normalizeText('抓取商品信息失败'))) {
        terms.add('抓取商品信息失败');
    }
    if (normalized.includes(normalizeText('类目'))) {
        terms.add('类目');
        terms.add('category');
        terms.add('类目映射配置');
    }
    if (normalized.includes(normalizeText('女装'))) {
        terms.add('女装');
    }
    if (normalized.includes(normalizeText('男装'))) {
        terms.add('男装');
    }
    if (normalized.includes(normalizeText('审核失败'))) {
        terms.add('审核失败');
    }
    if (
        normalized.includes(normalizeText('女装复制成男装')) ||
        (normalized.includes(normalizeText('女装')) && normalized.includes(normalizeText('男装')))
    ) {
        terms.add('categoryMap');
        terms.add('类目映射配置');
        terms.add('platformCategoryId');
        terms.add('getConfigCategoryByItem');
        terms.add('fetchMoveCategoryConfig');
        terms.add('syncCategoryConfig2List');
    }

    extractChinesePhrases(raw)
        .filter((item) => item.length >= 3)
        .slice(0, 4)
        .forEach((item) => terms.add(item));

    const englishTerms = raw.match(/[A-Za-z][A-Za-z0-9_-]{3,}/g) ?? [];
    englishTerms.slice(0, 4).forEach((item) => terms.add(item));

    return Array.from(terms).slice(0, 12);
}

function buildCodebaseDrivenConclusion(input: {
    report: GuangdadaReport;
    functionScenario: GuangdadaFunctionScenario;
    codebaseContext: string;
}) {
    if (!input.codebaseContext) {
        return null;
    }

    const normalizedIssue = normalizeText(`${input.report.issueDescription}\n${input.report.rawText}`);
    const normalizedContext = normalizeText(input.codebaseContext);
    const hasCategoryMappingSignal =
        normalizedContext.includes('categorymap') ||
        normalizedContext.includes(normalizeText('类目映射配置')) ||
        normalizedContext.includes('fetchmovecategoryconfig') ||
        normalizedContext.includes('synccategoryconfig2list') ||
        normalizedContext.includes('getconfigcategorybyitem');
    const hasGenderCategorySignal =
        normalizedIssue.includes(normalizeText('女装')) &&
        normalizedIssue.includes(normalizeText('男装'));
    const hasCategoryAuditSignal =
        normalizedIssue.includes(normalizeText('类目')) ||
        normalizedIssue.includes(normalizeText('审核失败')) ||
        normalizedIssue.includes(normalizeText('审核'));

    if (
        (input.functionScenario === '复制商品' || input.functionScenario === '克隆商品') &&
        hasCategoryMappingSignal &&
        (hasGenderCategorySignal || hasCategoryAuditSignal)
    ) {
        return [
            '从现有代码分析，问题更像是这次任务命中了错误的类目映射配置，或者自动类目配置把目标类目带偏了，而不是源商品现场被识别成了男装。',
            '建议先检查类目映射配置 / 自动填写类目配置是否把女装带成男装，再重点核对这条任务对应的来源类目是否被映射到了男装目标类目；如果这两处都正常，再继续回看这次任务保存时的目标类目配置。',
        ];
    }

    return null;
}

function matchCategoryBonus(issueCategory: string, categoryText: string) {
    const mapping: Record<string, string[]> = {
        失败报错类: ['失败报错', '报错', '错误', '异常'],
        操作后效果不对: ['问题表现形式', '效果不对', '不一致', '显示异常'],
        平台规则或业务规则限制: ['规则', '平台', '限制', '不支持', '订购规则'],
        '图片、主图、海报、SKU 结构问题': ['图片', '主图', '海报', 'sku', '规格', '尺码表', '旧图', '新图', '审核'],
        '链接、插件、登录、授权问题': ['链接', '插件', '登录', '授权', 'token'],
        '价格、库存、活动与投放类': ['价格', '库存', '活动', '图标', '海报', '投放'],
        '订购、权益、点数与版本规则': ['订购', '权益', '点数', '版本', '扣费'],
        '功能差异与数量限制': ['功能差异', '数量相关限制', '限制', '支持哪些'],
        快捷答复或路径说明: ['快捷', '路径', '查看', '回收站', '审核记录'],
    };

    const aliases = mapping[issueCategory] ?? [];
    return aliases.some((item) => categoryText.includes(normalizeText(item))) ? 0.12 : 0;
}

function matchFunctionScenarioBonus(
    functionScenario: GuangdadaFunctionScenario,
    candidateText: string,
) {
    const mapping: Record<GuangdadaFunctionScenario, string[]> = {
        复制商品: ['复制商品', '一键上货', '搬家', '复制宝贝', '授权复制'],
        克隆商品: ['克隆商品', '商品克隆', '克隆', '裂变', '裂变商品'],
        批量修改: ['批量修改', 'excel导入', '表格导入', '改价格', '改库存', '改阶梯库存'],
        '主图图标/主图打标': ['主图图标', '主图打标', '图标', '打标', '价签', '水印'],
        商品管理: ['商品管理', '同步商品', '审核记录', '回收站', '商品编辑'],
        海报投放: ['海报投放', '海报', '素材投放'],
        未识别功能场景: [],
    };

    return mapping[functionScenario].some((item) => candidateText.includes(normalizeText(item)))
        ? 0.14
        : 0;
}

function hasPlatformMatch(platformHints: string[], candidateText: string) {
    const normalizedHints = platformHints
        .map((item) => normalizeText(item))
        .filter((item) => item && item !== normalizeText('未明确平台'));
    return normalizedHints.some((item) => candidateText.includes(item));
}

function buildExactPhraseBonus(searchableText: string, candidateText: string) {
    const strongPhrases = [
        '图标价',
        '活动价',
        '展示价',
        'sku区间价',
        '修改价格',
        '修改库存',
        '导入失败',
        '远程服务调用超时',
        '无权限',
        '权益',
        '链接不合法',
        '插件',
        '授权',
        '品牌',
        '类目',
        '资质',
        '主图',
        '主图不对',
        '获取的主图不对',
        '旧图',
        '旧的',
        '新图',
        '新的',
        '主图审核',
        '抓取新的',
        '抓取旧的',
        '裂变商品',
        '授权复制',
        '裂变',
        '克隆失败提示',
        '裂变失败提示',
        '商品类目不符合平台规则',
        '类目不符合平台规则',
        '重新选择商品类目',
        '110210112',
        'isp.unknown-error',
        '详情图',
        'sku',
    ];

    const hitCount = strongPhrases.filter((item) => {
        const normalized = normalizeText(item);
        return searchableText.includes(normalized) && candidateText.includes(normalized);
    }).length;

    return Math.min(0.18, hitCount * 0.06);
}

function matchFailureMessageBonus(
    issueDescription: string,
    failureMessage: string,
    problemDescription: string,
    functionName: string,
) {
    const normalizedIssue = normalizeText(issueDescription);
    const normalizedFailure = normalizeText(failureMessage);
    const normalizedProblemDescription = normalizeText(problemDescription);
    const normalizedCandidate = `${normalizedFailure}${normalizedProblemDescription}`;
    const normalizedFunction = normalizeText(functionName);

    if (!normalizedIssue || !normalizedCandidate) {
        return 0;
    }

    if (
        normalizedIssue.includes(normalizedCandidate) ||
        normalizedCandidate.includes(normalizedIssue) ||
        (normalizedFailure &&
            (normalizedIssue.includes(normalizedFailure) || normalizedFailure.includes(normalizedIssue))) ||
        (normalizedProblemDescription &&
            (normalizedIssue.includes(normalizedProblemDescription) ||
                normalizedProblemDescription.includes(normalizedIssue)))
    ) {
        return 0.55;
    }

    const strongErrorTokens = [
        'invalidrequest',
        'wrongrefreshtoken',
        'refreshtoken',
        '抓取商品信息失败',
        '爬取失败',
        '复制1688失败',
        '1688',
        '商品类目不符合平台规则',
        '类目不符合平台规则',
        '重新选择商品类目',
        '110210112',
        'ispunknownerror',
    ];

    const hitCount = strongErrorTokens.filter((token) => {
        const normalizedToken = normalizeText(token);
        return normalizedIssue.includes(normalizedToken) && normalizedCandidate.includes(normalizedToken);
    }).length;

    if (hitCount >= 3) {
        return 0.4;
    }
    if (hitCount >= 2) {
        return 0.28;
    }
    if (hitCount >= 1) {
        return 0.16;
    }

    if (normalizedFunction && normalizedIssue.includes('复制') && normalizedFunction.includes('复制商品')) {
        return 0.08;
    }

    const sharedSignals = [
        '商品类目不符合平台规则',
        '类目不符合平台规则',
        '重新选择商品类目',
        '裂变失败提示',
        '克隆失败提示',
        '未知错误',
    ].filter((item) => {
        const normalizedItem = normalizeText(item);
        return normalizedIssue.includes(normalizedItem) && normalizedCandidate.includes(normalizedItem);
    }).length;

    if (sharedSignals >= 2) {
        return 0.3;
    }
    if (sharedSignals >= 1) {
        return 0.16;
    }

    const phraseHits = extractChinesePhrases(issueDescription)
        .map((item) => normalizeText(item))
        .filter((item) => item.length >= 4 && normalizedCandidate.includes(item)).length;

    if (phraseHits >= 2) {
        return 0.18;
    }
    if (phraseHits >= 1) {
        return 0.1;
    }

    return 0;
}

function classifyProblem(
    report: GuangdadaReport,
    functionScenario: GuangdadaFunctionScenario,
): GuangdadaIssueCategory {
    const text = normalizeText(
        [report.rawText, report.issueDescription, report.summary, report.businessIdBundle].join('\n'),
    );
    const hasAny = (phrases: string[]) =>
        phrases.some((item) => text.includes(normalizeText(item)));

    const hasSubscription = hasAny([
        '订购',
        '体验版',
        '版本',
        '补差价',
        '升级',
        '降级',
        '退款',
        '点数',
        '次数',
        '扣费',
        '订购记录',
    ]);
    const hasDiffOrLimit = hasAny([
        '功能差异',
        '支持哪些',
        '支不支持',
        '最多',
        '上限',
        '数量限制',
        '同步10000',
        '精准搜索',
        '支持导出',
        '导出哪些',
    ]);
    const hasPathVerb = hasAny(['在哪里', '在哪看', '怎么恢复', '怎么查看', '去哪里', '如何恢复', '如何查看']);
    const hasPathObject = hasAny(['审核记录', '回收站', '重新选择品牌', '补类目', '补资质', '恢复商品']);
    const hasLinkOrAuth = hasAny([
        '链接',
        'url',
        '口令',
        '插件',
        '登录',
        'token',
        '授权',
        '官方账号绑定',
        '绑定',
        '访问频繁',
        '爬取失败',
        '解析失败',
        '加速通道',
    ]);
    const hasPriceInventory = hasAny([
        '图标价',
        '活动价',
        '展示价',
        '价格',
        '库存',
        '阶梯库存',
        '现货库存',
        '定时计划',
        '改价格',
        '改库存',
        '投放图标',
        '价签',
    ]);
    const hasMediaOrSku = hasAny([
        '主图',
        '详情图',
        'sku图',
        '图片',
        '尺码表',
        '尺码',
        '规格',
        '净含量',
        '单位',
        'sku',
        '属性值',
        '特殊字符',
        '空格',
        '重名',
        '海报',
        '水印',
    ]);
    const hasRuleLimit = hasAny([
        '不支持',
        '限制',
        '规则',
        '类目',
        '品牌',
        '资质',
        '认证',
        '预售',
        '阶梯发货',
        '限购',
        '主营类目',
        '店铺类型',
        '跨境',
        '拼购',
        '审核状态',
        '官方要求',
        '仅支持',
        '体验分',
    ]);
    const hasFailure = hasAny([
        '失败',
        '报错',
        '错误',
        '异常',
        '超时',
        '资源不存在',
        '格式错误',
        '不能为空',
        '不合法',
        '驳回',
        'rid',
        '校验',
    ]);
    const hasEffectWrong = hasAny([
        '不一致',
        '没显示',
        '未显示',
        '没有展示',
        '找不到',
        '不对',
        '不生效',
        '没生效',
        '自动上架',
        '状态变化',
        '效果不对',
        '排序相反',
        '数量不对',
        '卡住',
        '显示异常',
    ]);
    const hasMediaEffectIssue =
        hasMediaOrSku &&
        (hasEffectWrong ||
            hasAny([
                '旧图',
                '旧的',
                '新图',
                '新的',
                '主图不对',
                '获取的主图不对',
                '主图审核',
                '抓取新的',
                '抓取旧的',
            ]));

    if (hasSubscription) {
        return '订购、权益、点数与版本规则';
    }
    if (hasDiffOrLimit) {
        return '功能差异与数量限制';
    }
    if (hasPathVerb || (hasPathObject && !hasFailure && !hasEffectWrong)) {
        return '快捷答复或路径说明';
    }
    if (hasMediaEffectIssue) {
        return '图片、主图、海报、SKU 结构问题';
    }
    if (hasLinkOrAuth) {
        return '链接、插件、登录、授权问题';
    }
    if (hasPriceInventory) {
        return '价格、库存、活动与投放类';
    }
    if (
        hasMediaOrSku ||
        (functionScenario === '主图图标/主图打标' && hasAny(['图标', '水印', '打标'])) ||
        (functionScenario === '海报投放' && hasAny(['海报', '素材投放']))
    ) {
        return '图片、主图、海报、SKU 结构问题';
    }
    if (hasRuleLimit) {
        return '平台规则或业务规则限制';
    }
    if (hasFailure) {
        return '失败报错类';
    }
    if (hasEffectWrong) {
        return '操作后效果不对';
    }
    return '未知或混合问题';
}

function getRequiredInputs(
    issueCategory: GuangdadaIssueCategory,
    functionScenario: GuangdadaFunctionScenario,
) {
    if (issueCategory === '订购、权益、点数与版本规则') {
        return ['卖家ID', '平台', '问题情况'];
    }
    if (issueCategory === '功能差异与数量限制' || issueCategory === '快捷答复或路径说明') {
        return ['平台', '功能场景', '问题情况'];
    }
    if (issueCategory === '平台规则或业务规则限制') {
        return ['卖家ID', '平台', '功能场景', '问题情况', '问题截图'];
    }
    if (
        issueCategory === '链接、插件、登录、授权问题' ||
        issueCategory === '失败报错类'
    ) {
        return ['卖家ID', '平台', '功能场景', '问题情况'];
    }
    if (
        issueCategory === '图片、主图、海报、SKU 结构问题' ||
        issueCategory === '价格、库存、活动与投放类' ||
        issueCategory === '操作后效果不对'
    ) {
        return [
            '卖家ID',
            '平台',
            '功能场景',
            '宝贝ID/活动ID/订单号',
            '问题情况',
            '问题截图',
        ];
    }
    return ['卖家ID', '平台', '功能场景', '宝贝ID/活动ID/订单号', '问题情况', '问题截图'];
}

function buildKnowledgeSupport(matches: GuangdadaMatch[]) {
    if (matches.length === 0) {
        return ['无匹配知识'];
    }
    return matches.slice(0, 3).map((item) => `${item.title}（${item.sourceLabel}）`);
}

function collectRequiredInputGaps(input: {
    report: GuangdadaReport;
    functionScenario: GuangdadaFunctionScenario;
    requiredInputs: string[];
}) {
    return input.requiredInputs.filter((field) => {
        if (field === '卖家ID') {
            return !input.report.sellerId;
        }
        if (field === '平台') {
            return input.report.platformHint === '未明确平台';
        }
        if (field === '功能场景') {
            return input.functionScenario === '未识别功能场景';
        }
        if (field === '宝贝ID/活动ID/订单号') {
            return !input.report.orderNo && !input.report.itemId && !input.report.activityId;
        }
        if (field === '问题情况') {
            return !input.report.issueDescription;
        }
        if (field === '问题截图') {
            return input.report.screenshotRefs.length === 0;
        }
        return false;
    });
}

function detectPlatforms(text: string): GuangdadaPlatform[] {
    const normalized = normalizeText(text);
    const mapping = [
        { platform: '淘宝', aliases: ['淘宝', 'taobao', 'tb'] },
        { platform: '天猫', aliases: ['天猫', 'tmall'] },
        { platform: '抖音', aliases: ['抖音', '抖店', 'douyin', 'jinritemai', 'haohuo.jinritemai.com'] },
        { platform: '京东', aliases: ['京东', 'jd'] },
        { platform: '小红书', aliases: ['小红书', 'xhs', 'xiaohongshu'] },
        { platform: '京东微应用', aliases: ['京东微应用', '京东 微应用', 'jd微应用'] },
        { platform: '微信小店', aliases: ['微信小店', '微信小商店', '视频号', '微信视频号'] },
        { platform: '拼多多', aliases: ['拼多多', 'pdd'] },
        { platform: '快手', aliases: ['快手', 'kuaishou'] },
        { platform: '多店铺', aliases: ['多店铺'] },
        { platform: '有赞', aliases: ['有赞'] },
        { platform: '多平台', aliases: ['多平台'] },
    ] as const;

    const matched = mapping
        .filter((item) => item.aliases.some((alias) => normalized.includes(normalizeText(alias))))
        .map((item) => item.platform);

    return Array.from(new Set(matched));
}

function detectPlatformHint(text: string): GuangdadaResolvedPlatform {
    const matched = detectPlatforms(text);

    if (matched.includes('多店铺')) {
        return '多店铺';
    }

    if (matched.includes('多平台') || matched.length > 1) {
        return '多平台';
    }

    return matched[0] ?? '未明确平台';
}

function detectFunctionScenario(report: GuangdadaReport): GuangdadaFunctionScenario {
    const text = normalizeText([report.rawText, report.issueDescription, report.summary].join('\n'));
    const scenarios: Array<{
        name: GuangdadaFunctionScenario;
        aliases: string[];
    }> = [
        {
            name: '主图图标/主图打标',
            aliases: ['主图图标', '主图打标', '图标', '打标', '价签', '水印'],
        },
        {
            name: '海报投放',
            aliases: ['海报投放', '海报', '素材投放'],
        },
        {
            name: '批量修改',
            aliases: ['批量修改', 'excel导入', '表格导入', '导入', '改价格', '改库存', '改阶梯库存'],
        },
        {
            name: '商品管理',
            aliases: ['商品管理', '同步商品', '审核记录', '回收站', '批量删除商品', '恢复商品'],
        },
        {
            name: '克隆商品',
            aliases: ['克隆商品', '商品克隆', '克隆', '裂变', '裂变商品'],
        },
        {
            name: '复制商品',
            aliases: ['复制商品', '一键上货', '搬家', '复制宝贝', '上货', '授权复制', '复制1688', '1688复制'],
        },
    ];

    const matched = scenarios.find((item) =>
        item.aliases.some((alias) => text.includes(normalizeText(alias))),
    );
    return matched?.name ?? '未识别功能场景';
}

function resolveChatCompletionsUrl() {
    const base = OPENAI_API_BASE.replace(/\/$/, '');
    if (base.endsWith('/chat/completions')) {
        return base;
    }
    if (base.includes('/v1')) {
        return `${base}/chat/completions`;
    }
    return `${base}/v1/chat/completions`;
}

function collectBracketLabels(rawLabel: string) {
    const labels: string[] = [];
    const pattern = /【([^】]+)】/g;
    let match: RegExpExecArray | null = pattern.exec(rawLabel);

    while (match) {
        labels.push(match[1].trim());
        match = pattern.exec(rawLabel);
    }

    return labels;
}
