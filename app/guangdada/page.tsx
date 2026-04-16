'use client';

import { useState, type ClipboardEvent } from 'react';

type FunctionScenario =
    | '复制商品'
    | '克隆商品'
    | '批量修改'
    | '主图图标/主图打标'
    | '商品管理'
    | '海报投放'
    | '未识别功能场景';

type IssueCategory =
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

type PlatformOption =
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

type GuangdadaResponse = {
    success: boolean;
    data?: {
        platformHint: string;
        functionScenario: FunctionScenario;
        issueCategory: IssueCategory;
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
        matchedScenarios: Array<{
            id: string;
            code: string;
            title: string;
            platform: string;
            module: string;
            confidence: number;
            sourceType: 'problem_scenario' | 'rule';
            sourceLabel: string;
        }>;
    };
    error?: string;
};

type PingCodeDraftResponse = {
    success: boolean;
    data?: {
        status: 'preview' | 'success' | 'failed';
        mode: 'issue' | 'requirement';
        endpoint: string;
        missing?: string[];
        authMode?: string;
        payload?: unknown;
        data?: unknown;
        error?: string;
    };
    error?: string;
};

type PastedImagePreview = {
    id: string;
    src: string;
    name: string;
};

const FUNCTION_SCENARIO_OPTIONS: FunctionScenario[] = [
    '复制商品',
    '克隆商品',
    '批量修改',
    '主图图标/主图打标',
    '商品管理',
    '海报投放',
    '未识别功能场景',
];

const ISSUE_CATEGORY_OPTIONS: IssueCategory[] = [
    '失败报错类',
    '操作后效果不对',
    '平台规则或业务规则限制',
    '图片、主图、海报、SKU 结构问题',
    '链接、插件、登录、授权问题',
    '价格、库存、活动与投放类',
    '订购、权益、点数与版本规则',
    '功能差异与数量限制',
    '快捷答复或路径说明',
    '未知或混合问题',
];

const PLATFORM_OPTIONS: PlatformOption[] = [
    '淘宝',
    '天猫',
    '抖音',
    '京东',
    '小红书',
    '京东微应用',
    '微信小店',
    '拼多多',
    '快手',
    '多店铺',
    '多平台',
    '有赞',
];

export default function GuangdadaPage() {
    const [text, setText] = useState('');
    const [pastedImages, setPastedImages] = useState<PastedImagePreview[]>([]);
    const [loading, setLoading] = useState(false);
    const [correctionLoading, setCorrectionLoading] = useState(false);
    const [result, setResult] = useState<GuangdadaResponse | null>(null);
    const [pingcodeResult, setPingcodeResult] = useState<PingCodeDraftResponse | null>(null);
    const [pingcodeLoading, setPingcodeLoading] = useState(false);
    const [selectedPingCodeMode, setSelectedPingCodeMode] = useState<'issue' | 'requirement' | null>(
        null,
    );
    const [selectedPlatform, setSelectedPlatform] = useState<PlatformOption | null>(null);
    const [selectedFunctionScenario, setSelectedFunctionScenario] = useState<FunctionScenario | null>(null);
    const [selectedIssueCategory, setSelectedIssueCategory] = useState<IssueCategory | null>(null);

    const handlePaste = async (event: ClipboardEvent<HTMLTextAreaElement>) => {
        const html = event.clipboardData.getData('text/html');
        const plainText = event.clipboardData.getData('text/plain');
        const fileItems = Array.from(event.clipboardData.items).filter((item) =>
            item.type.startsWith('image/'),
        );

        if (!html && fileItems.length === 0) {
            return;
        }

        event.preventDefault();
        const filePreviews = await extractPastedImagePreviews(fileItems);
        const htmlPreviews = extractHtmlImagePreviews(html);
        const previews = filePreviews.length > 0 ? filePreviews : htmlPreviews;
        setPastedImages(previews);

        const normalized = normalizeClipboardPayload({
            html,
            plainText,
            imageCount: previews.length,
        });

        if (!normalized) {
            setText('');
            return;
        }

        setText(normalized);
    };

    const requestAnalysis = async (taxonomyOverrides?: {
        platformHint?: PlatformOption;
        functionScenario?: FunctionScenario;
        issueCategory?: IssueCategory;
    }) => {
        if (!text.trim()) {
            alert('请先粘贴钉钉问题内容');
            return;
        }

        const isCorrection = Boolean(taxonomyOverrides);

        if (isCorrection) {
            setCorrectionLoading(true);
        } else {
            setLoading(true);
            setResult(null);
            setSelectedFunctionScenario(null);
            setSelectedIssueCategory(null);
        }
        setPingcodeResult(null);
        setSelectedPingCodeMode(null);
        try {
            const mergedOverrides = {
                platformHint: selectedPlatform ?? undefined,
                functionScenario: taxonomyOverrides?.functionScenario,
                issueCategory: taxonomyOverrides?.issueCategory,
            };
            const hasOverrides = Boolean(
                mergedOverrides.platformHint ||
                    mergedOverrides.functionScenario ||
                    mergedOverrides.issueCategory,
            );
            const response = await fetch('/api/guangdada/analyze', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    text,
                    manualOwner: { name: '沐汐', userId: 'muxi_staff_id' },
                    taxonomyOverrides: hasOverrides ? mergedOverrides : undefined,
                }),
            });
            const data = (await response.json()) as GuangdadaResponse;
            setResult(data);
            if (data.success && data.data) {
                setSelectedFunctionScenario(data.data.functionScenario);
                setSelectedIssueCategory(data.data.issueCategory);
            }
        } catch (error) {
            setResult({ success: false, error: String(error) });
        } finally {
            if (isCorrection) {
                setCorrectionLoading(false);
            } else {
                setLoading(false);
            }
        }
    };

    const handleAnalyze = async () => {
        await requestAnalysis();
    };

    const handleApplyTaxonomyCorrection = async () => {
        if (!selectedFunctionScenario || !selectedIssueCategory) {
            return;
        }

        await requestAnalysis({
            functionScenario: selectedFunctionScenario,
            issueCategory: selectedIssueCategory,
        });
    };

    const handlePingCode = async (mode: 'issue' | 'requirement', create = true) => {
        if (!result?.success || !result.data) {
            return;
        }

        const draft = result.data.pingcodeDrafts[mode];
        setSelectedPingCodeMode(mode);

        setPingcodeLoading(true);
        setPingcodeResult(null);
        try {
            const response = await fetch('/api/guangdada/pingcode', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ...draft,
                    create,
                }),
            });
            const data = (await response.json()) as PingCodeDraftResponse;
            setPingcodeResult(data);
        } catch (error) {
            setPingcodeResult({ success: false, error: String(error) });
        } finally {
            setPingcodeLoading(false);
        }
    };

    const resultData = result?.success ? result.data : undefined;
    const hasManualTaxonomyChanges = Boolean(
        resultData &&
            ((selectedPlatform !== null && selectedPlatform !== resultData.platformHint) ||
                (selectedFunctionScenario !== null &&
                    selectedFunctionScenario !== resultData.functionScenario) ||
                (selectedIssueCategory !== null &&
                    selectedIssueCategory !== resultData.issueCategory)),
    );
    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">逛答答</h1>
                <p className="mt-1 text-slate-600">
                    粘贴钉钉群问题原文，按 `guangdada-analysis` skill 协议完成问题分类、必要输入检查、知识库匹配和话术生成。
                </p>
                <p className="mt-2 text-sm text-slate-500">
                    支持直接粘贴钉钉图文消息，系统会自动清洗富文本并识别截图占位。
                </p>
                <p className="mt-1 text-xs text-slate-400">
                    当前分析协议来源：`.cursor/skills/guangdada-analysis`
                </p>
            </div>

            <section className="card p-6">
                <div className="mb-4">
                    <p className="mb-2 text-xs font-medium text-slate-500">可选平台</p>
                    <div className="flex flex-wrap gap-2">
                        <button
                            type="button"
                            onClick={() => setSelectedPlatform(null)}
                            className={buildChoiceButtonClass(selectedPlatform === null)}
                        >
                            自动识别
                        </button>
                        {PLATFORM_OPTIONS.map((option) => (
                            <button
                                key={option}
                                type="button"
                                onClick={() => setSelectedPlatform(option)}
                                className={buildChoiceButtonClass(selectedPlatform === option)}
                            >
                                {option}
                            </button>
                        ))}
                    </div>
                </div>

                <textarea
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                    onPaste={handlePaste}
                    rows={10}
                    className="input-base mb-4 min-h-[240px]"
                    placeholder="粘贴钉钉群问题原文，支持直接复制钉钉图文消息..."
                />

                {pastedImages.length > 0 && (
                    <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                        <div className="mb-3 flex items-center justify-between gap-3">
                            <p className="text-sm font-medium text-slate-700">已粘贴截图预览</p>
                            <button
                                type="button"
                                onClick={() => setPastedImages([])}
                                className="text-sm text-slate-500 hover:text-slate-700"
                            >
                                清空预览
                            </button>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            {pastedImages.map((image) => (
                                <div
                                    key={image.id}
                                    className="overflow-hidden rounded-lg border border-slate-200 bg-white"
                                >
                                    <img
                                        src={image.src}
                                        alt={image.name}
                                        className="h-40 w-full bg-slate-100 object-contain"
                                    />
                                    <div className="border-t border-slate-200 px-3 py-2 text-xs text-slate-500">
                                        {image.name}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                <button
                    type="button"
                    onClick={handleAnalyze}
                    disabled={loading}
                    className="btn-primary disabled:opacity-50"
                >
                    {loading ? '分析中...' : '开始分析'}
                </button>
            </section>

            {result && !result.success && (
                <section className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">
                    {result.error}
                </section>
            )}

            {result?.success && result.data && (
                <>
                    <section className="card p-6">
                        <h2 className="mb-3 font-semibold text-slate-900">问题分析结果</h2>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
            <p className="text-sm font-semibold text-emerald-800">可直接处理结果</p>
            {result.data.matchedKnowledge && (
                <p className="mt-2 text-xs text-emerald-700">
                    当前命中知识平台：{result.data.matchedKnowledge.platform}
                    {result.data.matchedKnowledge.platformMatched
                        ? ''
                        : '，当前问题平台未直接匹配到，已按问题情况相近的知识给出处理建议'}
                </p>
            )}
            <div className="mt-2 text-sm leading-7 text-slate-800 whitespace-pre-wrap break-words">
                {result.data.troubleshootingResult}
            </div>
        </div>
                        <details className="mt-4 rounded-xl border border-slate-200 bg-slate-50">
                            <summary className="cursor-pointer list-none px-4 py-4">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                        <p className="text-sm font-semibold text-slate-900">查看分析依据与命中知识</p>
                                        <p className="mt-1 text-xs text-slate-500">
                                            {result.data.matchedKnowledge
                                                ? `已命中：${result.data.matchedKnowledge.title}`
                                                : '当前未命中高置信度知识，可展开查看分类与判断依据'}
                                        </p>
                                    </div>
                                    <span className="text-xs text-slate-400">点击展开</span>
                                </div>
                            </summary>
                            <div className="border-t border-slate-200 px-4 py-4">
                                <div className="space-y-2 text-sm text-slate-700">
                                    <p>平台判断：{result.data.platformHint}</p>
                                    <p>功能场景：{result.data.functionScenario}</p>
                                    <p>问题分类：{result.data.issueCategory}</p>
                                    <p>
                                        必要输入检查：
                                        {result.data.requiredInputStatus === 'complete'
                                            ? 'complete'
                                            : `incomplete（缺少 ${result.data.missingRequiredInputs.join('、')}）`}
                                    </p>
                                    <p>
                                        知识库支撑：
                                        {result.data.matchedKnowledge
                                            ? '已命中高置信度知识'
                                            : result.data.knowledgeSupport.join('；')}
                                    </p>
                                    <p>
                                        提单意图：
                                        {result.data.registerMode === 'issue'
                                            ? '登记问题'
                                            : result.data.registerMode === 'requirement'
                                              ? '转需求'
                                              : '无'}
                                    </p>
                                </div>
                                {result.data.matchedKnowledge && (
                                    <div className="mt-4 rounded-xl border border-slate-200 bg-white">
                                        <div className="border-b border-slate-200 px-4 py-4">
                                            <h3 className="text-lg font-semibold text-slate-900">
                                                {result.data.matchedKnowledge.title}
                                            </h3>
                                            <div className="mt-3 flex flex-wrap gap-2 text-sm text-slate-600">
                                                <span className="rounded-full bg-indigo-100 px-3 py-1 font-medium text-indigo-700">
                                                    {result.data.matchedKnowledge.module}
                                                </span>
                                                <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700">
                                                    {result.data.matchedKnowledge.platform}
                                                </span>
                                                <span>功能：{result.data.matchedKnowledge.functionName || '未标注'}</span>
                                            </div>
                                        </div>
                                        <div className="px-4 py-4 text-sm leading-8 text-slate-800">
                                            <ul className="list-disc space-y-1 pl-5">
                                                <li>
                                                    <span className="font-medium text-slate-900">平台：</span>
                                                    {result.data.matchedKnowledge.platform}
                                                </li>
                                                <li>
                                                    <span className="font-medium text-slate-900">功能：</span>
                                                    {result.data.matchedKnowledge.functionName || '未标注'}
                                                </li>
                                                {result.data.matchedKnowledge.failureMessage && (
                                                    <li>
                                                        <span className="font-medium text-slate-900">失败报错：</span>
                                                        <div className="mt-1 whitespace-pre-wrap break-words">
                                                            {formatKnowledgeDisplayText(
                                                                result.data.matchedKnowledge.failureMessage,
                                                            )}
                                                        </div>
                                                    </li>
                                                )}
                                                {result.data.matchedKnowledge.reason && (
                                                    <li>
                                                        <span className="font-medium text-slate-900">失败原因：</span>
                                                        <div className="mt-1 whitespace-pre-wrap break-words">
                                                            {formatKnowledgeDisplayText(
                                                                result.data.matchedKnowledge.reason,
                                                            )}
                                                        </div>
                                                    </li>
                                                )}
                                                {result.data.matchedKnowledge.solution && (
                                                    <li className="break-words">
                                                        <span className="font-medium text-slate-900">解决方式：</span>
                                                        <div className="mt-1 whitespace-pre-wrap break-words">
                                                            {formatKnowledgeDisplayText(
                                                                result.data.matchedKnowledge.solution,
                                                            )}
                                                        </div>
                                                    </li>
                                                )}
                                            </ul>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </details>
                        <details className="mt-4 rounded-xl border border-slate-200 bg-slate-50">
                            <summary className="cursor-pointer list-none px-4 py-4">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                        <h3 className="text-sm font-semibold text-slate-900">
                                            人工纠偏
                                            {hasManualTaxonomyChanges ? '（已修改待重算）' : '（不常用）'}
                                        </h3>
                                        <p className="mt-1 text-xs text-slate-500">
                                            大部分场景不需要手动调整；只有系统把平台、功能场景或问题分类判断偏了，再展开修正。
                                        </p>
                                    </div>
                                    <span className="text-xs text-slate-400">点击展开</span>
                                </div>
                            </summary>
                            <div className="border-t border-slate-200 px-4 py-4">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex flex-wrap gap-2">
                                        <button
                                            type="button"
                                            onClick={handleApplyTaxonomyCorrection}
                                            disabled={!hasManualTaxonomyChanges || correctionLoading}
                                            className="rounded-lg border border-slate-900 px-3 py-2 text-sm font-medium text-slate-900 hover:bg-slate-900 hover:text-white disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                                        >
                                            {correctionLoading ? '重算中...' : '按修正结果重算'}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleAnalyze}
                                            disabled={loading || correctionLoading}
                                            className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
                                        >
                                            恢复系统判断
                                        </button>
                                    </div>
                                </div>

                                <div className="mt-4 space-y-4">
                                    <div>
                                        <p className="mb-2 text-xs font-medium text-slate-500">功能场景</p>
                                        <div className="flex flex-wrap gap-2">
                                            {FUNCTION_SCENARIO_OPTIONS.map((option) => (
                                                <button
                                                    key={option}
                                                    type="button"
                                                    onClick={() => setSelectedFunctionScenario(option)}
                                                    className={buildChoiceButtonClass(
                                                        selectedFunctionScenario === option,
                                                    )}
                                                >
                                                    {option}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div>
                                        <p className="mb-2 text-xs font-medium text-slate-500">问题分类</p>
                                        <div className="flex flex-wrap gap-2">
                                            {ISSUE_CATEGORY_OPTIONS.map((option) => (
                                                <button
                                                    key={option}
                                                    type="button"
                                                    onClick={() => setSelectedIssueCategory(option)}
                                                    className={buildChoiceButtonClass(
                                                        selectedIssueCategory === option,
                                                    )}
                                                >
                                                    {option}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </details>
                        <div className="mt-4 flex flex-wrap items-center gap-3">
                            <button
                                type="button"
                                onClick={() => handlePingCode('issue', true)}
                                disabled={pingcodeLoading}
                                className="btn-primary disabled:opacity-50"
                            >
                                {pingcodeLoading && selectedPingCodeMode === 'issue'
                                    ? '登记中...'
                                    : '登记问题'}
                            </button>
                            <button
                                type="button"
                                onClick={() => handlePingCode('requirement', true)}
                                disabled={pingcodeLoading}
                                className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                                {pingcodeLoading && selectedPingCodeMode === 'requirement'
                                    ? '转需求中...'
                                    : '转需求'}
                            </button>
                            <span className="text-xs text-slate-500">
                                分析完成后可直接创建 PingCode 单，不再依赖自动识别的提单意图。
                            </span>
                        </div>

                        {pingcodeResult && !pingcodeResult.success && (
                            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                                {pingcodeResult.error || 'PingCode 处理失败'}
                            </div>
                        )}

                        {pingcodeResult?.success && pingcodeResult.data && (
                            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                                <p>处理结果：{pingcodeResult.data.status}</p>
                                <p>
                                    当前动作：
                                    {pingcodeResult.data.mode === 'issue' ? '登记问题' : '转需求'}
                                </p>
                                <p>接口地址：{pingcodeResult.data.endpoint}</p>
                                {pingcodeResult.data.authMode && (
                                    <p>鉴权方式：{pingcodeResult.data.authMode}</p>
                                )}
                                {Array.isArray(pingcodeResult.data.missing) &&
                                    pingcodeResult.data.missing.length > 0 && (
                                        <p>缺少配置：{pingcodeResult.data.missing.join('、')}</p>
                                    )}
                            </div>
                        )}
                    </section>

                    <section className="card p-6">
                        <details>
                            <summary className="cursor-pointer list-none text-sm font-semibold text-slate-700">
                                参考知识
                                <span className="ml-2 text-xs font-normal text-slate-500">
                                    {result.data.matchedScenarios.length > 0
                                        ? `已匹配 ${result.data.matchedScenarios.length} 条`
                                        : '未匹配到相关知识'}
                                </span>
                            </summary>
                            <div className="mt-4">
                                {result.data.matchedScenarios.length === 0 ? (
                                    <p className="text-sm text-slate-500">当前未匹配到相关知识。</p>
                                ) : (
                                    <div className="space-y-3">
                                        {result.data.matchedScenarios.map((item) => (
                                            <div
                                                key={item.id}
                                                className="rounded-lg border border-slate-200 bg-slate-50 p-4"
                                            >
                                                <p className="font-medium text-slate-900">
                                                    {item.title}
                                                    <span className="ml-2 text-sm font-normal text-slate-500">
                                                        （{item.code}）
                                                    </span>
                                                </p>
                                                <p className="mt-1 text-sm text-slate-600">
                                                    {item.sourceLabel} / {item.platform} / {item.module} / 匹配度 {item.confidence}
                                                </p>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </details>
                    </section>

                </>
            )}
        </div>
    );
}

function buildChoiceButtonClass(selected: boolean) {
    return selected
        ? 'rounded-full border border-slate-900 bg-slate-900 px-3 py-1.5 text-sm font-medium text-white'
        : 'rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-50';
}

function formatKnowledgeDisplayText(text: string) {
    return text
        .replace(/\s*-\s*(失败原因[:：])/g, '\n$1')
        .replace(/\s*-\s*(解决方式[:：])/g, '\n$1')
        .replace(/\s*-\s*(处理方式[:：])/g, '\n$1')
        .replace(/\s*-\s*(这个情况是因为[:：])/g, '\n$1')
        .replace(/\n{2,}/g, '\n')
        .trim();
}

function normalizeClipboardPayload(input: {
    html: string;
    plainText: string;
    imageCount: number;
}) {
    const richText = input.html ? htmlToStructuredText(input.html) : input.plainText;
    const fallbackText = cleanupClipboardText(input.plainText);
    const baseText = cleanupClipboardText(richText || fallbackText);

    if (!baseText && input.imageCount === 0) {
        return '';
    }

    const hasScreenshotLine = /(?:问题截图|截图|图片)\s*[:：]/.test(baseText);
    const imageHint = buildImageHint(input.imageCount);

    if (!imageHint || hasScreenshotLine) {
        return baseText;
    }

    return [baseText, `问题截图：${imageHint}`].filter(Boolean).join('\n');
}

async function extractPastedImagePreviews(items: DataTransferItem[]) {
    const previews = await Promise.all(
        items.map(async (item, index) => {
            const file = item.getAsFile();
            if (!file) {
                return null;
            }

            return {
                id: `${file.name || 'clipboard-image'}-${index}-${file.lastModified || Date.now()}`,
                src: await readFileAsDataUrl(file),
                name: file.name || `截图${index + 1}`,
            } satisfies PastedImagePreview;
        }),
    );

    return previews.filter((item): item is PastedImagePreview => Boolean(item));
}

function extractHtmlImagePreviews(html: string) {
    if (typeof window === 'undefined' || !html.trim()) {
        return [] as PastedImagePreview[];
    }

    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const images = Array.from(doc.querySelectorAll('img'));

    return images
        .map((image, index) => {
            const src = image.getAttribute('src')?.trim() || '';
            if (!src) {
                return null;
            }

            return {
                id: `html-image-${index}-${src.slice(0, 32)}`,
                src,
                name: image.getAttribute('alt')?.trim() || `截图${index + 1}`,
            } satisfies PastedImagePreview;
        })
        .filter((item): item is PastedImagePreview => Boolean(item));
}

function readFileAsDataUrl(file: File) {
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

function htmlToStructuredText(html: string) {
    if (typeof window === 'undefined' || !html.trim()) {
        return '';
    }

    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const lines: string[] = [];
    let inlineBuffer = '';
    let htmlImageCount = 0;

    const flushInline = () => {
        const text = cleanupClipboardText(inlineBuffer);
        if (text) {
            lines.push(text);
        }
        inlineBuffer = '';
    };

    const walk = (node: Node) => {
        if (node.nodeType === Node.TEXT_NODE) {
            inlineBuffer += node.textContent || '';
            return;
        }

        if (!(node instanceof HTMLElement)) {
            return;
        }

        const tag = node.tagName.toLowerCase();

        if (tag === 'br') {
            flushInline();
            return;
        }

        if (tag === 'img') {
            htmlImageCount += 1;
            flushInline();
            lines.push(`问题截图：已粘贴图片${htmlImageCount}`);
            return;
        }

        const isBlock = /^(div|p|li|tr|table|section|article|header|footer|blockquote|ul|ol|h[1-6])$/.test(
            tag,
        );

        if (isBlock) {
            flushInline();
        }

        Array.from(node.childNodes).forEach(walk);

        if (isBlock) {
            flushInline();
        }
    };

    Array.from(doc.body.childNodes).forEach(walk);
    flushInline();

    if (htmlImageCount > 0 && !lines.some((line) => /(?:问题截图|截图|图片)\s*[:：]/.test(line))) {
        lines.push(`问题截图：已粘贴图片（${htmlImageCount}张）`);
    }

    return lines.join('\n');
}

function cleanupClipboardText(text: string) {
    return text
        .replace(/\u00a0/g, ' ')
        .replace(/\u200b/g, '')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .split('\n')
        .map((line) =>
            line
                .replace(/\t+/g, ' ')
                .replace(/[ ]{2,}/g, ' ')
                .trim(),
        )
        .filter(Boolean)
        .join('\n');
}

function buildImageHint(imageCount: number) {
    if (imageCount <= 0) {
        return '';
    }
    return imageCount === 1 ? '已粘贴图片' : `已粘贴图片（${imageCount}张）`;
}
