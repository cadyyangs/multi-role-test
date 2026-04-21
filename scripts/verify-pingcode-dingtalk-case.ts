/**
 * 验证图中案例：店铺/宝贝/问题描述（多句）+ 截图占位 + @逛逛助手 登记问题
 *
 * 用法：npx tsx scripts/verify-pingcode-dingtalk-case.ts
 */

import { createRequire } from 'node:module';
import { buildGuangdadaPingCodeDraftFromRawText } from '@/lib/guangdada';

const require = createRequire(import.meta.url);
const ding = require('../lib/dingtalk-guangdada.js') as {
    normalizeMessageText: (message: object) => string;
    stripBotMentions: (t: string) => string;
    parsePingCodeActionRequest: (t: string) => {
        mode: string;
        issueText: string;
        commandOnly: boolean;
    } | null;
    resolvePingCodeTicketRawText: (
        actionRequest: unknown,
        message: object,
        cleanedText: string,
        rawText: string,
        conversationAnalysis: null,
    ) => string;
};

const EXPECT = {
    sellerId: '欧莱雅官方旗舰店',
    itemId: '13337788770',
    sentence1: '批量替换主图，添加方式是直接把图片拉进去的，不是压缩包的。',
    sentence2: '用户替换了2次都没生效。',
    sentence3: '审核记录里是显示审核通过的。',
};

function buildFigureRawText() {
    return [
        '店铺ID：欧莱雅官方旗舰店',
        '宝贝ID：13337788770',
        `问题描述：${EXPECT.sentence1}${EXPECT.sentence2}${EXPECT.sentence3}`,
        '问题截图：已粘贴图片1',
        '问题截图：已粘贴图片2',
        '@逛逛助手 ✅ 登记问题',
    ].join('\n');
}

function buildNestedRichTextMessage() {
    return {
        msgtype: 'text',
        text: {
            content: '@逛逛助手 ✅ 登记问题',
        },
        content: {
            richText: [
                { type: 'text', content: { text: '店铺ID：欧莱雅官方旗舰店' } },
                { type: 'text', payload: { value: `问题描述：${EXPECT.sentence1}${EXPECT.sentence2}${EXPECT.sentence3}` } },
                { type: 'picture', pictureDownloadCode: 'mock-picture-code-1' },
            ],
        },
    };
}

function buildFallbackStructuredMessage() {
    return {
        msgtype: 'text',
        text: {
            content: '@逛逛助手 登记问题',
        },
        content: {
            meta: {
                conversationTitle: '沐汐 test',
            },
            payload: {
                blocks: [
                    {
                        paragraph: {
                            value: '店铺ID：欧莱雅官方旗舰店\n宝贝ID：13337788770\n问题描述：批量替换主图，添加方式是直接把图片拉进去的，不是压缩包的。用户替换了2次都没生效。',
                        },
                    },
                ],
            },
        },
    };
}

function buildSplitStructuredFieldsMessage() {
    return {
        msgtype: 'text',
        text: {
            content: '@逛逛助手 登记问题',
        },
        content: {
            cards: [
                { field: { label: '店铺ID：欧莱雅官方旗舰店' } },
                { field: { label: '宝贝ID：13337788770' } },
                { field: { label: `问题描述：${EXPECT.sentence1}${EXPECT.sentence2}${EXPECT.sentence3}` } },
            ],
        },
    };
}

function buildIssueDescriptionPreferredWronglyMessage() {
    return {
        msgtype: 'text',
        text: {
            content: `问题描述：${EXPECT.sentence1}${EXPECT.sentence2}`,
        },
        content: {
            cards: [
                { field: { label: `店铺ID：${EXPECT.sellerId}` } },
                { field: { label: `宝贝ID：${EXPECT.itemId}` } },
                { field: { label: `问题描述：${EXPECT.sentence1}${EXPECT.sentence2}` } },
            ],
        },
    };
}

function main() {
    const rawText = buildFigureRawText();
    const cleanedText = ding.stripBotMentions(rawText);
    const actionRequest = ding.parsePingCodeActionRequest(cleanedText);
    const ticketRawText = ding.resolvePingCodeTicketRawText(
        actionRequest,
        {},
        cleanedText,
        rawText,
        null,
    );

    const checks: { ok: boolean; msg: string }[] = [];
    const fail = (msg: string) => checks.push({ ok: false, msg });
    const pass = (msg: string) => checks.push({ ok: true, msg });

    if (!actionRequest || actionRequest.mode !== 'issue') {
        fail('parsePingCodeActionRequest 应识别为 issue');
    } else {
        pass('parsePingCodeActionRequest → issue');
    }
    if (actionRequest?.commandOnly) {
        fail('同条含店铺/宝贝/问题描述时，commandOnly 应为 false（仅单独一行指令时才为 true）');
    } else {
        pass('commandOnly = false（本条有正文 + 末行指令）');
    }
    if (!ticketRawText || ticketRawText.includes('登记问题')) {
        fail('ticketRawText 应去掉末尾登记指令且不包含「登记问题」');
    } else {
        pass('ticketRawText 不含登记指令行');
    }
    for (const key of ['sentence1', 'sentence2', 'sentence3'] as const) {
        if (!ticketRawText.includes(EXPECT[key])) {
            fail(`ticketRawText 应包含：${key}`);
        } else {
            pass(`ticketRawText 包含 ${key}`);
        }
    }
    if (!ticketRawText.includes(`宝贝ID：${EXPECT.itemId}`)) {
        fail('ticketRawText 应包含宝贝ID');
    } else {
        pass('ticketRawText 含宝贝ID');
    }
    if (!ticketRawText.includes(`店铺ID：${EXPECT.sellerId}`)) {
        fail('ticketRawText 应包含店铺ID');
    } else {
        pass('ticketRawText 含店铺ID');
    }

    const nestedNormalized = ding.normalizeMessageText(buildNestedRichTextMessage());
    if (!nestedNormalized.includes('店铺ID：欧莱雅官方旗舰店')) {
        fail('normalizeMessageText 应能读取 richText 嵌套 content.text');
    } else {
        pass('normalizeMessageText 支持 richText 嵌套 content.text');
    }
    if (!nestedNormalized.includes(EXPECT.sentence1) || !nestedNormalized.includes(EXPECT.sentence3)) {
        fail('normalizeMessageText 应能读取 richText 嵌套 payload.value 中的问题描述');
    } else {
        pass('normalizeMessageText 支持 richText 嵌套 payload.value');
    }
    if (!nestedNormalized.includes('问题截图：已粘贴图片1')) {
        fail('normalizeMessageText 应保留图片占位');
    } else {
        pass('normalizeMessageText 保留图片占位');
    }

    const fallbackStructuredNormalized = ding.normalizeMessageText(buildFallbackStructuredMessage());
    if (!fallbackStructuredNormalized.includes('店铺ID：欧莱雅官方旗舰店')) {
        fail('normalizeMessageText 应能从当前消息嵌套字段兜底提取结构化正文');
    } else {
        pass('normalizeMessageText 支持当前消息嵌套字段兜底提取正文');
    }
    if (fallbackStructuredNormalized.includes('沐汐 test')) {
        fail('嵌套兜底正文不应误提取 conversationTitle/群名');
    } else {
        pass('嵌套兜底正文不会误提取群名');
    }

    const splitStructuredNormalized = ding.normalizeMessageText(buildSplitStructuredFieldsMessage());
    if (!splitStructuredNormalized.includes(`店铺ID：${EXPECT.sellerId}`)) {
        fail('normalizeMessageText 应能拼回拆散字段中的店铺ID');
    } else {
        pass('normalizeMessageText 支持拆散字段中的店铺ID');
    }
    if (!splitStructuredNormalized.includes(`宝贝ID：${EXPECT.itemId}`)) {
        fail('normalizeMessageText 应能拼回拆散字段中的宝贝ID');
    } else {
        pass('normalizeMessageText 支持拆散字段中的宝贝ID');
    }
    if (!splitStructuredNormalized.includes(EXPECT.sentence1)) {
        fail('normalizeMessageText 应能拼回拆散字段中的问题描述');
    } else {
        pass('normalizeMessageText 支持拆散字段中的问题描述');
    }

    const richerPreferredNormalized = ding.normalizeMessageText(buildIssueDescriptionPreferredWronglyMessage());
    if (!richerPreferredNormalized.includes(`店铺ID：${EXPECT.sellerId}`)) {
        fail('normalizeMessageText 应优先选择字段更完整的正文，而不是只有问题描述的一行');
    } else {
        pass('normalizeMessageText 会优先选择字段更完整的正文');
    }
    if (!richerPreferredNormalized.includes(`宝贝ID：${EXPECT.itemId}`)) {
        fail('normalizeMessageText 在 richer body 选择时应保留宝贝ID');
    } else {
        pass('normalizeMessageText richer body 选择时保留宝贝ID');
    }

    const draft = buildGuangdadaPingCodeDraftFromRawText(ticketRawText, 'issue', [
        'http://127.0.0.1:3000/uploads/mock-screenshot.png',
    ]);

    if (!draft.description || draft.description.includes('登记问题')) {
        fail('PingCode 描述不应含「登记问题」指令行');
    } else {
        pass('草稿 description 不含登记指令');
    }
    for (const key of ['sentence1', 'sentence2', 'sentence3'] as const) {
        if (!draft.description.includes(EXPECT[key])) {
            fail(`草稿 description 应包含：${key}`);
        } else {
            pass(`草稿 description 包含 ${key}`);
        }
    }
    if (!draft.description.includes(`店铺ID：${EXPECT.sellerId}`)) {
        fail('草稿 description 应包含店铺ID');
    } else {
        pass('草稿 description 包含店铺ID');
    }
    if (!draft.description.includes(`宝贝ID：${EXPECT.itemId}`)) {
        fail('草稿 description 应包含宝贝ID');
    } else {
        pass('草稿 description 包含宝贝ID');
    }
    const sellerLineCount = (draft.description.match(new RegExp(`店铺ID：${EXPECT.sellerId}`, 'g')) || []).length;
    if (sellerLineCount !== 1) {
        fail(`草稿 description 中店铺ID 应仅出现 1 次，实际 ${sellerLineCount} 次`);
    } else {
        pass('草稿 description 中店铺ID 不重复');
    }
    const itemLineCount = (draft.description.match(new RegExp(`宝贝ID：${EXPECT.itemId}`, 'g')) || []).length;
    if (itemLineCount !== 1) {
        fail(`草稿 description 中宝贝ID 应仅出现 1 次，实际 ${itemLineCount} 次`);
    } else {
        pass('草稿 description 中宝贝ID 不重复');
    }

    const failed = checks.filter((c) => !c.ok);
    for (const c of checks) {
        console.log(c.ok ? '✓' : '✗', c.msg);
    }
    if (failed.length) {
        console.error('\n失败项:', failed.map((f) => f.msg).join('; '));
        console.error('\n--- ticketRawText ---\n', ticketRawText);
        console.error('\n--- draft.description ---\n', draft.description);
        process.exit(1);
    }
    console.log('\n全部通过（与图中案例一致）。');
}

main();
