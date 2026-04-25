import { existsSync, readFileSync } from 'node:fs';
import { access, readdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { prisma } from '@/lib/db';
import {
    buildGuangdadaKnowledgeDraftTemplate,
    buildGuangdadaMerchantReplyPrompt,
    buildGuangdadaPingCodeDraftTemplate,
    buildGuangdadaSkillPrompt,
} from '@/lib/guangdada-skill-prompt';
import { invokeOpenClawAgent } from '@/lib/openclaw-agent';
import { extractRuleTableFields } from '@/lib/rule-table-fields';
import { getRuleTypeTabAliases, normalizeRuleTypeTab } from '@/lib/rule-type-tabs';

const PROJECT_ENV_OVERRIDES = loadProjectEnvOverrides();
const OPENAI_API_KEY = resolveProjectEnvValue('OPENAI_API_KEY');
const OPENAI_API_BASE =
    resolveProjectEnvValue('OPENAI_API_BASE') || 'https://dashscope.aliyuncs.com/compatible-mode/v1';
const OPENAI_MODEL = resolveProjectEnvValue('OPENAI_MODEL') || 'qwen-turbo';
const MIN_KNOWLEDGE_CONFIDENCE = 0.72;
const DEFAULT_GUANGDADA_CODEBASE_ROOTS = [
    path.join(os.homedir(), 'mustang_view'),
    path.join(os.homedir(), 'mustang_view', 'common'),
];
const DEFAULT_GUANGDADA_CODEBASE_REPO_URLS = [
    'git@git.intra.gaoding.com:hlg/mustang_view.git',
    'https://git.intra.gaoding.com/hlg/mustang_view.git',
];
const DEFAULT_GUANGDADA_CODEBASE_DISCOVERY_PARENTS = [
    os.homedir(),
    path.join(os.homedir(), '.openclaw', 'workspace'),
    '/srv',
    '/opt',
    '/data',
    '/workspace',
];
const RG_BINARY_PATH = process.env.RG_BINARY_PATH || '/Applications/Codex.app/Contents/Resources/rg';
const execFileAsync = promisify(execFile);

function resolveProjectEnvValue(key: string) {
    return process.env[key]?.trim() || PROJECT_ENV_OVERRIDES[key] || '';
}

function loadProjectEnvOverrides() {
    const merged: Record<string, string> = {};
    const candidatePaths = [
        path.resolve(process.cwd(), '.env'),
        path.resolve(process.cwd(), '.env.local'),
        path.resolve(__dirname, '..', '.env'),
        path.resolve(__dirname, '..', '.env.local'),
    ];

    for (const envPath of candidatePaths) {
        if (!existsSync(envPath)) {
            continue;
        }

        const content = readFileSync(envPath, 'utf8');
        content.split(/\r?\n/).forEach((line) => {
            const matched = line.match(/^([^#=\s]+)\s*=\s*(.*)$/);
            if (!matched) {
                return;
            }

            const key = matched[1].trim();
            const value = stripEnvWrappingQuotes(matched[2].trim());
            if (!key || !value || process.env[key]) {
                return;
            }
            merged[key] = value;
        });
    }

    return merged;
}

function stripEnvWrappingQuotes(value: string) {
    if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
    ) {
        return value.slice(1, -1);
    }
    return value;
}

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
    | 'tbgr'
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
export type GuangdadaExecutionMode = 'knowledge' | 'openclaw';

export type GuangdadaReport = {
    rawText: string;
    platformHint: GuangdadaResolvedPlatform;
    sellerId: string;
    itemId: string;
    activityId: string;
    orderNo: string;
    businessIdBundle: string;
    issueDescription: string;
    /** 转需求类模板中的「需求详情」正文（与问题描述字段区分） */
    requirementDetail: string;
    /** *平台/应用：xxx（用于 Ship 欢乐逛产品模块选项映射） */
    platformApplication: string;
    screenshotRefs: string[];
    summary: string;
    missingFields: string[];
};

export type GuangdadaMatch = {
    id: string;
    code: string;
    title: string;
    platform: string;
    tabType: string;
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
    executionMode: GuangdadaExecutionMode;
    executionLabel: string;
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
        tabType: string;
        module: string;
        functionName: string;
        failureMessage: string;
        reason: string;
        solution: string;
    } | null;
    structuredReply: {
        text: string;
        sections: Array<{
            key: 'summary' | 'reason' | 'solution' | 'actions' | 'missing' | 'human';
            title: string;
            items: string[];
        }>;
    };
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
    analysisTrace: {
        knowledge: {
            matched: boolean;
            support: string[];
            topMatchTitle: string;
        };
        codebase: {
            attempted: boolean;
            roots: string[];
            hit: boolean;
            snippetCount: number;
            summary: string;
        };
        llm: {
            attempted: boolean;
            used: boolean;
            model: string;
            reason: string;
        };
    };
    openclaw: {
        requested: boolean;
        status: 'skipped' | 'success' | 'failed';
        agentId: string;
        commandPreview: string;
        durationMs: number;
        error: string | null;
    };
};

type GuangdadaKnowledgeAnalysisResult = Omit<
    GuangdadaAnalysisResult,
    'executionMode' | 'executionLabel' | 'openclaw'
>;

type GuangdadaCodebaseSnippet = {
    root: string;
    file: string;
    lines: string[];
};

type GuangdadaCodebaseContextResult = {
    text: string;
    roots: string[];
    snippets: GuangdadaCodebaseSnippet[];
};

type GuangdadaTroubleshootingBuildResult = {
    text: string;
    codebase: GuangdadaAnalysisResult['analysisTrace']['codebase'];
    llm: GuangdadaAnalysisResult['analysisTrace']['llm'];
};

const FIELD_LABELS = {
    sellerId: ['卖家ID', '商家ID', '店铺', '店铺ID', '店铺信息', 'ID'],
    itemId: ['宝贝ID', '商品ID', '宝贝id', '商品id'],
    activityId: ['活动ID'],
    orderNo: ['订单号'],
    issueDescription: ['问题情况', '问题描述', '现象描述'],
    requirementDetail: ['需求详情'],
    platformApplication: ['平台/应用', '平台应用', '平台'],
    screenshot: ['问题截图', '截图', '图片'],
};

const SUPPLEMENTARY_CONTEXT_LABELS = [
    '初排信息',
    '初排',
    '排查信息',
    '排查结果',
    '补充信息',
    '补充说明',
    '备注',
    '相关链接',
    '失败原因',
    '报错详情',
    '实际结果',
    '期望结果',
];

export async function analyzeGuangdadaText(input: {
    text: string;
    manualOwner?: { name?: string; userId?: string };
    screenshotRefs?: string[];
    executionMode?: GuangdadaExecutionMode;
    taxonomyOverrides?: {
        platformHint?: GuangdadaPlatform;
        functionScenario?: GuangdadaFunctionScenario;
        issueCategory?: GuangdadaIssueCategory;
    };
}) {
    const knowledgeResult = await buildKnowledgeAnalysis(input);

    if (input.executionMode !== 'openclaw') {
        return {
            ...knowledgeResult,
            executionMode: 'knowledge',
            executionLabel: '知识库分析',
            openclaw: {
                requested: false,
                status: 'skipped',
                agentId: '',
                commandPreview: '',
                durationMs: 0,
                error: null,
            },
        } satisfies GuangdadaAnalysisResult;
    }

    return applyOpenClawMode(knowledgeResult);
}

async function buildKnowledgeAnalysis(input: {
    text: string;
    manualOwner?: { name?: string; userId?: string };
    screenshotRefs?: string[];
    taxonomyOverrides?: {
        platformHint?: GuangdadaPlatform;
        functionScenario?: GuangdadaFunctionScenario;
        issueCategory?: GuangdadaIssueCategory;
    };
}) {
    const detectedReport = parseIssueReport(input.text);
    const report = {
        ...(
        input.taxonomyOverrides?.platformHint != null
            ? { ...detectedReport, platformHint: input.taxonomyOverrides.platformHint }
            : detectedReport),
        screenshotRefs: Array.from(
            new Set([
                ...detectedReport.screenshotRefs,
                ...(input.screenshotRefs ?? []).map((item) => item.trim()).filter(Boolean),
            ]),
        ),
    };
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
                  tabType: topMatch.tabType,
                  module: topMatch.module,
                  functionName: topMatch.functionName,
                  failureMessage: topMatch.failureMessage,
                  reason: resolveKnowledgeReason(topMatch),
                  solution: resolveKnowledgeSolution(topMatch),
              }
            : null;
    const troubleshooting = await buildTroubleshootingResult({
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
    const troubleshootingResult = troubleshooting.text;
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
        matchedKnowledge,
    });
    const structuredReply = buildStructuredReply({
        report,
        matched,
        needsHuman,
        requiredInputStatus,
        missingRequiredInputs,
        followUpChecklist,
        troubleshootingResult,
        matchedKnowledge,
        analysisTrace: {
            knowledge: {
                matched,
                support: knowledgeSupport,
                topMatchTitle: matchedKnowledge?.title || '',
            },
            codebase: troubleshooting.codebase,
            llm: troubleshooting.llm,
        },
        mentions,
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
        structuredReply,
        verificationNote: buildVerificationNote({
            matched,
            needsHuman,
            missingRequiredInputs,
            matchedScenarios,
        }),
        matchedKnowledge,
        analysisTrace: {
            knowledge: {
                matched,
                support: knowledgeSupport,
                topMatchTitle: matchedKnowledge?.title || '',
            },
            codebase: troubleshooting.codebase,
            llm: troubleshooting.llm,
        },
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
    } satisfies GuangdadaKnowledgeAnalysisResult;
}

async function applyOpenClawMode(base: GuangdadaKnowledgeAnalysisResult) {
    try {
        const openclawResult = await invokeOpenClawAgent({
            message: buildGuangdadaOpenClawPrompt(base),
        });
        const openclawText = openclawResult.text.trim();
        const sections = buildOpenClawSections(openclawText, base);
        const summary = `已切换为 OpenClaw Agent 模式（agent: ${openclawResult.agentId}）`;
        const pingcodeDrafts = {
            issue: buildPingCodeDraft({
                report: base.report,
                registerMode: 'issue',
                summary,
                answer: openclawText,
                followUpChecklist: base.followUpChecklist,
            }),
            requirement: buildPingCodeDraft({
                report: base.report,
                registerMode: 'requirement',
                summary,
                answer: openclawText,
                followUpChecklist: base.followUpChecklist,
            }),
        };

        return {
            ...base,
            executionMode: 'openclaw',
            executionLabel: 'OpenClaw Agent',
            summary,
            answer: openclawText,
            troubleshootingResult: openclawText,
            structuredReply: {
                sections,
                text: renderStructuredReplyText(sections),
            },
            verificationNote: `本次回复由 OpenClaw Agent 生成，可结合下方知识库命中结果交叉校验。`,
            knowledgeDraft: buildKnowledgeDraft({
                report: base.report,
                matched: base.matched,
                summary,
                answer: openclawText,
                followUpChecklist: base.followUpChecklist,
            }),
            pingcodeDrafts,
            pingcodeDraft:
                base.registerMode === 'none'
                    ? null
                    : pingcodeDrafts[base.registerMode],
            openclaw: {
                requested: true,
                status: 'success',
                agentId: openclawResult.agentId,
                commandPreview: openclawResult.commandPreview,
                durationMs: openclawResult.durationMs,
                error: null,
            },
        } satisfies GuangdadaAnalysisResult;
    } catch (error) {
        const failureMessage = summarizeOpenClawFailure(error);
        const sections: GuangdadaAnalysisResult['structuredReply']['sections'] = [];
        pushReplySection(sections, 'summary', 'OpenClaw 状态', [
            `OpenClaw 当前不可用，已回退到逛答答知识库分析。原因：${failureMessage}`,
        ]);
        base.structuredReply.sections.forEach((section) => {
            sections.push(section);
        });

        return {
            ...base,
            executionMode: 'knowledge',
            executionLabel: '知识库分析（OpenClaw 回退）',
            summary: `${base.summary}（OpenClaw 调用失败，已回退）`,
            structuredReply: {
                sections,
                text: renderStructuredReplyText(sections),
            },
            verificationNote: `${base.verificationNote}\nOpenClaw 失败原因：${failureMessage}`.trim(),
            openclaw: {
                requested: true,
                status: 'failed',
                agentId: String(process.env.GUANGDADA_OPENCLAW_AGENT_ID || '').trim() || 'main',
                commandPreview:
                    String(process.env.GUANGDADA_OPENCLAW_CMD || '').trim() ||
                    'npx openclaw agent --local',
                durationMs: 0,
                error: failureMessage,
            },
        } satisfies GuangdadaAnalysisResult;
    }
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
}): Promise<GuangdadaTroubleshootingBuildResult> {
    const codebaseContext = await buildCodebaseContext(
        input.report,
        input.functionScenario,
        input.issueCategory,
    );
    const codebaseTrace = {
        attempted: codebaseContext.roots.length > 0,
        roots: codebaseContext.roots,
        hit: codebaseContext.snippets.length > 0,
        snippetCount: codebaseContext.snippets.length,
        summary: buildCodebaseTraceSummary(codebaseContext),
    } satisfies GuangdadaAnalysisResult['analysisTrace']['codebase'];
    const codebaseConclusion = codebaseContext.text
        ? buildCodebaseDrivenConclusion({
              report: input.report,
              functionScenario: input.functionScenario,
              codebaseContext: codebaseContext.text,
          })
        : null;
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
              codebaseConclusion,
          })
        : buildUnmatchedTroubleshootingFallback({
              report: input.report,
              requiredInputStatus: input.requiredInputStatus,
              missingRequiredInputs: input.missingRequiredInputs,
              codebaseContext: codebaseContext.text,
              functionScenario: input.functionScenario,
              codebaseConclusion,
          });

    if (!OPENAI_API_KEY || (input.matchedScenarios.length === 0 && !codebaseContext.text)) {
        console.warn('[guangdada] skip llm troubleshooting analysis', {
            hasOpenAiKey: Boolean(OPENAI_API_KEY),
            matchedScenarios: input.matchedScenarios.length,
            hasCodebaseContext: Boolean(codebaseContext.text),
            functionScenario: input.functionScenario,
            issueCategory: input.issueCategory,
        });
        return {
            text: normalizeTroubleshootingResult(fallbackLines.join('\n')),
            codebase: codebaseTrace,
            llm: {
                attempted: false,
                used: false,
                model: OPENAI_MODEL,
                reason: !OPENAI_API_KEY
                    ? '未配置 OPENAI_API_KEY，已回退到规则与代码线索拼接结论'
                    : '知识库与代码仓库都未提供可继续交给 LLM 归纳的上下文',
            },
        };
    }

    const { system, user } = buildGuangdadaSkillPrompt({
        rawText: input.report.rawText,
        issueDescription: input.report.issueDescription || '未提取到问题情况',
        screenshotRefs: input.report.screenshotRefs,
        platformHint: input.report.platformHint,
        functionScenario: input.functionScenario,
        issueCategory: input.issueCategory,
        requiredInputStatus: input.requiredInputStatus,
        missingRequiredInputs: input.missingRequiredInputs,
        knowledge,
        knowledgeTitle: input.matchedKnowledge?.title || '',
        knowledgeReason: input.matchedKnowledge?.reason || '',
        knowledgeSolution: input.matchedKnowledge?.solution || '',
        codebaseContext: codebaseContext.text,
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
            console.warn('[guangdada] llm troubleshooting analysis failed', {
                status: response.status,
                error: data.error?.message || null,
                functionScenario: input.functionScenario,
                issueCategory: input.issueCategory,
            });
            return {
                text: normalizeTroubleshootingResult(fallbackLines.join('\n')),
                codebase: codebaseTrace,
                llm: {
                    attempted: true,
                    used: false,
                    model: OPENAI_MODEL,
                    reason: data.error?.message || `LLM 请求失败（${response.status}）`,
                },
            };
        }

        const content = data.choices?.[0]?.message?.content?.trim();
        if (!content) {
            return {
                text: normalizeTroubleshootingResult(fallbackLines.join('\n')),
                codebase: codebaseTrace,
                llm: {
                    attempted: true,
                    used: false,
                    model: OPENAI_MODEL,
                    reason: 'LLM 未返回有效内容',
                },
            };
        }

        return {
            text: normalizeTroubleshootingResult(content),
            codebase: codebaseTrace,
            llm: {
                attempted: true,
                used: true,
                model: OPENAI_MODEL,
                reason: '',
            },
        };
    } catch {
        console.warn('[guangdada] llm troubleshooting analysis threw', {
            functionScenario: input.functionScenario,
            issueCategory: input.issueCategory,
        });
        return {
            text: normalizeTroubleshootingResult(fallbackLines.join('\n')),
            codebase: codebaseTrace,
            llm: {
                attempted: true,
                used: false,
                model: OPENAI_MODEL,
                reason: 'LLM 请求异常，已回退到规则与代码线索拼接结论',
            },
        };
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

function buildStructuredReply(input: {
    report: GuangdadaReport;
    matched: boolean;
    needsHuman: boolean;
    requiredInputStatus: 'complete' | 'incomplete';
    missingRequiredInputs: string[];
    followUpChecklist: string[];
    troubleshootingResult: string;
    matchedKnowledge: GuangdadaAnalysisResult['matchedKnowledge'];
    analysisTrace: GuangdadaAnalysisResult['analysisTrace'];
    mentions: Array<{ name: string; userId: string }>;
}) {
    const sections: GuangdadaAnalysisResult['structuredReply']['sections'] = [];
    const directKnowledgeAnswer = buildDirectKnowledgeAnswer(input.matchedKnowledge);
    const primaryDiagnosis = extractPrimaryTroubleshootingJudgment(input.troubleshootingResult);
    const humanHandoffReply = buildConciseHumanHandoffReply({
        matched: input.matched,
        needsHuman: input.needsHuman,
        mentions: input.mentions,
    });
    const supplementalAnalysisItems = buildSupplementalAnalysisItems({
        troubleshootingResult: input.troubleshootingResult,
        analysisTrace: input.analysisTrace,
    });
    if (!input.matched && input.needsHuman) {
        const codeAnalysisResult = buildCodeAnalysisResult({
            report: input.report,
            troubleshootingResult: input.troubleshootingResult,
            matchedKnowledge: input.matchedKnowledge,
            analysisTrace: input.analysisTrace,
        });
        const logAnalysisResult = buildLogAnalysisResult();
        pushReplySection(sections, 'summary', '当前判断', ['未命中知识库']);
        if (codeAnalysisResult) {
            pushReplySection(sections, 'reason', '代码分析', [`代码分析解决方案为：${codeAnalysisResult}`]);
        } else {
            pushReplySection(sections, 'reason', '代码分析', ['无代码分析结果']);
            pushReplySection(
                sections,
                'actions',
                '日志查询',
                [logAnalysisResult ? `查询日志为：${logAnalysisResult}` : '暂无相关日志'],
            );
        }
        if (humanHandoffReply) {
            pushReplySection(sections, 'human', '人工排查', [humanHandoffReply]);
        }

        const textLines = ['1、未命中知识库'];
        if (codeAnalysisResult) {
            textLines.push(`2、代码分析解决方案为：${codeAnalysisResult}`);
        } else {
            textLines.push('2、无代码分析结果');
            textLines.push(logAnalysisResult ? `3、查询日志为：${logAnalysisResult}` : '3、暂无相关日志');
        }
        if (humanHandoffReply) {
            textLines.push(humanHandoffReply);
        }

        return {
            sections,
            text: textLines.join('\n'),
        };
    }
    const canPromoteAnalysisToSummary =
        !directKnowledgeAnswer &&
        Boolean(primaryDiagnosis) &&
        !input.matched &&
        (input.analysisTrace.codebase.hit || input.analysisTrace.llm.used);
    const conciseHumanHandoff = canPromoteAnalysisToSummary
        ? primaryDiagnosis
        : humanHandoffReply;
    const reasonItems = canPromoteAnalysisToSummary
        ? dedupeReplyItems(
              supplementalAnalysisItems.filter((item) => normalizeReplyItem(item) !== normalizeReplyItem(primaryDiagnosis)),
          )
        : supplementalAnalysisItems;

    if (directKnowledgeAnswer) {
        pushReplySection(sections, 'summary', '直接处理', [directKnowledgeAnswer]);
        if (supplementalAnalysisItems.length > 0) {
            pushReplySection(sections, 'reason', '进一步判断', supplementalAnalysisItems);
        }
        pushReplySection(
            sections,
            'actions',
            '建议优先确认',
            buildPriorityCheckItems({
                report: input.report,
                matchedKnowledge: input.matchedKnowledge,
                followUpChecklist: input.followUpChecklist,
            }),
        );

        return {
            sections,
            text: renderStructuredReplyText(sections),
        };
    }

    if (conciseHumanHandoff && reasonItems.length === 0) {
        pushReplySection(sections, 'summary', '当前判断', [conciseHumanHandoff]);
        return {
            sections,
            text: renderStructuredReplyText(sections),
        };
    }

    if (conciseHumanHandoff) {
        pushReplySection(sections, 'summary', '当前判断', [conciseHumanHandoff]);
        pushReplySection(sections, 'reason', '进一步判断', reasonItems);
        return {
            sections,
            text: renderStructuredReplyText(sections),
        };
    }

    pushReplySection(sections, 'summary', '当前判断', ['暂未命中可执行的知识库答案。']);
    pushReplySection(
        sections,
        'reason',
        '初步判断',
        supplementalAnalysisItems.length > 0
            ? supplementalAnalysisItems
            : [
                  buildNoExecutableKnowledgeJudgment({
                      report: input.report,
                      matchedKnowledge: input.matchedKnowledge,
                      troubleshootingResult: input.troubleshootingResult,
                  }),
              ],
    );
    pushReplySection(
        sections,
        'actions',
        '如仍未解决',
        [
            buildFurtherInfoSuggestion({
                report: input.report,
                missingRequiredInputs: input.missingRequiredInputs,
            }),
        ],
    );

    return {
        sections,
        text: renderStructuredReplyText(sections),
    };
}

function buildConciseHumanHandoffReply(input: {
    matched: boolean;
    needsHuman: boolean;
    mentions: Array<{ name: string; userId: string }>;
}) {
    if (input.matched || !input.needsHuman) {
        return '';
    }

    return '若无法解决问题，请转以下同学排查';
}

function buildCodeAnalysisResult(input: {
    report: GuangdadaReport;
    troubleshootingResult: string;
    matchedKnowledge: GuangdadaAnalysisResult['matchedKnowledge'];
    analysisTrace: GuangdadaAnalysisResult['analysisTrace'];
}) {
    const hasCodeAnalysis = input.analysisTrace.codebase.hit || input.analysisTrace.llm.used;
    if (!hasCodeAnalysis) {
        return '';
    }

    const primaryDiagnosis = extractPrimaryTroubleshootingJudgment(input.troubleshootingResult);
    if (primaryDiagnosis) {
        const normalized = normalizeCodeAnalysisConclusion(primaryDiagnosis, input.report);
        if (normalized) {
            return normalized;
        }
    }

    const fallback = buildNoExecutableKnowledgeJudgment({
        report: input.report,
        matchedKnowledge: input.matchedKnowledge,
        troubleshootingResult: input.troubleshootingResult,
    });
    if (!fallback || /^从当前错误描述看/.test(fallback)) {
        return '';
    }

    return normalizeCodeAnalysisConclusion(fallback, input.report);
}

function buildLogAnalysisResult() {
    return '';
}

function normalizeCodeAnalysisConclusion(text: string, report?: GuangdadaReport) {
    const normalized = ensureSentence(
        String(text || '')
            .replace(/^[“"'`]+/, '')
            .replace(/[”"'`]+$/, '')
            .replace(/^从现有代码(看|分析)，?/, '')
            .replace(/^代码侧，?/, '')
            .replace(/^从当前描述看，?/, '')
            .replace(/^这类[“"'][^”"']+[”"']的情况，?/, '')
            .replace(/^问题现象是/, '')
            .trim(),
    );

    if (!normalized) {
        return '';
    }

    const blockedPatterns = [
        /^当前问题现象还没有被完整描述[。.]?$/,
        /^问题现象还没有被完整描述[。.]?$/,
        /^当前描述还不足以支持继续判断[。.]?$/,
        /^暂时还不能直接定位根因[。.]?$/,
    ];
    if (blockedPatterns.some((pattern) => pattern.test(normalized))) {
        return '';
    }

    if (report && looksLikeRestatedIssueDescription(report, normalized)) {
        return '';
    }

    return normalized;
}

function looksLikeRestatedIssueDescription(report: GuangdadaReport, conclusion: string) {
    const normalizedConclusion = normalizeIssueTextForComparison(conclusion);
    if (!normalizedConclusion || normalizedConclusion.length < 10) {
        return false;
    }

    const normalizedIssueDescription = normalizeIssueTextForComparison(report.issueDescription);
    if (
        normalizedIssueDescription &&
        (normalizedIssueDescription.includes(normalizedConclusion) ||
            normalizedConclusion.includes(normalizedIssueDescription))
    ) {
        return true;
    }

    return false;
}

function normalizeIssueTextForComparison(text: string) {
    return String(text || '')
        .replace(/^[“"'`]+/, '')
        .replace(/[”"'`]+$/, '')
        .replace(/^问题描述[:：]?\s*/, '')
        .replace(/^代码分析解决方案为[:：]?\s*/, '')
        .replace(/[，。；：、,.!?？！"'`“”()\[\]\s]/g, '')
        .trim();
}

function buildSupplementalAnalysisItems(input: {
    troubleshootingResult: string;
    analysisTrace: GuangdadaAnalysisResult['analysisTrace'];
}) {
    const items: string[] = [];
    const sourceSummary = buildAnalysisSourceSummary(input.analysisTrace);
    if (sourceSummary) {
        items.push(sourceSummary);
    }

    const primaryDiagnosis = extractPrimaryTroubleshootingJudgment(input.troubleshootingResult);
    if (primaryDiagnosis) {
        items.push(primaryDiagnosis);
    }

    return dedupeReplyItems(items).slice(0, 2);
}

function buildAnalysisSourceSummary(trace: GuangdadaAnalysisResult['analysisTrace']) {
    const extraSources: string[] = [];
    if (trace.codebase.hit) {
        extraSources.push('代码仓库');
    }
    if (trace.llm.used) {
        extraSources.push('LLM');
    }

    if (extraSources.length === 0) {
        return '';
    }

    if (extraSources.length === 1) {
        return `本次已继续结合${extraSources[0]}做交叉分析。`;
    }

    return `本次已继续结合${extraSources.slice(0, -1).join('、')}和${extraSources[extraSources.length - 1]}做交叉分析。`;
}

function buildGuangdadaOpenClawPrompt(base: GuangdadaKnowledgeAnalysisResult) {
    const lines = [
        '你现在作为逛答答机器人的 OpenClaw Agent 执行层工作。',
        '请直接输出可发送给商家或客服同学的中文回复。',
        '如果信息不足，先列出最少必要补充项；如果可以直接处理，就优先给出明确结论和下一步。',
        '',
        '【用户原始消息】',
        base.report.rawText || '未提供',
        '',
        '【当前逛答答分类】',
        `平台：${base.platformHint}`,
        `功能场景：${base.functionScenario}`,
        `问题分类：${base.issueCategory}`,
        `必要输入检查：${base.requiredInputStatus}`,
    ];

    if (base.missingRequiredInputs.length > 0) {
        lines.push(`缺失字段：${base.missingRequiredInputs.join('、')}`);
    }

    if (base.matchedKnowledge) {
        lines.push(
            '',
            '【已命中知识库，可作为参考】',
            `标题：${base.matchedKnowledge.title}`,
            `原因：${base.matchedKnowledge.reason || '未提炼到原因'}`,
            `解决方式：${base.matchedKnowledge.solution || '未提炼到解决方式'}`,
        );
    }

    if (base.followUpChecklist.length > 0) {
        lines.push('', '【建议优先核对】', ...base.followUpChecklist.slice(0, 5).map((item) => `- ${item}`));
    }

    lines.push('', '请只输出最终回复正文，不要解释你的思考过程。');
    return lines.join('\n');
}

function buildOpenClawSections(
    text: string,
    base: GuangdadaKnowledgeAnalysisResult,
) {
    const sections: GuangdadaAnalysisResult['structuredReply']['sections'] = [];
    pushReplySection(sections, 'summary', 'OpenClaw 回复', [text]);

    if (base.matchedKnowledge) {
        pushReplySection(sections, 'actions', '知识库参考', [
            `当前同时命中知识：${base.matchedKnowledge.title}，如现场情况一致，可与上面的 Agent 结论交叉核对。`,
        ]);
    }

    return sections;
}

function summarizeOpenClawFailure(error: unknown) {
    const text = String(error || 'OpenClaw 调用失败')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .join(' ');
    if (!text) {
        return 'OpenClaw 调用失败';
    }
    return text.length > 180 ? `${text.slice(0, 177)}...` : text;
}

function buildDirectKnowledgeAnswer(
    matchedKnowledge: GuangdadaAnalysisResult['matchedKnowledge'],
) {
    const actionItems = extractKnowledgeActionItems(matchedKnowledge?.solution || '');
    const primaryAction = actionItems[0];
    if (!primaryAction) {
        return '';
    }

    return ensureSentence(
        primaryAction
            .replace(/^目前可以先/, '可以先')
            .replace(/^建议先/, '可以先')
            .replace(/就不会出现这个问题/g, '一般不会再出现这个问题')
            .replace(/可选类目就不会出现这个问题/g, '可选类目一般不会再出现这个问题'),
    );
}

function buildPriorityCheckItems(input: {
    report: GuangdadaReport;
    matchedKnowledge: GuangdadaAnalysisResult['matchedKnowledge'];
    followUpChecklist: string[];
}) {
    const normalized = normalizeText(
        [
            input.report.issueDescription,
            input.matchedKnowledge?.failureMessage || '',
            input.matchedKnowledge?.reason || '',
            input.matchedKnowledge?.solution || '',
        ].join('\n'),
    );
    const items: string[] = [];
    const hasCategoryRestriction =
        normalized.includes(normalizeText('商品类目不符合平台规则')) ||
        normalized.includes(normalizeText('类目不符合平台规则'));
    const hasCategoryGrayRelease =
        normalized.includes(normalizeText('灰度')) &&
        normalized.includes(normalizeText('旧类目')) &&
        normalized.includes(normalizeText('新类目'));

    if (hasCategoryGrayRelease) {
        items.push('核对源商品店铺当前使用的是不是平台新类目');
        items.push('核对接收店铺当前是否仍在旧类目范围，必要时重新选择目标类目后再试');
    } else if (hasCategoryRestriction) {
        items.push('核对源商品当前类目是否在目标店铺允许的类目范围内');
        items.push('核对目标店铺是否支持该类目，必要时重新选择目标类目后再试');
    }

    const checklistItems = input.followUpChecklist
        .map((item) => normalizeKnowledgeLine(item))
        .filter((item) => Boolean(item) && looksActionable(item) && !looksLikeRuleMetadata(item));

    return dedupeReplyItems([...items, ...checklistItems]).slice(0, 3);
}

function buildNoExecutableKnowledgeJudgment(input: {
    report: GuangdadaReport;
    matchedKnowledge: GuangdadaAnalysisResult['matchedKnowledge'];
    troubleshootingResult: string;
}) {
    const platformLabel = getReplyPlatformLabel(input.report.platformHint);
    const normalized = normalizeText(
        [
            input.report.issueDescription,
            input.matchedKnowledge?.failureMessage || '',
            input.matchedKnowledge?.reason || '',
            input.troubleshootingResult,
        ].join('\n'),
    );
    const troubleshootingDiagnosis = extractPrimaryTroubleshootingJudgment(input.troubleshootingResult);

    if (troubleshootingDiagnosis) {
        return ensureSentence(troubleshootingDiagnosis);
    }

    if (
        normalized.includes(normalizeText('商品类目不符合平台规则')) ||
        normalized.includes(normalizeText('类目不符合平台规则'))
    ) {
        return `从错误信息看，问题是${platformLabel}平台拒绝了商品类目。建议先核对源商品的类目是否和目标店铺当前支持的类目一致，必要时重新选择目标类目后再重试。`;
    }

    if (normalized.includes(normalizeText('无权限')) || normalized.includes(normalizeText('没有权限'))) {
        return `从错误信息看，问题更像是${platformLabel}平台或当前店铺权限限制。建议先核对当前店铺授权状态、功能权限和操作账号是否正常。`;
    }

    if (normalized.includes(normalizeText('链接不合法')) || normalized.includes(normalizeText('链接非法'))) {
        return '从错误信息看，问题更像是商品链接本身不符合当前复制要求。建议先核对链接格式、链接来源和当前支持的复制范围。';
    }

    return '从当前错误描述看，暂时还不能直接定位根因。建议先结合报错原文核对平台限制、操作对象和现场配置，再继续判断。';
}

function extractPrimaryTroubleshootingJudgment(text: string) {
    const lines = normalizeTroubleshootingResult(text)
        .split(/\r?\n/)
        .map((item) => normalizeReplyItem(item))
        .filter(Boolean);

    const blockedPatterns = [
        /^暂未命中可执行的知识库答案[。.]?$/,
        /^暂未命中高置信度知识/,
        /^建议补充/,
        /^建议先/,
        /^建议优先/,
        /^如仍未解决/,
        /^如果仍未恢复/,
        /^补充/,
        /^可继续联系/,
        /^当前信息不足/,
        /^不过当前信息还不完整/,
        /^结合你这次的情况，建议先按上面的处理方式核对/,
    ];
    const genericPatterns = [
        /^从当前错误描述看，暂时还不能直接定位根因/,
        /^从当前错误描述看，建议先结合报错原文核对平台限制/,
    ];
    const diagnosisHints = [
        '从现有代码看',
        '从现有代码分析',
        '代码侧',
        '更像是',
        '初步判断',
        '可能原因',
        '问题是',
        '问题更像是',
        '拒绝了',
        '权限限制',
        '类目',
        '灰度',
        '旧类目',
        '新类目',
        '链接',
        'token',
        '审核',
        '素材记录',
        '图片地址',
        '目标图',
    ];

    const candidates = lines.filter((line) => {
        if (blockedPatterns.some((pattern) => pattern.test(line))) {
            return false;
        }
        if (genericPatterns.some((pattern) => pattern.test(line))) {
            return false;
        }
        if (diagnosisHints.some((hint) => line.includes(hint))) {
            return true;
        }
        return !looksActionable(line) && line.length >= 14;
    });

    return candidates[0] || '';
}

function buildFurtherInfoSuggestion(input: {
    report: GuangdadaReport;
    missingRequiredInputs: string[];
}) {
    const suggestions = ['具体操作时间'];

    if (!input.report.itemId && !input.report.activityId && !input.report.orderNo) {
        suggestions.push('商品 ID');
    }

    if (input.report.screenshotRefs.length === 0) {
        suggestions.push('完整报错截图');
    }

    return `建议补充${formatChineseList(dedupeReplyItems(suggestions))}。`;
}

function getReplyPlatformLabel(platformHint: string) {
    if (!platformHint || platformHint === '未明确平台' || platformHint === '多平台') {
        return '当前';
    }
    return platformHint;
}

function extractKnowledgeActionItems(text: string) {
    return dedupeReplyItems(
        splitKnowledgeText(text).filter((item) => {
            if (!item) {
                return false;
            }
            if (looksLikeRuleMetadata(item)) {
                return false;
            }
            if (/^https?:\/\//i.test(item) || /https?:\/\//i.test(item)) {
                return false;
            }
            return (
                looksActionable(item) ||
                /(不会出现这个问题|可选类目|重试|重新选择|授权复制|同步|切到|改用)/.test(item)
            );
        }),
    );
}

function extractKnowledgeReasonItems(text: string) {
    return dedupeReplyItems(
        splitKnowledgeText(text).filter((item) => {
            if (!item) {
                return false;
            }
            if (looksLikeRuleMetadata(item)) {
                return false;
            }
            return (
                /(因为|导致|限制|拒绝|不匹配|异常|失败|灰度|旧类目|新类目|规则)/.test(item) &&
                !looksActionable(item)
            );
        }),
    ).slice(0, 2);
}

function splitKnowledgeText(text: string) {
    return sanitizeKnowledgeText(text)
        .split(/\r?\n/)
        .flatMap((line) => line.split(/[；;]\s*/))
        .map((item) => normalizeKnowledgeLine(item))
        .filter(Boolean);
}

function normalizeKnowledgeLine(text: string) {
    return normalizeReplyItem(text)
        .replace(/^(临时处理方式|解决方式|解决方案|处理方式|处理建议|排查建议|建议优先确认|操作教程|教程链接|参考链接)[:：]?\s*/i, '')
        .replace(/^(这个情况是因为|失败原因|问题原因|原因)[:：]?\s*/i, '')
        .replace(/^亲[，,\s]*/, '')
        .replace(/^提示[:：]?\s*/, '')
        .replace(/^[^：\n]*教程[:：]\s*https?:\/\/\S+/i, '')
        .replace(/https?:\/\/\S+/gi, '')
        .trim();
}

function ensureSentence(text: string) {
    if (!text) {
        return '';
    }

    return /[。！？.!?]$/.test(text) ? text : `${text}。`;
}

function formatChineseList(items: string[]) {
    if (items.length <= 1) {
        return items[0] || '';
    }
    if (items.length === 2) {
        const connector = /[A-Za-z0-9]/.test(items[0]) || /[A-Za-z0-9]/.test(items[1]) ? ' 和' : '和';
        return `${items[0]}${connector}${items[1]}`;
    }
    const lastConnector =
        /[A-Za-z0-9]/.test(items[items.length - 2]) || /[A-Za-z0-9]/.test(items[items.length - 1])
            ? ' 和'
            : '和';
    return `${items.slice(0, -1).join('、')}${lastConnector}${items[items.length - 1]}`;
}

function buildReplyActionItems(input: {
    matched: boolean;
    needsHuman: boolean;
    missingRequiredInputs: string[];
    followUpChecklist: string[];
    troubleshootingResult: string;
}) {
    const troubleshootingActions = extractActionItemsFromTroubleshooting(input.troubleshootingResult);

    if (input.missingRequiredInputs.length > 0) {
        if (troubleshootingActions.length > 0) {
            return dedupeReplyItems([
                ...troubleshootingActions,
                `补充${input.missingRequiredInputs.join('、')}`,
            ]).slice(0, 4);
        }

        return dedupeReplyItems([
            '先补齐上述信息后再继续分析',
            input.needsHuman ? '如果现场影响持续，建议尽快升级人工进一步跟进' : '',
        ]);
    }

    const checklistItems = dedupeReplyItems(
        input.followUpChecklist
            .map((item) => normalizeReplyItem(item))
            .filter((item) => Boolean(item) && !item.startsWith('补充')),
    );
    if (checklistItems.length > 0) {
        return checklistItems.slice(0, 4);
    }

    return troubleshootingActions;
}

function pushReplySection(
    sections: GuangdadaAnalysisResult['structuredReply']['sections'],
    key: GuangdadaAnalysisResult['structuredReply']['sections'][number]['key'],
    title: string,
    items: string[],
) {
    const normalizedItems = dedupeReplyItems(items);
    if (normalizedItems.length === 0) {
        return;
    }
    sections.push({
        key,
        title,
        items: normalizedItems,
    });
}

function renderStructuredReplyText(sections: GuangdadaAnalysisResult['structuredReply']['sections']) {
    const lines: string[] = [];

    sections.forEach((section) => {
        lines.push('');
        if (section.key === 'summary') {
            lines.push(...section.items);
            return;
        }

        if (section.items.length === 1) {
            lines.push(`【${section.title}】${section.items[0]}`);
            return;
        }

        lines.push(`【${section.title}】`);
        section.items.forEach((item, index) => {
            lines.push(`${index + 1}. ${item}`);
        });
    });

    return lines.join('\n').trim();
}

function toReplySectionItems(text: string) {
    return dedupeReplyItems(splitReplySectionText(sanitizeKnowledgeText(text)));
}

function splitReplySectionText(text: string) {
    if (!text) {
        return [];
    }

    const directLines = text
        .split(/\r?\n/)
        .map((item) => normalizeReplyItem(item))
        .filter(Boolean);

    if (directLines.length > 1) {
        return directLines;
    }

    const inlineParts = text
        .split(/[；;]\s*/)
        .map((item) => normalizeReplyItem(item))
        .filter(Boolean);

    if (inlineParts.length > 1 && inlineParts.every((item) => item.length <= 60)) {
        return inlineParts;
    }

    return directLines;
}

function normalizeReplyItem(text: string) {
    return text
        .replace(/^[-*•]\s*/, '')
        .replace(/^\d+[.)、\s]*/, '')
        .replace(/^[【\[]?(结论|原因|解决方案|解决方式|处理方式|处理建议|排查建议|排查\/处理建议|需补充信息|补充信息|人工跟进|当前判断)[】\]]?[:：]\s*/, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function dedupeReplyItems(items: string[]) {
    const deduped: string[] = [];
    const seen = new Set<string>();

    for (const rawItem of items) {
        const item = normalizeReplyItem(rawItem);
        if (!item) {
            continue;
        }

        const normalized = normalizeText(item).replace(/[，。；：,.]/g, '');
        if (!normalized || seen.has(normalized)) {
            continue;
        }

        seen.add(normalized);
        deduped.push(item);
    }

    return deduped;
}

function extractActionItemsFromTroubleshooting(text: string) {
    const actionItems: string[] = [];
    const lines = normalizeTroubleshootingResult(text)
        .split(/\r?\n/)
        .map((item) => item.trim())
        .filter(Boolean);

    for (const line of lines) {
        const candidates = line
            .split(/[；;]\s*/)
            .map((item) => normalizeReplyItem(item))
            .filter(Boolean);

        for (const candidate of candidates) {
            if (
                /(从现有代码分析|从现有代码看|初步更像是|更像是|不一定代表|更常见的是)/.test(
                    candidate,
                )
            ) {
                continue;
            }
            if (
                looksActionable(candidate) ||
                /(建议|优先|补齐|补充|继续分析|继续判断|继续排查|人工跟进|升级人工|联系)/.test(candidate)
            ) {
                actionItems.push(candidate);
            }
        }
    }

    return dedupeReplyItems(actionItems).slice(0, 4);
}

function buildMatchedTroubleshootingFallback(input: {
    report: GuangdadaReport;
    topMatch: GuangdadaMatch | null;
    requiredInputStatus: 'complete' | 'incomplete';
    missingRequiredInputs: string[];
    followUpChecklist: string[];
    codebaseConclusion: string[] | null;
}) {
    const reason = input.topMatch ? resolveKnowledgeReason(input.topMatch) : '';
    const solution = input.topMatch ? resolveKnowledgeSolution(input.topMatch) : '';
    const followUpText = buildActionableChecklistText(input.followUpChecklist);
    const lines = [
        solution
            ? `${solution}${solution.endsWith('。') ? '' : '。'}`
            : reason
              ? `当前更接近的原因是：${reason}${reason.endsWith('。') ? '' : '。'}`
              : '当前虽然命中了知识库，但这条知识没有沉淀出明确、可直接执行的处理方式。',
    ];

    if (input.codebaseConclusion) {
        lines.push(...input.codebaseConclusion);
    }

    lines.push(
        input.requiredInputStatus === 'complete'
            ? input.codebaseConclusion
                ? followUpText
                    ? `结合你这次的情况，额外建议重点确认：${followUpText}。`
                    : '如果按上面的处理思路核对后仍未恢复，再补充具体操作时间、报错细节和截图继续判断。'
                : followUpText
                  ? `结合你这次的情况，建议先按上面的处理方式核对，并重点确认：${followUpText}。如果确认后仍未恢复，再补充具体操作时间、报错细节和截图继续判断。`
                  : '结合你这次的情况，建议先按上面的处理方式核对；如果确认后仍未恢复，再补充具体操作时间、报错细节和截图继续判断。'
            : `不过当前信息还不完整，还缺少：${input.missingRequiredInputs.join('、')}。建议先补齐这些信息，再继续按知识库思路判断。`,
    );

    return lines;
}

function buildUnmatchedTroubleshootingFallback(input: {
    report: GuangdadaReport;
    requiredInputStatus: 'complete' | 'incomplete';
    missingRequiredInputs: string[];
    codebaseContext: string;
    functionScenario: GuangdadaFunctionScenario;
    codebaseConclusion: string[] | null;
}) {
    const symptom = input.report.issueDescription || '当前问题现象还没有被完整描述';
    const codebaseConclusion =
        input.codebaseConclusion ||
        buildCodebaseDrivenConclusion({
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
): Promise<GuangdadaCodebaseContextResult> {
    const codebaseRoots = await resolveGuangdadaCodebaseRoots();
    if (codebaseRoots.length === 0) {
        return {
            text: '',
            roots: [],
            snippets: [],
        };
    }

    const searchTerms = buildCodebaseSearchTerms(
        `${report.issueDescription}\n${report.rawText}`,
        functionScenario,
        issueCategory,
    );
    if (searchTerms.length === 0) {
        return {
            text: '',
            roots: codebaseRoots,
            snippets: [],
        };
    }

    const snippetMap = new Map<string, GuangdadaCodebaseSnippet>();
    const seenFiles = new Set<string>();

    for (const term of searchTerms) {
        for (const root of codebaseRoots) {
            try {
                const { stdout } = await execFileAsync(
                    RG_BINARY_PATH,
                    [
                        '-n',
                        '-i',
                        '-m',
                        '4',
                        '--glob',
                        '!**/node_modules/**',
                        '--glob',
                        '!**/.git/**',
                        '--glob',
                        '!**/.next/**',
                        '--glob',
                        '!**/dist/**',
                        '--glob',
                        '!**/coverage/**',
                        term,
                        root,
                    ],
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
                    const formattedLine = `${matched[2]}: ${matched[3].trim()}`;
                    if (seenFiles.has(file)) {
                        const existing = snippetMap.get(file);
                        if (
                            existing &&
                            existing.lines.length < 3 &&
                            !existing.lines.includes(formattedLine)
                        ) {
                            existing.lines.push(formattedLine);
                        }
                        continue;
                    }

                    const snippet = {
                        root,
                        file,
                        lines: [formattedLine],
                    } satisfies GuangdadaCodebaseSnippet;
                    snippetMap.set(file, snippet);
                    seenFiles.add(file);
                }
            } catch {
                continue;
            }
        }
    }

    const snippets = rankCodebaseSnippets({
        snippets: Array.from(snippetMap.values()),
        issueDescription: `${report.issueDescription}\n${report.rawText}`,
        functionScenario,
        issueCategory,
    }).slice(0, 4);

    if (snippets.length === 0) {
        return {
            text: '',
            roots: codebaseRoots,
            snippets: [],
        };
    }

    return {
        text: snippets
            .map(
                (item, index) =>
                    `【代码片段${index + 1}】${formatCodebaseSnippetLabel(item)}\n${item.lines.join('\n')}`,
            )
            .join('\n\n'),
        roots: codebaseRoots,
        snippets,
    };
}

async function resolveGuangdadaCodebaseRoots() {
    const configuredRoots = [
        ...splitGuangdadaPathList(resolveProjectEnvValue('GUANGDADA_CODEBASE_ROOTS')),
        ...splitGuangdadaPathList(resolveProjectEnvValue('GUANGDADA_OPENCLAW_WORKDIR')),
        ...splitGuangdadaPathList(resolveProjectEnvValue('MULTI_ROLE_TEST_DIR')),
    ];
    const repoUrlAliases = [
        ...splitGuangdadaPathList(resolveProjectEnvValue('GUANGDADA_CODEBASE_REPO_URLS')),
        ...DEFAULT_GUANGDADA_CODEBASE_REPO_URLS,
    ];
    const discoveredRoots = await discoverGuangdadaRepoRoots(
        [
            ...configuredRoots.map((item) => path.dirname(path.resolve(item))),
            ...DEFAULT_GUANGDADA_CODEBASE_DISCOVERY_PARENTS,
        ],
        repoUrlAliases,
    );
    const candidates = [
        ...configuredRoots,
        ...discoveredRoots,
        ...DEFAULT_GUANGDADA_CODEBASE_ROOTS,
    ];
    const roots: string[] = [];
    const seen = new Set<string>();

    for (const candidate of candidates) {
        const normalized = path.resolve(candidate);
        if (!normalized || seen.has(normalized)) {
            continue;
        }

        try {
            await access(normalized);
            seen.add(normalized);
            roots.push(normalized);
        } catch {
            continue;
        }
    }

    return roots;
}

async function discoverGuangdadaRepoRoots(parentDirs: string[], repoUrlAliases: string[]) {
    const normalizedAliases = repoUrlAliases
        .map((item) => normalizeGitRemoteUrl(item))
        .filter(Boolean);
    if (normalizedAliases.length === 0) {
        return [];
    }

    const roots: string[] = [];
    const seenParents = new Set<string>();

    for (const parentDir of parentDirs) {
        const resolvedParent = path.resolve(parentDir);
        if (!resolvedParent || seenParents.has(resolvedParent)) {
            continue;
        }
        seenParents.add(resolvedParent);

        const candidates = await listPotentialRepoCandidates(resolvedParent);
        for (const candidate of candidates) {
            const remoteUrl = readGitOriginUrl(candidate);
            if (!remoteUrl) {
                continue;
            }

            const normalizedRemoteUrl = normalizeGitRemoteUrl(remoteUrl);
            if (!normalizedRemoteUrl || !normalizedAliases.includes(normalizedRemoteUrl)) {
                continue;
            }

            roots.push(candidate);
        }
    }

    return Array.from(new Set(roots));
}

async function listPotentialRepoCandidates(parentDir: string) {
    try {
        await access(parentDir);
    } catch {
        return [];
    }

    const candidates: string[] = [];
    if (looksLikeGitRepository(parentDir)) {
        candidates.push(parentDir);
    }

    try {
        const entries = await readdir(parentDir, { withFileTypes: true });
        for (const entry of entries) {
            if (!entry.isDirectory()) {
                continue;
            }

            const fullPath = path.join(parentDir, entry.name);
            if (looksLikeGitRepository(fullPath)) {
                candidates.push(fullPath);
            }
        }
    } catch {
        return candidates;
    }

    return candidates;
}

function looksLikeGitRepository(repoPath: string) {
    return existsSync(path.join(repoPath, '.git'));
}

function readGitOriginUrl(repoPath: string) {
    const configPath = resolveGitConfigPath(repoPath);
    if (!configPath || !existsSync(configPath)) {
        return '';
    }

    try {
        const content = readFileSync(configPath, 'utf8');
        const remoteBlock = content.match(/\[remote "origin"\]([\s\S]*?)(?:\n\[|$)/);
        if (!remoteBlock?.[1]) {
            return '';
        }

        const urlLine = remoteBlock[1]
            .split(/\r?\n/)
            .map((line) => line.trim())
            .find((line) => line.startsWith('url = '));

        return urlLine ? urlLine.replace(/^url = /, '').trim() : '';
    } catch {
        return '';
    }
}

function resolveGitConfigPath(repoPath: string) {
    const dotGitPath = path.join(repoPath, '.git');
    const configInDir = path.join(dotGitPath, 'config');
    if (existsSync(configInDir)) {
        return configInDir;
    }

    if (!existsSync(dotGitPath)) {
        return '';
    }

    try {
        const dotGitContent = readFileSync(dotGitPath, 'utf8');
        const matched = dotGitContent.match(/gitdir:\s*(.+)\s*$/i);
        if (!matched?.[1]) {
            return '';
        }

        const gitDir = path.resolve(repoPath, matched[1].trim());
        const configPath = path.join(gitDir, 'config');
        return existsSync(configPath) ? configPath : '';
    } catch {
        return '';
    }
}

function normalizeGitRemoteUrl(value: string) {
    const trimmed = String(value || '').trim();
    if (!trimmed) {
        return '';
    }

    return trimmed
        .replace(/^git@/, '')
        .replace(/^ssh:\/\//, '')
        .replace(/^https?:\/\//, '')
        .replace(/:/, '/')
        .replace(/\.git$/, '')
        .replace(/\/+$/, '')
        .toLowerCase();
}

function splitGuangdadaPathList(value: string) {
    return value
        .split(/[\n,;]/)
        .map((item) => item.trim())
        .filter(Boolean);
}

function formatCodebaseSnippetLabel(snippet: GuangdadaCodebaseSnippet) {
    const relativePath = path.relative(snippet.root, snippet.file).replace(/\\/g, '/');
    const rootName = path.basename(snippet.root) || snippet.root;
    return relativePath ? `${rootName}/${relativePath}` : rootName;
}

function buildCodebaseTraceSummary(context: GuangdadaCodebaseContextResult) {
    if (context.snippets.length === 0) {
        if (context.roots.length === 0) {
            return '未配置可搜索的代码仓库路径';
        }
        return `已搜索 ${context.roots.length} 个代码仓库根目录，但未找到相关代码片段`;
    }

    return `已在 ${context.roots.length} 个代码仓库根目录中命中 ${context.snippets.length} 处相关代码片段`;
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

/**
 * 钉钉富文本常把「*平台/应用：」与「小红书」拆成两行，导致字段值为空并误用默认模块。
 * 仅合并「平台/应用」标签行后无值、下一行短且无冒号」的情况。
 */
export function mergeOrphanLabelContinuationLines(text: string): string {
    const lines = text
        .split(/\r?\n/)
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
    const merged: string[] = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const isPlatformLabelOnly =
            /^\*?\s*平台\/应用\s*[:：]\s*$/i.test(line) || /^\*?\s*平台应用\s*[:：]\s*$/i.test(line);
        const next = lines[i + 1];
        if (isPlatformLabelOnly && next) {
            const nt = next.trim();
            if (nt.length > 0 && nt.length <= 48 && !/[：:]/.test(nt)) {
                merged.push(`${line.replace(/\s+$/, '')}${nt}`);
                i += 1;
                continue;
            }
        }
        merged.push(line);
    }
    return merged.join('\n');
}

export function parseIssueReport(text = ''): GuangdadaReport {
    const mergedText = mergeOrphanLabelContinuationLines(text.trim());
    const lines = mergedText
        .split(/\r?\n/)
        .map((item) => item.trim())
        .filter(Boolean);
    const report: GuangdadaReport = {
        rawText: mergedText,
        platformHint: detectPlatformHint(mergedText),
        sellerId: '',
        itemId: '',
        activityId: '',
        orderNo: '',
        businessIdBundle: '',
        issueDescription: '',
        requirementDetail: '',
        platformApplication: '',
        screenshotRefs: [],
        summary: '',
        missingFields: [],
    };

    const freeTextLines: string[] = [];

    for (const line of lines) {
        const normalizedFreeTextLine = stripBotMention(line);
        const parsedField = parseFieldLine(line);
        if (!parsedField) {
            if (normalizedFreeTextLine) {
                freeTextLines.push(normalizedFreeTextLine);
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

        if (labels.some((item) => isKnownField(item, FIELD_LABELS.requirementDetail))) {
            report.requirementDetail = value;
            continue;
        }

        if (labels.some((item) => isKnownField(item, FIELD_LABELS.platformApplication))) {
            report.platformApplication = value;
            continue;
        }

        if (labels.some((item) => isKnownField(item, FIELD_LABELS.screenshot))) {
            if (value) {
                report.screenshotRefs.push(value);
            }
            continue;
        }

        const supplementaryLabels = labels.filter((item) => isSupplementaryContextLabel(item));
        if (supplementaryLabels.length > 0 && value) {
            freeTextLines.push(
                supplementaryLabels.map((label) => `${label}：${value}`).join('\n'),
            );
            continue;
        }

        // Preserve unknown "文本：内容" lines as issue context instead of dropping them.
        if (normalizedFreeTextLine) {
            freeTextLines.push(normalizedFreeTextLine);
        }
    }

    if (freeTextLines.length > 0) {
        const supplementaryText = freeTextLines.join('\n').trim();
        report.issueDescription = report.issueDescription
            ? `${report.issueDescription}\n${supplementaryText}`.trim()
            : supplementaryText;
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
    const isTbgrAnalysis = context.platformHints.includes('tbgr');
    const tbgrTabAliases = [
        ...getRuleTypeTabAliases('tbgr属性报错'),
        ...getRuleTypeTabAliases('tbgr活动报名'),
    ];
    const rules = await prisma.rule.findMany({
        where: isTbgrAnalysis
            ? {
                  OR: [
                      { platform: 'tbgr' },
                      { tabType: { in: Array.from(new Set(tbgrTabAliases)) } },
                  ],
              }
            : {
                  NOT: {
                      OR: [
                          { platform: 'tbgr' },
                          { tabType: { in: Array.from(new Set(tbgrTabAliases)) } },
                      ],
                  },
              },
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
            tabType: normalizeRuleTypeTab(rule.tabType) || rule.tabType,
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
    matchedKnowledge: GuangdadaAnalysisResult['matchedKnowledge'];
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
    const directKnowledgeAnswer = buildDirectKnowledgeAnswer(input.matchedKnowledge);

    if (directKnowledgeAnswer) {
        lines.push(directKnowledgeAnswer);
        const priorityChecks = buildPriorityCheckItems({
            report: input.report,
            matchedKnowledge: input.matchedKnowledge,
            followUpChecklist: input.followUpChecklist,
        });
        if (priorityChecks.length > 0) {
            lines.push(`建议优先确认：${priorityChecks.join('；')}。`);
        }
    } else {
        lines.push('暂未命中可执行的知识库答案。');
        lines.push(
            buildNoExecutableKnowledgeJudgment({
                report: input.report,
                matchedKnowledge: input.matchedKnowledge,
                troubleshootingResult: input.troubleshootingResult,
            }),
        );
        lines.push(
            buildFurtherInfoSuggestion({
                report: input.report,
                missingRequiredInputs: input.missingRequiredInputs,
            }),
        );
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
        rawText: input.report.rawText,
        summary: input.summary,
        sellerId: input.report.sellerId,
        itemId: input.report.itemId,
        activityId: input.report.activityId,
        orderNo: input.report.orderNo,
        issueDescription: input.report.issueDescription,
        requirementDetail: input.report.requirementDetail,
        screenshotRefs: input.report.screenshotRefs,
        troubleshootingResult: input.answer,
        followUpChecklist: input.followUpChecklist,
    }) as {
        mode: T;
        title: string;
        description: string;
        suggestedAction: string;
    };
}

export function buildGuangdadaPingCodeDraftFromRawText<T extends 'issue' | 'requirement'>(
    rawText: string,
    registerMode: T,
    screenshotRefs: string[] = [],
) {
    const report = parseIssueReport(rawText);
    report.screenshotRefs = Array.from(new Set([...(report.screenshotRefs || []), ...screenshotRefs.filter(Boolean)]));
    return buildGuangdadaPingCodeDraftTemplate({
        registerMode,
        rawText: report.rawText,
        summary: report.summary,
        sellerId: report.sellerId,
        itemId: report.itemId,
        activityId: report.activityId,
        orderNo: report.orderNo,
        issueDescription: report.issueDescription,
        requirementDetail: report.requirementDetail,
        screenshotRefs: report.screenshotRefs,
        troubleshootingResult: '',
        followUpChecklist: [],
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

    /** 勿用 `/` 分割：`平台/应用` 等标签含斜杠，拆开会无法匹配 FIELD_LABELS */
    const labels = plainMatch[1]
        .split(/[、,，]/)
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
    const normalizedLabel = normalizeFieldLabel(label);
    return aliases.some((alias) => normalizeFieldLabel(alias) === normalizedLabel);
}

function isSupplementaryContextLabel(label: string) {
    return isKnownField(label, SUPPLEMENTARY_CONTEXT_LABELS);
}

function normalizeFieldLabel(label: string) {
    return normalizeText(label).replace(/\d+$/, '');
}

function appendIssueDescription(current: string, next: string) {
    const cleanedNext = stripBotMention(next).trim();
    if (!cleanedNext) {
        return current;
    }
    if (!current) {
        return cleanedNext;
    }
    if (normalizeText(current).includes(normalizeText(cleanedNext))) {
        return current;
    }
    return `${current}\n${cleanedNext}`.trim();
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
    tabType: string;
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
        `${input.platform}\n${input.tabType}\n${input.module}\n${input.functionName}\n${input.remark}\n${input.sopContent}\n${input.cause}\n${input.failureReason}\n${input.solution}\n${input.commands ?? ''}\n${input.links ?? ''}`,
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
    const functionNameBonus = matchFunctionNameBonus(
        input.searchableText,
        input.functionName,
        `${titleText}${supportText}`,
    );
    const strongIssueMatch =
        failureMessageBonus >= 0.4 ||
        functionNameBonus >= 0.18 ||
        (failureMessageBonus >= 0.28 && baseConfidence >= 0.5) ||
        (baseConfidence >= 0.72 && exactPhraseBonus >= 0.12);

    let confidence = Number(
        Math.min(
            0.99,
            baseConfidence +
                categoryBonus +
                functionBonus +
                platformBonus +
                exactPhraseBonus +
                failureMessageBonus +
                functionNameBonus,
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
        tabType: input.tabType,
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
    const hasMainImageBatchSignal =
        normalized.includes(normalizeText('批量换主图')) ||
        normalized.includes(normalizeText('批量替换主图')) ||
        normalized.includes(normalizeText('替换主图')) ||
        normalized.includes(normalizeText('换主图'));
    const hasDetailBatchSignal =
        normalized.includes(normalizeText('批量处理详情图')) ||
        normalized.includes(normalizeText('详情图替换')) ||
        normalized.includes(normalizeText('替换详情图')) ||
        normalized.includes(normalizeText('指定详情图')) ||
        normalized.includes(normalizeText('指定图片')) ||
        normalized.includes(normalizeText('目标图片')) ||
        normalized.includes(normalizeText('详情页')) ||
        normalized.includes(normalizeText('未找到指定的目标图片'));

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

    if (
        hasMainImageBatchSignal ||
        (
            functionScenario === '批量修改' &&
            issueCategory === '图片、主图、海报、SKU 结构问题' &&
            normalized.includes(normalizeText('主图'))
        )
    ) {
        terms.add('批量换主图');
        terms.add('main-img');
        terms.add('替换主图');
        terms.add('平台审核通过，待展示');
        terms.add('3～4 个小时审核时间');
        terms.add('待展示');
        terms.add('start_at');
    }

    if (
        (functionScenario === '批量修改' &&
            (issueCategory === '图片、主图、海报、SKU 结构问题' || hasDetailBatchSignal)) ||
        hasDetailBatchSignal
    ) {
        terms.add('target_image');
        terms.add('origin_image');
        terms.add('replace_image');
        terms.add('change_of_images');
        terms.add('detail-batch');
        terms.add('custom-templet');
        terms.add('批量处理详情图');
        terms.add('未找到指定的目标图片');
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
    const hasBatchMainImageSignal =
        normalizedIssue.includes(normalizeText('批量换主图')) ||
        normalizedIssue.includes(normalizeText('批量替换主图')) ||
        normalizedIssue.includes(normalizeText('替换主图')) ||
        normalizedIssue.includes(normalizeText('换主图'));
    const hasAuditApprovedButPendingDisplaySignal =
        normalizedIssue.includes(normalizeText('审核通过')) ||
        normalizedIssue.includes(normalizeText('审核记录')) ||
        normalizedIssue.includes(normalizeText('没生效')) ||
        normalizedIssue.includes(normalizeText('未生效'));
    const hasMainImageDisplayDelaySignal =
        normalizedContext.includes(normalizeText('平台审核通过，待展示')) ||
        normalizedContext.includes(normalizeText('到了定时时间再展示')) ||
        normalizedContext.includes(normalizeText('创建的时候就会发起平台审核')) ||
        normalizedContext.includes(normalizeText('需要平台 3～4 个小时审核时间')) ||
        normalizedContext.includes(normalizeText('3～4个小时审核时间')) ||
        normalizedContext.includes(normalizeText('需要平台34个小时审核时间')) ||
        normalizedContext.includes('start_at');
    const hasDetailBatchSignal =
        normalizedIssue.includes(normalizeText('详情图')) ||
        normalizedIssue.includes(normalizeText('指定详情图')) ||
        normalizedIssue.includes(normalizeText('指定图片')) ||
        normalizedIssue.includes(normalizeText('目标图片')) ||
        normalizedIssue.includes(normalizeText('未找到指定的目标图片')) ||
        normalizedIssue.includes(normalizeText('图片地址')) ||
        normalizedIssue.includes(normalizeText('看详情是有一样的图')) ||
        normalizedContext.includes(normalizeText('批量处理详情图')) ||
        normalizedContext.includes('detail-batch') ||
        normalizedContext.includes('detailbatch') ||
        normalizedContext.includes('custom-templet') ||
        normalizedContext.includes('customtemplet');
    const hasDetailBatchFieldSignal =
        normalizedContext.includes('target_image') ||
        normalizedContext.includes('targetimage') ||
        normalizedContext.includes('origin_image') ||
        normalizedContext.includes('originimage') ||
        normalizedContext.includes('replace_image') ||
        normalizedContext.includes('replaceimage') ||
        normalizedContext.includes('change_of_images') ||
        normalizedContext.includes('changeofimages');

    if (
        input.functionScenario === '批量修改' &&
        hasDetailBatchSignal &&
        hasDetailBatchFieldSignal
    ) {
        return [
            '从现有代码看，这次更像是“批量处理详情图 -> 指定图片替换”链路里，没有在商品当前详情图记录中匹配到指定的目标图；它不一定代表页面上肉眼看不到同图，更常见的是当前详情图里的实际图片地址、素材记录或同步后的原图记录，和这次选择的指定图片不是同一条。',
            '建议先在失败详情里对照“指定的详情图”和“详情图”列，重点确认当前商品现场的 origin_image 是否真的包含这张图；如果只是视觉上相同，但图片地址或素材记录不同，系统仍会判定未命中。优先从当前商品详情图里重新选择指定图片再重试；如果详情图列为空、加载异常，或页面提示素材审核中，再继续排查原详情图同步和素材状态。',
        ];
    }

    if (hasBatchMainImageSignal && hasAuditApprovedButPendingDisplaySignal && hasMainImageDisplayDelaySignal) {
        return [
            '从现有代码看，这类“审核记录已经通过，但主图还没生效”的情况，更像是平台已经审核通过、但仍处于待展示或待正式生效阶段，并不一定是替换失败。',
            '代码里有两处明显线索：一处是京东批量换主图首页直接提示“提交替换主图任务后，需要平台 3～4 个小时审核时间”；另一处是记录页会把未到展示时间的状态显示成“平台审核通过，待展示”。建议先到换主图记录里核对当前任务是不是仍显示“待展示”，以及是否设置了定时展示时间；如果是立即替换模式，先等待平台展示生效，再观察是否恢复。如超过这个时间仍没生效，再结束任务后重建，或去后台手动替换继续排查。',
        ];
    }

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

function rankCodebaseSnippets(input: {
    snippets: GuangdadaCodebaseSnippet[];
    issueDescription: string;
    functionScenario: GuangdadaFunctionScenario;
    issueCategory: GuangdadaIssueCategory;
}) {
    const normalizedIssue = normalizeText(input.issueDescription);
    const hasMainImageSignal =
        normalizedIssue.includes(normalizeText('批量换主图')) ||
        normalizedIssue.includes(normalizeText('批量替换主图')) ||
        normalizedIssue.includes(normalizeText('替换主图')) ||
        normalizedIssue.includes(normalizeText('换主图')) ||
        normalizedIssue.includes(normalizeText('主图'));
    const hasApprovedButNotEffectiveSignal =
        normalizedIssue.includes(normalizeText('审核通过')) ||
        normalizedIssue.includes(normalizeText('审核记录')) ||
        normalizedIssue.includes(normalizeText('没生效')) ||
        normalizedIssue.includes(normalizeText('未生效'));

    return [...input.snippets].sort((left, right) => {
        const scoreDiff =
            scoreCodebaseSnippet({
                snippet: right,
                functionScenario: input.functionScenario,
                issueCategory: input.issueCategory,
                hasMainImageSignal,
                hasApprovedButNotEffectiveSignal,
            }) -
            scoreCodebaseSnippet({
                snippet: left,
                functionScenario: input.functionScenario,
                issueCategory: input.issueCategory,
                hasMainImageSignal,
                hasApprovedButNotEffectiveSignal,
            });
        if (scoreDiff !== 0) {
            return scoreDiff;
        }
        return formatCodebaseSnippetLabel(left).localeCompare(formatCodebaseSnippetLabel(right));
    });
}

function scoreCodebaseSnippet(input: {
    snippet: GuangdadaCodebaseSnippet;
    functionScenario: GuangdadaFunctionScenario;
    issueCategory: GuangdadaIssueCategory;
    hasMainImageSignal: boolean;
    hasApprovedButNotEffectiveSignal: boolean;
}) {
    const label = normalizeText(formatCodebaseSnippetLabel(input.snippet));
    const content = normalizeText(input.snippet.lines.join('\n'));
    let score = 0;

    if (
        input.functionScenario === '批量修改' &&
        input.issueCategory === '图片、主图、海报、SKU 结构问题'
    ) {
        score += 15;
    }

    if (input.hasMainImageSignal) {
        if (label.includes('mainimg')) {
            score += 50;
        }
        if (label.includes('recordvue')) {
            score += 25;
        }
        if (label.includes('indexvue')) {
            score += 20;
        }
        if (content.includes(normalizeText('批量换主图'))) {
            score += 18;
        }
        if (content.includes(normalizeText('替换主图'))) {
            score += 18;
        }
    }

    if (input.hasApprovedButNotEffectiveSignal) {
        if (content.includes(normalizeText('平台审核通过，待展示'))) {
            score += 90;
        }
        if (content.includes(normalizeText('到了定时时间再展示'))) {
            score += 70;
        }
        if (
            content.includes(normalizeText('需要平台 3～4 个小时审核时间')) ||
            content.includes(normalizeText('3～4个小时审核时间'))
        ) {
            score += 70;
        }
        if (content.includes(normalizeText('创建的时候就会发起平台审核'))) {
            score += 55;
        }
        if (content.includes('start_at')) {
            score += 20;
        }
    }

    if (label.includes('constants') || label.includes('routes')) {
        score -= 12;
    }

    return score;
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
        复制商品: ['复制商品', '一键上货', '搬家', '复制宝贝', '授权复制', '克隆', '裂变'],
        克隆商品: ['克隆商品', '商品克隆', '克隆', '裂变', '裂变商品', '复制'],
        批量修改: ['批量修改', 'excel导入', '表格导入', '改价格', '改库存', '改阶梯库存', '批量换主图', '替换主图', '换主图'],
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

function matchFunctionNameBonus(searchableText: string, functionName: string, candidateText: string) {
    const normalizedSearchableText = normalizeText(searchableText);
    const normalizedFunctionName = normalizeText(functionName);

    if (!normalizedSearchableText || !normalizedFunctionName || !candidateText.includes(normalizedFunctionName)) {
        return 0;
    }

    if (
        normalizedSearchableText.includes(normalizedFunctionName) ||
        normalizedFunctionName.includes(normalizedSearchableText)
    ) {
        return 0.22;
    }

    const phraseHits = extractChinesePhrases(functionName)
        .map((item) => normalizeText(item))
        .filter((item) => item.length >= 2 && normalizedSearchableText.includes(item) && candidateText.includes(item))
        .length;

    if (phraseHits >= 2) {
        return 0.18;
    }
    if (phraseHits >= 1) {
        return 0.1;
    }

    return 0;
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
        { platform: 'tbgr', aliases: ['tbgr'] },
        { platform: '淘宝', aliases: ['淘宝', 'taobao'] },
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

    const uniqueMatched = Array.from(new Set(matched));

    if (uniqueMatched.includes('tbgr')) {
        return uniqueMatched.filter((item) => item !== '淘宝' && item !== '天猫');
    }

    return uniqueMatched;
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
            aliases: [
                '批量修改',
                '批量换主图',
                '批量替换主图',
                '替换主图',
                '换主图',
                'excel导入',
                '表格导入',
                '导入',
                '改价格',
                '改库存',
                '改阶梯库存',
                '批量处理详情图',
                '详情图替换',
                '替换详情图',
                '指定详情图',
                '指定图片',
                '目标图片',
                '详情页第一张图',
                '详情页最后一张图',
            ],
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
