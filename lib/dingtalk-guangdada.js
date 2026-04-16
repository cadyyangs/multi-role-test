const DEFAULT_QUALITY_HUB_URL = 'http://127.0.0.1:3000';
const DEFAULT_ANALYZE_PATH = '/api/guangdada/analyze';
const DEFAULT_BOT_NAMES = ['逛逛助手', '逛答答'];
const MAX_REPLY_LENGTH = 3500;

function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getBotNames() {
    const fromEnv = (process.env.DINGTALK_BOT_NAME || '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    return Array.from(new Set([...fromEnv, ...DEFAULT_BOT_NAMES]));
}

function getQualityHubBaseUrl() {
    return (process.env.QUALITY_HUB_URL || DEFAULT_QUALITY_HUB_URL).replace(/\/$/, '');
}

function normalizeMessageText(message) {
    if (!message || typeof message !== 'object') {
        return '';
    }

    if (message.msgtype === 'text') {
        return String(message.text?.content || '').trim();
    }

    if (message.msgtype === 'richText') {
        const richText = Array.isArray(message.content?.richText) ? message.content.richText : [];
        const parts = [];
        let pictureCount = 0;
        for (const item of richText) {
            if (typeof item?.text === 'string' && item.text.trim()) {
                parts.push(item.text.trim());
                continue;
            }
            if (
                item?.type === 'picture' ||
                typeof item?.pictureDownloadCode === 'string' ||
                typeof item?.downloadCode === 'string'
            ) {
                pictureCount += 1;
                parts.push(`问题截图：已粘贴图片${pictureCount}`);
            }
        }
        return parts.join('\n').trim();
    }

    if (message.msgtype === 'picture') {
        return '问题截图：已粘贴图片1';
    }

    if (typeof message.content?.text === 'string' && message.content.text.trim()) {
        return message.content.text.trim();
    }

    return '';
}

function stripBotMentions(text) {
    if (!text) {
        return '';
    }
    let cleaned = text;
    for (const botName of getBotNames()) {
        const mentionPattern = new RegExp(`@${escapeRegExp(botName)}\\s*`, 'g');
        cleaned = cleaned.replace(mentionPattern, '');
    }
    return cleaned.trim();
}

function shouldHandleMessage(message, normalizedText) {
    const conversationType = String(message?.conversationType || '');
    const isGroup = conversationType === '2';
    const text = normalizedText || '';
    const botMentionedInText = getBotNames().some((name) => text.includes(`@${name}`));
    const isInAtList = Boolean(message?.isInAtList);

    if (!isGroup) {
        return text.length > 0;
    }

    return isInAtList || botMentionedInText;
}

function truncateReply(text) {
    if (text.length <= MAX_REPLY_LENGTH) {
        return text;
    }
    return `${text.slice(0, MAX_REPLY_LENGTH - 8).trimEnd()}\n\n...`;
}

function buildReplyText(analysis) {
    const lines = ['【逛答答分析】'];

    if (analysis?.matchedKnowledge?.platform) {
        if (analysis.matchedKnowledge.platformMatched) {
            lines.push(`当前命中知识平台：${analysis.matchedKnowledge.platform}`);
        } else {
            lines.push(
                `当前命中知识平台：${analysis.matchedKnowledge.platform}（问题平台未直接匹配，按问题情况相近知识给出建议）`,
            );
        }
    }

    const mainResult = String(
        analysis?.troubleshootingResult ||
            analysis?.answer ||
            analysis?.summary ||
            '已完成初步分析，请结合知识库继续核对。',
    ).trim();

    if (mainResult) {
        lines.push('', mainResult);
    }

    if (analysis?.needsHuman && Array.isArray(analysis?.mentions) && analysis.mentions[0]?.name) {
        lines.push('', `如仍未恢复，建议继续联系${analysis.mentions[0].name}跟进。`);
    }

    return truncateReply(lines.filter(Boolean).join('\n'));
}

async function analyzeByQualityHub(text) {
    const response = await fetch(`${getQualityHubBaseUrl()}${DEFAULT_ANALYZE_PATH}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            text,
        }),
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`quality-hub analyze failed: ${response.status} ${errorText}`);
    }

    const result = await response.json();
    if (!result?.success || !result?.data) {
        throw new Error(`quality-hub analyze failed: ${JSON.stringify(result)}`);
    }

    return result.data;
}

async function replyBySessionWebhook(message, text) {
    const webhook = String(message?.sessionWebhook || '').trim();
    if (!webhook) {
        throw new Error('missing sessionWebhook');
    }

    const response = await fetch(webhook, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            msgtype: 'text',
            text: {
                content: text,
            },
        }),
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`session webhook reply failed: ${response.status} ${errorText}`);
    }

    return response.json().catch(() => ({}));
}

async function processDingTalkRobotMessage(message) {
    const rawText = normalizeMessageText(message);
    const shouldHandle = shouldHandleMessage(message, rawText);
    const cleanedText = stripBotMentions(rawText);

    if (!shouldHandle || !cleanedText) {
        return {
            handled: false,
            reason: 'message ignored',
            rawText,
            cleanedText,
        };
    }

    const analysis = await analyzeByQualityHub(cleanedText);
    const replyText = buildReplyText(analysis);
    const replyResult = await replyBySessionWebhook(message, replyText);

    return {
        handled: true,
        rawText,
        cleanedText,
        analysis,
        replyText,
        replyResult,
    };
}

module.exports = {
    buildReplyText,
    normalizeMessageText,
    processDingTalkRobotMessage,
    replyBySessionWebhook,
    stripBotMentions,
    shouldHandleMessage,
};
