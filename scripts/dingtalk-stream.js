#!/usr/bin/env node

const path = require('node:path');
const process = require('node:process');
const { loadEnvConfig } = require('@next/env');
const { DWClient, TOPIC_ROBOT } = require('dingtalk-stream');

const {
    processDingTalkRobotMessage,
    replyBySessionWebhook,
} = require('../lib/dingtalk-guangdada');

const projectDir = path.resolve(__dirname, '..');
loadEnvConfig(projectDir);

const appKey = String(process.env.DINGTALK_APP_KEY || '').trim();
const appSecret = String(process.env.DINGTALK_APP_SECRET || '').trim();
const agentId = String(process.env.DINGTALK_AGENT_ID || '').trim();
const debug = process.env.DINGTALK_STREAM_DEBUG === '1' || process.env.DINGTALK_STREAM_DEBUG === 'true';
const streamTopic = String(process.env.DINGTALK_STREAM_TOPIC || TOPIC_ROBOT).trim() || TOPIC_ROBOT;

function assertRequiredEnv() {
    const missing = [];
    if (!appKey) {
        missing.push('DINGTALK_APP_KEY');
    }
    if (!appSecret) {
        missing.push('DINGTALK_APP_SECRET');
    }
    if (!agentId) {
        missing.push('DINGTALK_AGENT_ID');
    }
    if (missing.length > 0) {
        throw new Error(`缺少环境变量：${missing.join(', ')}`);
    }
}

function log(message, extra) {
    const prefix = `[dingtalk-stream ${new Date().toISOString()}]`;
    if (typeof extra === 'undefined') {
        console.log(prefix, message);
        return;
    }
    console.log(prefix, message, extra);
}

async function waitForConnected(client, timeoutMs = 10000) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
        if (client.connected) {
            return true;
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
    }
    return client.connected;
}

function parseConversationId(event) {
    try {
        return JSON.parse(event?.data || '{}')?.conversationId || '';
    } catch {
        return '';
    }
}

function handleIncomingRobotCallback(event, client) {
    const messageId = event?.headers?.messageId;
    log('收到机器人回调', {
        topic: event?.headers?.topic,
        messageId,
        conversationId: parseConversationId(event),
    });

    if (messageId) {
        client.socketCallBackResponse(messageId, null);
    }

    let payload = null;
    try {
        payload = JSON.parse(event.data || '{}');
    } catch (error) {
        log('消息体解析失败', error instanceof Error ? error.message : String(error));
        return;
    }

    // 钉钉 Stream 的 sessionWebhook 和 conversationId 通常在 headers 中，显式注入 payload 供回复使用
    if (event?.headers) {
        if (!payload.sessionWebhook && event.headers.sessionWebhook) {
            payload.sessionWebhook = event.headers.sessionWebhook;
        }
        if (!payload.conversationId && event.headers.conversationId) {
            payload.conversationId = event.headers.conversationId;
        }
    }

    log('消息发送人标识', {
        conversationId: payload?.conversationId,
        msgId: payload?.msgId,
        senderNick: payload?.senderNick || payload?.senderName || '',
        senderId: payload?.senderId || '',
        senderStaffId: payload?.senderStaffId || '',
        staffId: payload?.staffId || '',
    });

    void processDingTalkRobotMessage(payload)
        .then((result) => {
            if (!result.handled) {
                log('消息已忽略', {
                    reason: result.reason,
                    conversationId: payload?.conversationId,
                    msgId: payload?.msgId,
                    msgtype: payload?.msgtype,
                    isInAtList: payload?.isInAtList,
                    atUsersCount: Array.isArray(payload?.atUsers) ? payload.atUsers.length : 0,
                    cleanedText: result.cleanedText,
                    handleDecision: result.handleDecision,
                });
                return;
            }

            log('消息处理完成', {
                platformHint: result.analysis?.platformHint,
                matched: result.analysis?.matched,
                executionMode: result.analysis?.executionMode || result.executionRequest?.mode,
                conversationId: payload?.conversationId,
                msgId: payload?.msgId,
            });
        })
        .catch((error) => {
            const detail = error instanceof Error ? error.message : String(error);
            log('消息处理失败', detail);
            if (payload?.sessionWebhook) {
                const short = detail.length > 120 ? `${detail.slice(0, 118)}…` : detail;
                void replyBySessionWebhook(
                    payload,
                    `抱歉，处理这条消息时失败了。\n简要原因：${short}\n如持续出现，请联系我排查钉钉 Stream / OpenClaw 日志。`,
                ).catch((replyError) => {
                    log('失败兜底回复发送失败', replyError instanceof Error ? replyError.message : String(replyError));
                });
            }
        });
}

async function main() {
    assertRequiredEnv();

    const client = new DWClient({
        clientId: appKey,
        clientSecret: appSecret,
        debug,
        subscriptions: [],
    });

    client.registerCallbackListener(streamTopic, (event) => {
        handleIncomingRobotCallback(event, client);
    });

    process.on('SIGINT', () => {
        log('收到 SIGINT，准备断开钉钉 Stream 连接');
        client.disconnect();
        process.exit(0);
    });

    process.on('SIGTERM', () => {
        log('收到 SIGTERM，准备断开钉钉 Stream 连接');
        client.disconnect();
        process.exit(0);
    });

    log('准备连接钉钉 Stream', {
        agentId,
        streamTopic,
        qualityHubUrl: process.env.QUALITY_HUB_URL || 'http://127.0.0.1:3000',
    });

    await client.connect();
    const connected = await waitForConnected(client);
    if (connected) {
        log('钉钉 Stream 已连接，等待 @机器人 消息');
        return;
    }
    log('钉钉 Stream 尚未建立连接，已进入自动重连，请优先检查网络或代理配置');
}

main().catch((error) => {
    console.error('[dingtalk-stream] 启动失败:', error instanceof Error ? error.message : String(error));
    process.exit(1);
});
