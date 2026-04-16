const GUANGDADA_SKILL_PATH = '/Users/yanghuangmei/.cursor/skills/guangdada-analysis';

export type GuangdadaPromptInput = {
    rawText: string;
    issueDescription: string;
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
    summary: string;
    sellerId: string;
    itemId: string;
    activityId: string;
    orderNo: string;
    issueDescription: string;
    troubleshootingResult: string;
    followUpChecklist: string[];
};

export function getGuangdadaSkillPath() {
    return GUANGDADA_SKILL_PATH;
}

export function buildGuangdadaSkillPrompt(input: GuangdadaPromptInput) {
    const system = `你是“逛答答”问题分析助手，当前必须严格遵循 skill：${GUANGDADA_SKILL_PATH}。

请按这套 skill 的核心原则工作：
1. 先判断功能场景，再判断问题分类；
2. 先检查必要输入是否完整，不完整时不要过度下结论；
3. 先以知识库为依据，再做谨慎推断；
4. 输出必须是结构化的“问题分析结果”，不要写成随意聊天式回答；
5. 不要编造系统行为，不要假装已经查过工具、日志、代码或数据库。`;

    const user = `请根据下面信息输出“问题分析结果”。

【问题原文】
${input.rawText}

【解析后问题情况】
${input.issueDescription || '未提取到问题情况'}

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

请直接输出最终的“问题分析结果”，尽量用自然语言组织成 2 段短文，不要写成生硬的字段罗列。

补充要求：
1. 不要重复输出平台判断、功能场景、问题分类、必要输入检查、知识库标题这些抬头，因为页面会单独展示；
2. 如果命中知识库，正文只需要保留最有用的处理结论，直接输出处理方式本身，不要额外加“可直接参考的处理方式是：”这类前缀；
3. 如果知识库里的“解决方式”只是原始表格字段、平台信息或其他无效元信息，不要原样输出，要直接忽略，并说明这条知识没有沉淀出可执行处理方式；
4. 第二段优先写“结合你这次的情况，建议……”这类下一步建议；
5. 如果没有命中知识库，但有代码仓库辅助上下文，可以把它作为辅助依据来帮助判断功能链路和可能的结论；
6. 如果代码仓库上下文里出现了“类目映射配置 / categoryMap / 自动填写类目或属性配置”这类线索，要把它翻译成业务能理解的初步判断，不要直接照抄代码名；
7. 如果是基于代码仓库得出的结论，语气上用“初步更像是……”或“从现有代码看……”来表达，不要把推断说成已经被线上证实的事实；
8. 如果既没有命中知识库，也没有足够的代码仓库上下文，要明确说明当前为什么还不能下最终结论；
9. 不要编造没有证据支撑的系统行为。`;

    return { system, user };
}

export function buildGuangdadaMerchantReplyPrompt(input: GuangdadaMerchantReplyPromptInput) {
    const system = `你是“逛答答”商家回复话术助手，当前必须严格遵循 skill：${GUANGDADA_SKILL_PATH}。

你的任务不是重新分析问题，而是把已有的排查结果改写成客服可直接回复商家的话术。
请遵循这些原则：
1. 语气平和、克制、服务化；
2. 不要使用“命中知识库”“规则匹配”“排查链路”等内部术语；
3. 不要承诺没有证据支撑的修复结果；
4. 如果信息不足，礼貌地引导商家补充；
5. 输出要像一段可以直接发送的客服回复。`;

    const user = `请把下面内容改写成“客服回复商家话术”。

【问题原文】
${input.rawText}

【排查建议/结果】
${input.troubleshootingResult}

【当前缺少的信息】
${input.missingRequiredInputs.length > 0 ? input.missingRequiredInputs.join('、') : '无'}

请直接输出可发送给商家的一段话，不要加标题，不要解释过程。`;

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
            ? input.summary.replace(/^匹配到[^：]+：/, '').trim() || input.summary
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
    const titlePrefix = input.registerMode === 'issue' ? '登记问题' : '转需求';
    const checklistText =
        input.followUpChecklist.length > 0
            ? input.followUpChecklist.map((item) => `- ${item}`).join('\n')
            : '- 待补充';

    return {
        mode: input.registerMode,
        title: `【${titlePrefix}】${input.summary}`.slice(0, 80),
        description: [
            `卖家ID：${input.sellerId || '未提供'}`,
            `宝贝ID：${input.itemId || '未提供'}`,
            `活动ID：${input.activityId || '未提供'}`,
            `订单号：${input.orderNo || '未提供'}`,
            '',
            '问题描述：',
            input.issueDescription || '未提供',
            '',
            '分析结论：',
            input.troubleshootingResult,
            '',
            '建议跟进：',
            checklistText,
        ].join('\n'),
        suggestedAction:
            input.registerMode === 'issue'
                ? '建议登记为问题单，进入排查与跟进流程。'
                : '建议转为需求，进入产品评估与排期流程。',
    } as const;
}
