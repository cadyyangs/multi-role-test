const path = require('node:path');
const { mkdir, writeFile } = require('node:fs/promises');
const { randomUUID } = require('node:crypto');

const { invokeOpenClawAgent } = require('./openclaw-invoke-cli.js');

const DEFAULT_QUALITY_HUB_URL = 'http://127.0.0.1:3000';

/** 本机 Stream → Next 请求（analyze / pingcode / openclaw） */
function getQualityHubBaseUrl() {
    return (process.env.QUALITY_HUB_URL || DEFAULT_QUALITY_HUB_URL).replace(/\/$/, '');
}

/**
 * 写入钉钉消息、OpenClaw 正文的附图 URL 根地址。
 * 服务器 + 飞牛时：Next 仍可用 127.0.0.1 供本机调，但飞牛需用内网 IP/域名访问 uploads，请设 QUALITY_HUB_PUBLIC_URL。
 */
function getQualityHubPublicBaseUrl() {
    const pub = String(process.env.QUALITY_HUB_PUBLIC_URL || '').trim();
    if (pub) {
        return pub.replace(/\/$/, '');
    }
    return getQualityHubBaseUrl();
}
const DEFAULT_ANALYZE_PATH = '/api/guangdada/analyze';
const DEFAULT_BOT_NAMES = ['逛逛助手', '逛答答'];
const DEFAULT_OPENCLAW_PREFIXES = ['#hermes', '/hermes', '#openclaw', '#agent', '/openclaw', '/agent'];
const DINGTALK_ACCESS_TOKEN_URL = 'https://api.dingtalk.com/v1.0/oauth2/accessToken';
const DINGTALK_MESSAGE_FILE_DOWNLOAD_URL = 'https://api.dingtalk.com/v1.0/robot/messageFiles/download';
const UPLOAD_DIR = path.join(process.cwd(), 'public', 'uploads');
const MAX_REPLY_LENGTH = 3500;
const PINGCODE_ACTION_STATE_TTL_MS = 30 * 60 * 1000;
const PINGCODE_ACTION_DEDUP_WINDOW_MS = 3 * 60 * 1000;
const conversationActionState = new Map();
const dingtalkAccessTokenCache = {
    token: '',
    expiresAt: 0,
};

// 问题分析类关键词：命中则走逛答答。已去掉「问题/为什么/不能」等泛词，避免元对话、吐槽机器人被误判。
const TROUBLESHOOTING_KEYWORDS = [
    // 错误/问题类
    '错误', '失败', '报错', '异常', '提示', '怎么办',
    '无法', '崩溃', '卡住', '没反应', '不行', '不对',
    // 疑问/求助类
    '怎么弄', '如何解决', '咋办', '为啥', '怎么回事',
    // 业务操作类
    '商品', '类目', '复制', '导入', '上货', '搬家', '裂变', '克隆',
    '授权', '解析', '提交', '审核', '登记', '同步', '提取',
    // 电商平台类
    '抖音', '淘宝', '天猫', '京东', '拼多多', '小红书', '微信',
    // 业务数据类
    'ID', 'id', '宝贝', '订单', '活动', 'sku', '库存', '价格',
    // 状态类
    '计划', '记录', '消息', '反馈', '用户', '解析不出来',
];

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

function getDingTalkRobotCode() {
    return String(process.env.DINGTALK_APP_KEY || '').trim();
}

function getPingCodeWebBase() {
    return (
        process.env.NEXT_PUBLIC_PINGCODE_WEB_BASE ||
        process.env.PINGCODE_API_BASE ||
        'https://pingcode.intra.gaoding.com'
    ).replace(/\/$/, '');
}

/**
 * 钉钉 OpenClaw 首次调用（HTTP）的目标。
 * - 配置了 GUANGDADA_OPENCLAW_REMOTE_CHAT_URL（飞牛 trim 整段 URL）时：始终 POST 本机 QUALITY_HUB_URL/api/openclaw/chat，
 *   由 Next 内 invokeOpenClawAgent 再带 Cookie 请求远程，避免误把 REMOTE_URL 指到飞牛根地址却 POST /api/openclaw/chat 导致 404。
 * - 仅配置了 GUANGDADA_OPENCLAW_REMOTE_URL（另一台 quality-hub 根地址）时：直连该根 + REMOTE_PATH。
 * - 否则：本机 QUALITY_HUB_URL/api/openclaw/chat。
 */
function getOpenClawChatPostUrl() {
    const chatFull = String(process.env.GUANGDADA_OPENCLAW_REMOTE_CHAT_URL || '').trim();
    if (chatFull) {
        return `${getQualityHubBaseUrl()}/api/openclaw/chat`;
    }
    const remote = String(process.env.GUANGDADA_OPENCLAW_REMOTE_URL || '')
        .trim()
        .replace(/\/$/, '');
    if (remote) {
        const pathRaw = String(process.env.GUANGDADA_OPENCLAW_REMOTE_PATH || '/api/openclaw/chat').trim();
        const path = pathRaw.startsWith('/') ? pathRaw : `/${pathRaw}`;
        return `${remote}${path}`;
    }
    return `${getQualityHubBaseUrl()}/api/openclaw/chat`;
}

function getOpenClawPrefixes() {
    const fromEnv = (process.env.DINGTALK_OPENCLAW_PREFIXES || '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    return Array.from(new Set([...fromEnv, ...DEFAULT_OPENCLAW_PREFIXES]));
}

/**
 * Stream 回调里偶发把整个 JSON 放在 `text` 字符串里，或 content 为 JSON 字符串，先展开再解析。
 */
function unwrapDingTalkRobotPayload(message) {
    if (!message || typeof message !== 'object') {
        return message;
    }
    let out = message;

    const tryParse = (raw) => {
        if (typeof raw !== 'string') {
            return null;
        }
        const s = raw.trim();
        if (!s.startsWith('{') && !s.startsWith('[')) {
            return null;
        }
        try {
            return JSON.parse(s);
        } catch {
            return null;
        }
    };

    const textParsed = tryParse(out.text);
    if (textParsed && typeof textParsed === 'object' && textParsed.msgtype) {
        out = { ...out, ...textParsed };
    }

    if (out.content != null && typeof out.content === 'string') {
        const c = tryParse(out.content);
        if (c && typeof c === 'object') {
            out = { ...out, content: c };
        }
    }

    return out;
}

function getMessageMsgType(message) {
    return String(message?.msgtype || '').trim().toLowerCase();
}

function collectDingTalkRichTextStrings(value, out, depth = 0, path = '') {
    if (depth > 6 || value == null) {
        return;
    }
    if (typeof value === 'string') {
        const text = value.trim();
        if (
            text &&
            !/^https?:\/\//i.test(text) &&
            !/(?:downloadcode|picturedownloadcode|mediaid|fileid|messageid|conversationid|senderid|staffid|userid|msgid|robotcode|chatid)$/i.test(
                path,
            )
        ) {
            out.push(text);
        }
        return;
    }
    if (Array.isArray(value)) {
        value.forEach((item, index) => {
            collectDingTalkRichTextStrings(item, out, depth + 1, `${path}[${index}]`);
        });
        return;
    }
    if (typeof value !== 'object') {
        return;
    }

    const preferredKeys = ['text', 'content', 'title', 'value', 'name', 'label'];
    for (const key of preferredKeys) {
        if (Object.prototype.hasOwnProperty.call(value, key)) {
            collectDingTalkRichTextStrings(value[key], out, depth + 1, path ? `${path}.${key}` : key);
        }
    }

    for (const [key, item] of Object.entries(value)) {
        if (preferredKeys.includes(key)) {
            continue;
        }
        if (
            /^(type|styles?|attrs?|downloadcode|picturedownloadcode|mediaid|fileid|messageid|conversationid|senderid|staffid|userid|msgid|robotcode|chatid|url|src|href)$/i.test(
                key,
            )
        ) {
            continue;
        }
        collectDingTalkRichTextStrings(item, out, depth + 1, path ? `${path}.${key}` : key);
    }
}

/** 钉钉 richText 单段文案可能是 text/content，也可能包在嵌套节点里 */
function dingTalkRichTextItemPlain(item) {
    if (!item || typeof item !== 'object') {
        return '';
    }
    const parts = [];
    collectDingTalkRichTextStrings(item, parts);
    const seen = new Set();
    return parts.filter((text) => {
        if (!text || seen.has(text)) {
            return false;
        }
        seen.add(text);
        return true;
    }).join('\n').trim();
}

function getMessageRichTextArray(raw) {
    if (!raw || typeof raw !== 'object') {
        return [];
    }
    const a = raw.content?.richText ?? raw.richText;
    return Array.isArray(a) ? a : [];
}

/**
 * text.content 与 richText 合并：以 rich 段顺序为主（与客户端展示一致），再追加 text.content；
 * 若二者为重复/包含关系则只保留一份，避免先拼 text 导致 @ 指令置顶或段落重复错乱。
 */
function mergeDingTalkPrimaryAfterRich(joinedFromRich, primary) {
    const a = String(joinedFromRich || '').trim();
    const b = String(primary || '').trim();
    if (!b) {
        return a;
    }
    if (!a) {
        return b;
    }
    const na = a.replace(/\s+/g, '');
    const nb = b.replace(/\s+/g, '');
    if (na === nb) {
        return a;
    }
    const minDup = 12;
    if (na.length >= minDup && nb.length >= minDup && na.includes(nb)) {
        return a;
    }
    if (na.length >= minDup && nb.length >= minDup && nb.includes(na)) {
        return b;
    }
    return `${a}\n${b}`.trim();
}

function isLikelyPingCodeStructuredBody(text) {
    const normalized = String(text || '').trim();
    if (!normalized) {
        return false;
    }
    const labelHits = (
        normalized.match(
            /(店铺id|卖家id|商家id|sellerid|宝贝id|商品id|问题描述|问题现象|需求详情|平台\/应用|订单号|活动id|sku|审核记录)/gi,
        ) || []
    ).length;
    if (labelHits >= 2) {
        return true;
    }
    return labelHits >= 1 && /[\n：:，,。]/.test(normalized) && normalized.length >= 16;
}

function isLikelyPingCodeStructuredLine(text) {
    const normalized = String(text || '').trim();
    if (!normalized) {
        return false;
    }
    return /^(店铺id|卖家id|商家id|sellerid|宝贝id|商品id|问题描述|问题现象|需求详情|平台\/应用|订单号|活动id|sku|审核记录)\s*[:：]/i.test(
        normalized,
    );
}

function countPingCodeStructuredLabels(text) {
    return (
        String(text || '').match(
            /(店铺id|卖家id|商家id|sellerid|宝贝id|商品id|问题描述|问题现象|需求详情|平台\/应用|订单号|活动id|sku|审核记录)\s*[:：]/gi,
        ) || []
    ).length;
}

function preferRicherCurrentMessageBody(primary, fallback) {
    const a = String(primary || '').trim();
    const b = String(fallback || '').trim();
    if (!b) {
        return a;
    }
    if (!a) {
        return b;
    }

    const aLabels = countPingCodeStructuredLabels(a);
    const bLabels = countPingCodeStructuredLabels(b);
    if (bLabels > aLabels) {
        return b;
    }
    if (aLabels > bLabels) {
        return a;
    }

    const aLines = a.split(/\r?\n/).filter(Boolean).length;
    const bLines = b.split(/\r?\n/).filter(Boolean).length;
    if (bLines > aLines) {
        return b;
    }
    if (aLines > bLines) {
        return a;
    }

    return b.length > a.length ? b : a;
}

function isDingTalkMessageMetadataPath(pathLower) {
    return /(conversationtitle|grouptitle|groupname|chatname|corpconversationtitle|sessiontitle|watermark|sendernick|sendername|senderid|staffid|userid|conversationid|sessionwebhook|robotcode|chatid|msgid|messageid|downloadcode|picturedownloadcode|mediaid|fileid|url|href|src)/i.test(
        pathLower,
    );
}

function extractStructuredBodyFromCurrentMessage(message, currentText = '') {
    const root = unwrapDingTalkRobotPayload(message);
    const current = String(currentText || '').trim();
    const candidates = [];
    collectNestedStringCandidates(root, '', candidates, 0);

    const structuredLines = [];
    const seenStructuredLines = new Set();
    for (const item of candidates) {
        const path = String(item.path || '').toLowerCase();
        if (isDingTalkMessageMetadataPath(path)) {
            continue;
        }
        const cleaned = stripTrailingPingCodeCommand(
            stripLeadingPingCodeCommand(stripBotMentions(String(item.text || '').trim())),
        );
        if (!cleaned || cleaned === current) {
            continue;
        }
        const lines = cleaned
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean);
        for (const line of lines) {
            if (!isLikelyPingCodeStructuredLine(line)) {
                continue;
            }
            const key = line.replace(/\s+/g, ' ').trim();
            if (seenStructuredLines.has(key)) {
                continue;
            }
            seenStructuredLines.add(key);
            structuredLines.push(line);
        }
    }

    if (structuredLines.length >= 2) {
        const joined = structuredLines.join('\n').trim();
        if (isLikelyPingCodeStructuredBody(joined)) {
            return joined;
        }
    }

    let best = '';
    let bestScore = -1;
    for (const item of candidates) {
        const text = String(item.text || '').trim();
        const path = String(item.path || '').toLowerCase();
        if (!text || text === current || text.length < 10) {
            continue;
        }
        if (isDingTalkMessageMetadataPath(path)) {
            continue;
        }
        const cleaned = stripTrailingPingCodeCommand(stripLeadingPingCodeCommand(stripBotMentions(text)));
        if (!cleaned || cleaned.length < 10) {
            continue;
        }
        if (!isLikelyPingCodeStructuredBody(cleaned)) {
            continue;
        }

        const labelHits = (
            cleaned.match(
                /(店铺id|卖家id|商家id|sellerid|宝贝id|商品id|问题描述|问题现象|需求详情|平台\/应用|订单号|活动id|sku|审核记录)/gi,
            ) || []
        ).length;
        const pathScore = /(richtext|content|text|body|payload|paragraph|message)/.test(path) ? 3 : 0;
        const lineScore = Math.min(4, cleaned.split(/\r?\n/).filter(Boolean).length);
        const lengthScore = Math.min(4, Math.floor(cleaned.length / 30));
        const totalScore = labelHits * 3 + pathScore + lineScore + lengthScore;
        if (totalScore > bestScore) {
            best = cleaned;
            bestScore = totalScore;
        }
    }
    return bestScore > 0 ? best : '';
}

/** 深度收集钉钉「下载机器人接收消息的文件」接口所需的 downloadCode（兼容字段别名与嵌套） */
function deepCollectDingTalkDownloadCodes(value, depth = 0) {
    const keys = new Set([
        'downloadCode',
        'pictureDownloadCode',
        'download_code',
        'picture_download_code',
        'fileDownloadCode',
    ]);
    const out = [];
    const seen = new Set();

    function walk(node, d) {
        if (d > 16 || node == null) {
            return;
        }
        const t = typeof node;
        if (t === 'string' || t === 'number' || t === 'boolean') {
            return;
        }
        if (Array.isArray(node)) {
            node.forEach((x) => walk(x, d + 1));
            return;
        }
        if (t !== 'object') {
            return;
        }
        for (const [k, v] of Object.entries(node)) {
            if (keys.has(k) && typeof v === 'string') {
                const code = v.trim();
                if (code.length >= 4 && !seen.has(code)) {
                    seen.add(code);
                    out.push(code);
                }
            } else {
                walk(v, d + 1);
            }
        }
    }

    walk(value, depth);
    return out;
}

function normalizeMessageText(message) {
    const raw = unwrapDingTalkRobotPayload(message);
    if (!raw || typeof raw !== 'object') {
        return '';
    }

    const msgtype = getMessageMsgType(raw);
    const richText = getMessageRichTextArray(raw);
    /** 图文混排时可能标成 text，但多段正文在 content.richText；只读 text.content 会只剩最后一行 @机器人 */
    const useRichMerge =
        richText.length > 0 &&
        (msgtype === 'richText' || msgtype === 'text' || !msgtype);

    if (msgtype === 'text' && !useRichMerge) {
        const plainText = String(raw.text?.content || '').trim();
        const fallbackText = extractStructuredBodyFromCurrentMessage(raw, plainText);
        const preferred = preferRicherCurrentMessageBody(plainText, fallbackText);
        return preferred;
    }

    if (useRichMerge) {
        const parts = [];
        let pictureCount = 0;
        for (const item of richText) {
            const plain = dingTalkRichTextItemPlain(item);
            if (plain) {
                parts.push(plain);
                continue;
            }
            const itType = String(item?.type || '').toLowerCase();
            if (
                itType === 'picture' ||
                itType === 'image' ||
                typeof item?.pictureDownloadCode === 'string' ||
                typeof item?.downloadCode === 'string'
            ) {
                pictureCount += 1;
                parts.push(`问题截图：已粘贴图片${pictureCount}`);
            }
        }
        let joined = parts.join('\n').trim();
        const codes = collectMessageScreenshotDownloadCodes(message);
        const placeholderCount = (joined.match(/问题截图：已粘贴图片/g) || []).length;
        if (codes.length > placeholderCount) {
            for (let i = placeholderCount; i < codes.length; i += 1) {
                joined = joined ? `${joined}\n问题截图：已粘贴图片${i + 1}` : `问题截图：已粘贴图片${i + 1}`;
            }
        }
        const primary = String(raw.text?.content || '').trim();
        const merged = mergeDingTalkPrimaryAfterRich(joined, primary).trim();
        const fallbackText = extractStructuredBodyFromCurrentMessage(raw, merged);
        return preferRicherCurrentMessageBody(merged, fallbackText);
    }

    if (msgtype === 'richText' && richText.length === 0) {
        const fallback =
            String(raw.text?.content || '').trim() ||
            (typeof raw.content?.text === 'string' ? raw.content.text.trim() : '');
        if (fallback) {
            const fallbackText = extractStructuredBodyFromCurrentMessage(raw, fallback);
            return preferRicherCurrentMessageBody(fallback, fallbackText);
        }
    }

    if (msgtype === 'picture' || msgtype === 'image') {
        return '问题截图：已粘贴图片1';
    }

    if (msgtype === 'file' || msgtype === 'video' || msgtype === 'audio') {
        const codes = collectMessageScreenshotDownloadCodes(message);
        const nameHint =
            typeof raw.content?.fileName === 'string'
                ? raw.content.fileName.trim()
                : typeof raw.content?.file_name === 'string'
                  ? raw.content.file_name.trim()
                  : '';
        if (codes.length > 0) {
            const tag = msgtype === 'file' ? '文件' : msgtype === 'video' ? '视频' : '音频';
            const line = `${tag}附件（${codes.length} 个，已按 downloadCode 拉取）`;
            return nameHint ? `${nameHint}\n${line}` : line;
        }
        return nameHint || `用户发送了${msgtype}消息（未解析到 downloadCode）`;
    }

    if (typeof raw.content?.text === 'string' && raw.content.text.trim()) {
        const contentText = raw.content.text.trim();
        const fallbackText = extractStructuredBodyFromCurrentMessage(raw, contentText);
        return preferRicherCurrentMessageBody(contentText, fallbackText);
    }

    return extractStructuredBodyFromCurrentMessage(raw, '');
}

function collectMessageScreenshotDownloadCodes(message) {
    const m = unwrapDingTalkRobotPayload(message);
    if (!m || typeof m !== 'object') {
        return [];
    }
    const codes = [];
    const pushCode = (value) => {
        const code = String(value || '').trim();
        if (code) {
            codes.push(code);
        }
    };

    const msgtype = getMessageMsgType(m);
    const richTextForCodes = getMessageRichTextArray(m);
    if (richTextForCodes.length > 0) {
        richTextForCodes.forEach((item) => {
            const itType = String(item?.type || '').toLowerCase();
            if (itType === 'picture' || itType === 'image') {
                pushCode(item?.pictureDownloadCode);
                pushCode(item?.downloadCode);
            }
            if (typeof item?.pictureDownloadCode === 'string' || typeof item?.downloadCode === 'string') {
                pushCode(item?.pictureDownloadCode);
                pushCode(item?.downloadCode);
            }
        });
    }

    if (msgtype === 'picture' || msgtype === 'image') {
        pushCode(m?.content?.downloadCode);
        pushCode(m?.content?.pictureDownloadCode);
        pushCode(m?.downloadCode);
        pushCode(m?.pictureDownloadCode);
    }

    if (msgtype === 'file' || msgtype === 'video' || msgtype === 'audio') {
        pushCode(m?.content?.downloadCode);
        pushCode(m?.content?.pictureDownloadCode);
        pushCode(m?.downloadCode);
        pushCode(m?.pictureDownloadCode);
    }

    for (const c of deepCollectDingTalkDownloadCodes(m)) {
        pushCode(c);
    }

    return Array.from(new Set(codes));
}

async function getDingTalkAccessToken() {
    const appKey = String(process.env.DINGTALK_APP_KEY || '').trim();
    const appSecret = String(process.env.DINGTALK_APP_SECRET || '').trim();
    if (!appKey || !appSecret) {
        return '';
    }

    const now = Date.now();
    if (dingtalkAccessTokenCache.token && dingtalkAccessTokenCache.expiresAt > now + 60000) {
        return dingtalkAccessTokenCache.token;
    }

    const response = await fetch(DINGTALK_ACCESS_TOKEN_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            appKey,
            appSecret,
        }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result?.accessToken) {
        throw new Error(`获取钉钉 access token 失败: ${result?.message || response.status}`);
    }

    dingtalkAccessTokenCache.token = String(result.accessToken).trim();
    dingtalkAccessTokenCache.expiresAt = now + Math.max(60, Number(result.expireIn || 7200)) * 1000;
    return dingtalkAccessTokenCache.token;
}

async function exchangeDingTalkDownloadUrl(downloadCode) {
    const robotCode = getDingTalkRobotCode();
    if (!robotCode) {
        throw new Error('缺少 DINGTALK_APP_KEY，无法换取钉钉图片下载地址');
    }

    const token = await getDingTalkAccessToken();
    const response = await fetch(DINGTALK_MESSAGE_FILE_DOWNLOAD_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-acs-dingtalk-access-token': token,
        },
        body: JSON.stringify({
            downloadCode,
            robotCode,
        }),
    });
    const result = await response.json().catch(() => ({}));
    const downloadUrl = String(result?.downloadUrl || result?.data?.downloadUrl || '').trim();
    if (!response.ok || !downloadUrl) {
        throw new Error(`换取钉钉图片下载地址失败: ${result?.message || response.status}`);
    }

    return downloadUrl;
}

function inferImageExtension(contentType, sourceUrl) {
    const normalizedType = String(contentType || '').toLowerCase();
    if (normalizedType.includes('png')) {
        return '.png';
    }
    if (normalizedType.includes('jpeg') || normalizedType.includes('jpg')) {
        return '.jpg';
    }
    if (normalizedType.includes('gif')) {
        return '.gif';
    }
    if (normalizedType.includes('webp')) {
        return '.webp';
    }

    try {
        const pathname = new URL(String(sourceUrl || '')).pathname || '';
        const ext = path.extname(pathname).trim();
        return ext || '.png';
    } catch {
        return '.png';
    }
}

async function saveDingTalkImageToUploads(buffer, contentType, sourceUrl) {
    await mkdir(UPLOAD_DIR, { recursive: true });
    const ext = inferImageExtension(contentType, sourceUrl);
    const filename = `dingtalk-${Date.now()}-${randomUUID()}${ext}`;
    const filepath = path.join(UPLOAD_DIR, filename);
    await writeFile(filepath, buffer);
    return `${getQualityHubPublicBaseUrl()}/uploads/${filename}`;
}

async function downloadDingTalkImage(downloadCode) {
    const downloadUrl = await exchangeDingTalkDownloadUrl(downloadCode);
    const response = await fetch(downloadUrl);
    if (!response.ok) {
        throw new Error(`下载钉钉图片失败: HTTP ${response.status}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const contentType = response.headers.get('content-type') || 'image/png';
    return saveDingTalkImageToUploads(Buffer.from(arrayBuffer), contentType, downloadUrl);
}

async function collectMessageScreenshotRefs(message) {
    const downloadCodes = collectMessageScreenshotDownloadCodes(message);
    if (downloadCodes.length === 0) {
        return [];
    }

    const refs = [];
    for (const code of downloadCodes) {
        try {
            const url = await downloadDingTalkImage(code);
            if (url) {
                refs.push(url);
            }
        } catch (error) {
            console.warn('[dingtalk-guangdada] 图片下载失败:', error instanceof Error ? error.message : String(error));
        }
    }

    return Array.from(new Set(refs));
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

function isBotMentioned(message, normalizedText) {
    const text = normalizedText || '';
    const botMentionedInText = getBotNames().some((name) => text.includes(`@${name}`));
    const isInAtList = Boolean(message?.isInAtList);
    const chatbotUserId = String(message?.chatbotUserId || '').trim();
    const atUsers = Array.isArray(message?.atUsers) ? message.atUsers : [];
    const botMentionedInAtUsers = atUsers.some((item) => {
        const dingtalkId = String(item?.dingtalkId || item?.userId || item?.staffId || '').trim();
        return Boolean(dingtalkId && chatbotUserId && dingtalkId === chatbotUserId);
    });

    return {
        botMentionedInText,
        isInAtList,
        botMentionedInAtUsers,
        matched: isInAtList || botMentionedInText || botMentionedInAtUsers,
    };
}

function shouldHandleMessage(message, normalizedText) {
    const conversationType = String(message?.conversationType || '');
    const isGroup = conversationType === '2';
    const mentionState = isBotMentioned(message, normalizedText);

    if (!isGroup) {
        return {
            matched: Boolean((normalizedText || '').length > 0),
            reason: (normalizedText || '').length > 0 ? 'direct message' : 'empty direct message',
            isGroup,
            ...mentionState,
        };
    }

    return {
        matched: mentionState.matched,
        reason: mentionState.matched ? 'group @ bot' : 'group message without bot mention',
        isGroup,
        ...mentionState,
    };
}

function truncateReply(text) {
    if (text.length <= MAX_REPLY_LENGTH) {
        return text;
    }
    return `${text.slice(0, MAX_REPLY_LENGTH - 8).trimEnd()}\n\n...`;
}

function truncateReplyWithSuffix(mainText, suffixText) {
    const main = String(mainText || '').trim();
    const suffix = String(suffixText || '').trim();

    if (!suffix) {
        return truncateReply(main);
    }

    const combined = `${main}\n\n${suffix}`.trim();
    if (combined.length <= MAX_REPLY_LENGTH) {
        return combined;
    }

    const available = MAX_REPLY_LENGTH - suffix.length - 8;
    if (available <= 0) {
        return truncateReply(suffix);
    }

    return `${main.slice(0, available).trimEnd()}\n\n...\n\n${suffix}`;
}

function buildPingCodeActionHint(analysis) {
    if (analysis?.needsHuman && !analysis?.matched) {
        return '';
    }

    if (!analysis?.pingcodeDrafts?.issue || !analysis?.pingcodeDrafts?.requirement) {
        return '';
    }

    const suggestedModeLabel =
        analysis?.registerMode === 'issue'
            ? '系统当前更偏向“登记问题”'
            : analysis?.registerMode === 'requirement'
              ? '系统当前更偏向“转需求”'
              : '可手动选择提单方向';

    return [
        '可执行动作：',
        '1. 直接回复“登记问题”',
        '2. 直接回复“转需求”',
        `${suggestedModeLabel}，实际会沿用本次分析结果创建 PingCode 单。`,
    ].join('\n');
}

function buildReplyText(analysis) {
    const actionHint = buildPingCodeActionHint(analysis);
    const shouldHideActionHint = Boolean(analysis?.needsHuman && !analysis?.matched);

    // 优先使用结构化回复
    const structuredReply = String(analysis?.structuredReply?.text || '').trim();
    if (structuredReply) {
        return shouldHideActionHint
            ? truncateReply(structuredReply)
            : truncateReplyWithSuffix(structuredReply, actionHint);
    }

    const mainResult = String(
        analysis?.troubleshootingResult ||
            analysis?.answer ||
            analysis?.summary ||
            '已完成初步分析，请结合知识库继续核对。',
    ).trim();

    return shouldHideActionHint
        ? truncateReply(mainResult)
        : truncateReplyWithSuffix(mainResult, actionHint);
}

/** 针对机器人本身/对话质量的吐槽或追问，应走 OpenClaw，勿走逛答答知识库 */

function detectPingCodeAction(text) {
    const request = parsePingCodeActionRequest(text);
    return request ? request.mode : null;
}

/** 与 parsePingCodeActionRequest 指令集一致，用于首尾去指令行与末行识别 */
const PINGCODE_ISSUE_CMD_ALT = '登记问题|提问题|登记bug|登记缺陷|创建缺陷单|创建问题单';
const PINGCODE_REQ_CMD_ALT = '转需求|转为需求|提需求|创建需求单';

function buildPingCodeInstructionLineMatcher() {
    const botNames = getBotNames().map((name) => escapeRegExp(name));
    const botAlt = botNames.length ? botNames.join('|') : '逛逛助手|逛答答';
    const cmdAlt = `${PINGCODE_ISSUE_CMD_ALT}|${PINGCODE_REQ_CMD_ALT}`;
    return function isPingCodeInstructionLine(line) {
        const lineNorm = String(line || '')
            .replace(/\s+/g, ' ')
            .trim();
        return (
            new RegExp(`^(?:✅\\s*)?(?:${cmdAlt})\\s*$`, 'i').test(lineNorm) ||
            new RegExp(`^(?:✅\\s*)?@(?:${botAlt})\\s*(?:✅\\s*)?(?:${cmdAlt})\\s*$`, 'i').test(lineNorm) ||
            new RegExp(`^(?:✅\\s*)?(?:${botAlt})\\s+(?:✅\\s*)?(?:${cmdAlt})\\s*$`, 'i').test(lineNorm)
        );
    };
}

/** 从指令行判断登记问题 vs 转需求（须与 isPingCodeInstructionLine 为同一行时配套使用；不用 \\b，避免中文词尾匹配失败） */
function parsePingCodeInstructionModeFromLine(line) {
    const lineNorm = String(line || '')
        .replace(/\s+/g, ' ')
        .trim();
    const stripped = lineNorm.replace(/^@\S+\s+/, '').replace(
        new RegExp(`^(?:✅\\s*)?(?:${getBotNames().map(escapeRegExp).join('|')})\\s+`, 'i'),
        '',
    ).trim();
    if (new RegExp(`^(?:✅\\s*)?(?:${PINGCODE_REQ_CMD_ALT})$`, 'i').test(stripped)) {
        return 'requirement';
    }
    if (new RegExp(`^(?:✅\\s*)?(?:${PINGCODE_ISSUE_CMD_ALT})$`, 'i').test(stripped)) {
        return 'issue';
    }
    return null;
}

/**
 * 去掉消息开头的「@机器人 登记问题」等指令行（与 {@link stripTrailingPingCodeCommand} 成对，兼容合并顺序）。
 */
function stripLeadingPingCodeCommand(text) {
    const isPingCodeInstructionLine = buildPingCodeInstructionLineMatcher();
    const lines = String(text || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
    while (lines.length > 0) {
        const first = lines[0];
        if (isPingCodeInstructionLine(first)) {
            lines.shift();
            continue;
        }
        break;
    }
    return lines.join('\n').trim();
}

/**
 * 去掉消息末尾的「@机器人 登记问题」等指令行，用于同一条消息里先写反馈、最后一行点登记的场景。
 */
function stripTrailingPingCodeCommand(text) {
    const isPingCodeInstructionLine = buildPingCodeInstructionLineMatcher();
    const lines = String(text || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
    while (lines.length > 0) {
        const last = lines[lines.length - 1];
        if (isPingCodeInstructionLine(last)) {
            lines.pop();
            continue;
        }
        break;
    }
    return lines.join('\n').trim();
}

function mergeScreenshotRefLists(a, b) {
    const out = [];
    const seen = new Set();
    for (const list of [a, b]) {
        if (!Array.isArray(list)) {
            continue;
        }
        for (const item of list) {
            const u = String(item || '').trim();
            if (!u || seen.has(u)) {
                continue;
            }
            seen.add(u);
            out.push(u);
        }
    }
    return out;
}

/**
 * 生成 PingCode 工单正文用的原始反馈文本。
 * 优先本条去掉指令后的正文；会话快照仅当 commandOnly（单独发指令沿用分析）时使用，避免与历史草稿/上一轮卖家串单。
 */
function resolvePingCodeTicketRawText(actionRequest, message, cleanedText, rawText, conversationAnalysis) {
    const minBody = 4;
    const base = String(cleanedText || rawText || '').trim();
    const stripped = stripTrailingPingCodeCommand(stripLeadingPingCodeCommand(base));

    if (stripped.length >= minBody) {
        return stripped;
    }

    const explicit = String(actionRequest?.issueText || '').trim();
    if (explicit.length >= minBody) {
        return explicit;
    }

    const commandOnly = Boolean(actionRequest?.commandOnly);
    if (!commandOnly) {
        return '';
    }

    const snapRaw = String(conversationAnalysis?.rawText || '').trim();
    if (snapRaw.length >= minBody) {
        return snapRaw;
    }

    return '';
}

function parsePingCodeActionRequest(text) {
    const raw = String(text || '').trim();
    if (!raw) {
        return null;
    }

    const lines = raw
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
    const isInstr = buildPingCodeInstructionLineMatcher();

    /** 末行即指令：正文为前几行（避免问题描述里抢先出现「登记问题」子串导致误截） */
    if (lines.length >= 1) {
        const last = lines[lines.length - 1];
        if (isInstr(last)) {
            const mode = parsePingCodeInstructionModeFromLine(last);
            if (mode) {
                const body = lines.slice(0, -1).join('\n').trim();
                return {
                    mode,
                    issueText: body,
                    commandOnly: body.length === 0,
                };
            }
        }
    }

    /** 全文取「最后一次」匹配的指令（兼容单行或指令不在末行） */
    const commandPatterns = [
        {
            mode: 'issue',
            pattern: /(登记问题|提问题|登记bug|登记缺陷|创建缺陷单|创建问题单)\s*/i,
        },
        {
            mode: 'requirement',
            pattern: /(转需求|转为需求|提需求|创建需求单)\s*/i,
        },
    ];

    let best = null;
    for (const item of commandPatterns) {
        const re = new RegExp(item.pattern.source, item.pattern.flags.includes('g') ? item.pattern.flags : `g${item.pattern.flags}`);
        let m;
        while ((m = re.exec(raw)) !== null) {
            if (!best || m.index >= best.index) {
                best = { mode: item.mode, index: m.index, len: m[0].length };
            }
        }
    }

    if (!best) {
        return null;
    }

    const issueText = raw
        .slice(best.index + best.len)
        .replace(/^[:：\s-]+/, '')
        .trim();
    return {
        mode: best.mode,
        issueText,
        commandOnly: issueText.length === 0,
    };
}

function detectPingCodeActionRequestFromMessage(message, cleanedText) {
    const direct = parsePingCodeActionRequest(cleanedText);
    if (direct) {
        return direct;
    }

    const candidates = [];
    collectNestedStringCandidates(message, '', candidates, 0);
    const minBody = 4;
    const bodyFromCurrentMessage = stripTrailingPingCodeCommand(
        stripLeadingPingCodeCommand(String(cleanedText || '').trim()),
    );

    for (const item of candidates) {
        const request = parsePingCodeActionRequest(item.text);
        if (request) {
            /** 嵌套字段里仅用于识别「登记问题/转需求」指令；正文 issueText 只来自当前消息，不采信 JSON 内其它字符串 */
            if (bodyFromCurrentMessage.length >= minBody) {
                return {
                    mode: request.mode,
                    issueText: bodyFromCurrentMessage,
                    commandOnly: false,
                };
            }
            return {
                mode: request.mode,
                issueText: '',
                commandOnly: true,
            };
        }
    }

    return null;
}

function collectNestedStringCandidates(value, path, out, depth) {
    if (depth > 8 || value == null) {
        return;
    }

    if (typeof value === 'string') {
        out.push({ path, text: value });
        return;
    }

    if (Array.isArray(value)) {
        value.forEach((item, index) => {
            collectNestedStringCandidates(item, `${path}[${index}]`, out, depth + 1);
        });
        return;
    }

    if (typeof value !== 'object') {
        return;
    }

    Object.entries(value).forEach(([key, item]) => {
        const nextPath = path ? `${path}.${key}` : key;
        collectNestedStringCandidates(item, nextPath, out, depth + 1);
    });
}

function createConversationAnalysisSnapshot(message, analysis, screenshotRefs = []) {
    const snapshot = {
        createdAt: Date.now(),
        rawText: String(analysis?.report?.rawText || '').trim(),
        summary: String(analysis?.summary || '').trim(),
        pingcodeDrafts: analysis?.pingcodeDrafts,
        screenshotRefs: Array.isArray(screenshotRefs) ? [...screenshotRefs] : [],
        lastSubmitted: null,
    };

    const key = getConversationStateKey(message);
    if (key && analysis?.pingcodeDrafts?.issue && analysis?.pingcodeDrafts?.requirement) {
        conversationActionState.set(key, snapshot);
    }

    return snapshot;
}

function rememberConversationAnalysis(message, analysis, screenshotRefs = []) {
    cleanupConversationActionState();
    const key = getConversationStateKey(message);
    if (!key || !analysis?.pingcodeDrafts?.issue || !analysis?.pingcodeDrafts?.requirement) {
        return;
    }

    conversationActionState.set(key, createConversationAnalysisSnapshot(message, analysis, screenshotRefs));
}

function getConversationStateKey(message) {
    const conversationId = String(message?.conversationId || '').trim();
    const senderKey = [
        message?.senderStaffId,
        message?.senderId,
        message?.staffId,
        message?.senderNick,
    ]
        .map((item) => String(item || '').trim())
        .find(Boolean);

    if (!conversationId) {
        return '';
    }

    return senderKey ? `${conversationId}::${senderKey}` : conversationId;
}

function cleanupConversationActionState() {
    const now = Date.now();
    for (const [key, value] of conversationActionState.entries()) {
        if (!value || now - value.createdAt > PINGCODE_ACTION_STATE_TTL_MS) {
            conversationActionState.delete(key);
        }
    }
}

function getConversationAnalysis(message) {
    cleanupConversationActionState();
    const key = getConversationStateKey(message);
    if (!key) {
        return null;
    }

    const state = conversationActionState.get(key) || null;
    if (!state) {
        return null;
    }

    if (Date.now() - state.createdAt > PINGCODE_ACTION_STATE_TTL_MS) {
        conversationActionState.delete(key);
        return null;
    }

    return state;
}

function markConversationSubmission(message, mode, draftTitle, resultStatus, ticketRef) {
    const key = getConversationStateKey(message);
    if (!key) {
        return;
    }

    const state = conversationActionState.get(key);
    if (!state) {
        return;
    }

    state.lastSubmitted = {
        mode,
        draftTitle,
        resultStatus,
        ticketRef,
        createdAt: Date.now(),
    };
    conversationActionState.set(key, state);
}

function isDuplicatePingCodeSubmission(state, mode, draftTitle) {
    const lastSubmitted = state?.lastSubmitted;
    if (!lastSubmitted) {
        return false;
    }

    return (
        lastSubmitted.mode === mode &&
        lastSubmitted.resultStatus === 'success' &&
        lastSubmitted.draftTitle === draftTitle &&
        Date.now() - lastSubmitted.createdAt <= PINGCODE_ACTION_DEDUP_WINDOW_MS
    );
}

function getMessageSubmitterId(message) {
    return [
        message?.senderStaffId,
        message?.senderId,
        message?.staffId,
    ]
        .map((item) => String(item || '').trim())
        .find(Boolean) || '';
}

function collectDingTalkSenderStaffIds(message) {
    const ids = [
        message?.senderStaffId,
        message?.senderId,
        message?.staffId,
    ]
        .map((item) => String(item || '').trim())
        .filter(Boolean);
    return Array.from(new Set(ids));
}

async function createPingCodeTicket(params) {
    const message = params?.message;
    const submitterId = getMessageSubmitterId(message);
    const dingTalkSenderStaffIds = collectDingTalkSenderStaffIds(message);
    const senderNick = String(message?.senderNick || message?.senderName || '').trim();
    const response = await fetch(`${getQualityHubBaseUrl()}/api/guangdada/pingcode`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(
            params?.rawText
                ? {
                      mode: params.mode,
                      rawText: params.rawText,
                      screenshotRefs: Array.isArray(params.screenshotRefs) ? params.screenshotRefs : [],
                      submitterId,
                      dingTalkSenderStaffIds,
                      senderNick,
                      create: true,
                  }
                : {
                      ...params.draft,
                      submitterId,
                      dingTalkSenderStaffIds,
                      senderNick,
                      create: true,
                  },
        ),
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
        const message = result?.error || `HTTP ${response.status}`;
        throw new Error(message);
    }

    if (!result?.data) {
        throw new Error(result?.error || 'PingCode 返回缺少 data');
    }

    console.log(
        '[dingtalk-guangdada] PingCode 原始返回:',
        JSON.stringify(result).slice(0, 1200),
    );
    return result;
}

function resolvePingCodeTicketNode(result) {
    const raw = result?.data?.data;
    const candidateNodes = collectPingCodeSearchObjects(result);

    return (
        candidateNodes.find((item) =>
            [
                item?.whole_identifier,
                item?.wholeIdentifier,
                item?.identifier,
                item?.ticket_key,
                item?.ticketKey,
                item?.id,
                item?._id,
                item?.ticket_id,
                item?.ticketId,
                item?.url,
                item?.ticket_url,
                item?.ticketUrl,
                item?.web_url,
                item?.webUrl,
                item?.ship_ticket_url,
                item?.shipTicketUrl,
                item?.short_id,
                item?.shortId,
                item?.item_id,
                item?.itemId,
            ].some((value) => isUsefulPingCodeValue(value)),
        ) || (raw && typeof raw === 'object' ? raw : {})
    );
}

function collectPingCodeSearchObjects(result) {
    const raw = result?.data?.data;
    const roots = [raw?.data, raw?.result, raw?.ticket, raw?.item, raw];
    const seen = new Set();
    const objects = [];

    for (const item of roots) {
        collectPingCodeNestedObjects(item, objects, seen, 0);
    }

    return objects;
}

function collectPingCodeNestedObjects(value, out, seen, depth) {
    if (depth > 5 || value == null) {
        return;
    }

    if (Array.isArray(value)) {
        value.forEach((item) => {
            collectPingCodeNestedObjects(item, out, seen, depth + 1);
        });
        return;
    }

    if (typeof value !== 'object') {
        return;
    }

    if (seen.has(value)) {
        return;
    }
    seen.add(value);
    out.push(value);

    Object.values(value).forEach((item) => {
        collectPingCodeNestedObjects(item, out, seen, depth + 1);
    });
}

function pickPingCodeField(objects, keys, predicate) {
    for (const item of objects) {
        for (const key of keys) {
            const value = item?.[key];
            if (predicate(value)) {
                return String(value).trim();
            }
        }
    }
    return '';
}

function isUsefulPingCodeValue(value) {
    const text = String(value || '').trim();
    if (!text) {
        return false;
    }
    if (/^\d+$/.test(text)) {
        return false;
    }
    if (text.startsWith('$:')) {
        return false;
    }
    return true;
}

function isUsefulPingCodeId(value) {
    const text = String(value || '').trim();
    return Boolean(text) && !text.startsWith('$:') && /^[A-Za-z0-9_-]{4,64}$/.test(text);
}

function extractPingCodeTicketRef(result) {
    return pickPingCodeField(
        collectPingCodeSearchObjects(result),
        [
            'whole_identifier',
            'wholeIdentifier',
            'identifier',
            'ticket_key',
            'ticketKey',
            'key',
            'item_key',
            'itemKey',
        ],
        isUsefulPingCodeValue,
    );
}

function extractPingCodeTicketTitle(result) {
    const payloadTitle = String(result?.data?.payload?.title || '').trim();
    if (payloadTitle) {
        return payloadTitle;
    }

    return pickPingCodeField(
        collectPingCodeSearchObjects(result),
        ['title', 'name', 'subject'],
        isUsefulPingCodeValue,
    );
}

function extractPingCodeTicketUrl(result) {
    const objects = collectPingCodeSearchObjects(result);
    const directUrl = pickPingCodeField(
        objects,
        [
            'url',
            'web_url',
            'webUrl',
            'ticket_url',
            'ticketUrl',
            'ship_ticket_url',
            'shipTicketUrl',
            'link',
            'href',
        ],
        (value) => /^https?:\/\//i.test(String(value || '').trim()),
    );

    if (directUrl) {
        return directUrl;
    }

    const ticketId = pickPingCodeField(
        objects,
        [
            'short_id',
            'shortId',
            'id',
            '_id',
            'ticket_id',
            'ticketId',
            'item_id',
            'itemId',
            'issue_id',
            'issueId',
            'work_item_id',
            'workItemId',
        ],
        isUsefulPingCodeId,
    );

    if (ticketId) {
        return `${getPingCodeWebBase()}/ship/tickets/${encodeURIComponent(ticketId)}`;
    }

    const ticketRef = extractPingCodeTicketRef(result);
    return ticketRef ? `${getPingCodeWebBase()}/pjm/items/${encodeURIComponent(ticketRef)}` : '';
}

function buildPingCodeResultReply(mode, result) {
    const actionLabel = mode === 'issue' ? '登记问题' : '转需求';
    const data = result?.data || {};
    const ticketRef = extractPingCodeTicketRef(result);
    const ticketTitle = extractPingCodeTicketTitle(result);
    const ticketUrl = extractPingCodeTicketUrl(result);
    const missing = Array.isArray(data?.missing) ? data.missing.filter(Boolean) : [];
    const authMode = String(data?.authMode || '').trim();
    const errorMessage =
        String(data?.error || result?.error || '').trim() ||
        String(data?.data?.message || '').trim();

    if (data.status === 'success') {
        const lines = ['已创建成功'];
        if (ticketUrl) {
            lines.push(ticketUrl);
        }
        if (ticketRef || ticketTitle) {
            lines.push(`${ticketRef ? `#${ticketRef}` : ''}${ticketRef && ticketTitle ? '  ' : ''}${ticketTitle}`.trim());
        }
        return lines.join('\n');
    }

    if (data.status === 'preview') {
        const lines = [`⚠️ “${actionLabel}”暂未真正创建 PingCode 单，当前只生成了提单草稿。`];
        if (ticketTitle) {
            lines.push(`标题：${ticketTitle}`);
        }
        if (missing.length > 0) {
            lines.push(`缺少配置：${missing.join('、')}`);
        }
        if (authMode === 'missing') {
            lines.push('当前缺少可用的 PingCode 鉴权信息。');
        }
        lines.push('请补齐配置后，再回复同样的动作重新提交。');
        return lines.join('\n');
    }

    return [
        `❌ “${actionLabel}”提交 PingCode 失败。`,
        errorMessage || '未拿到明确错误信息，请检查 quality-hub / PingCode 日志。',
    ].join('\n');
}

/** 检查是否是询问 PingCode 能力的问题 */
function isPingCodeCapabilityQuestion(text) {
    const t = String(text || '').trim().toLowerCase();
    const keywords = [
        'pingcode', '提单', '提 bug', '提缺陷', '创建缺陷',
        'pingcode 能力', 'pingcode 集成', 'pingcode 插件'
    ];
    return keywords.some(k => t.includes(k.toLowerCase()));
}

/** 构建 PingCode 能力回复 */
function buildPingCodeCapabilityReply() {
    return `✅ 我具备 PingCode 提单能力！

**当前配置状态：**
- ✅ PingCode OAuth 已配置
- ✅ API 地址：https://pingcode.intra.gaoding.com
- ✅ Cookie 认证已设置
- ✅ 逛答答 -> PingCode 提单集成完成

**使用方式：**
1. **先分析问题** - 直接 @我发送问题原文
2. **登记问题** - 在分析结果后回复 \`登记问题\`
3. **转需求** - 在分析结果后回复 \`转需求\`

**注意事项：**
- 如果遇到 401 Unauthorized 错误，说明 Cookie 已过期，需要重新登录 PingCode 并更新 Cookie
- 提单功能会沿用最近一次问题分析结果，方向与 QA 工作室页面中的“登记问题 / 转需求”按钮保持一致`;
}

function isLikelyMetaAboutAssistant(text) {
    const t = String(text || '').trim();
    if (!t) {
        return false;
    }
    const metaPatterns = [
        /为什么不能回答/,
        /为什么(不|没)(能|有)回答/,
        /为什么.*回答.*问题/,
        /(你|您).{0,6}(智能|笨|傻|差)/,
        /(答非所问|听不懂|说人话|不好用)/,
        /回答不了/,
        /连.{0,8}都(不|没)(会|能)回答/,
        /不能回答.{0,6}问题/,
        /(不会|没法)回答/,
    ];
    return metaPatterns.some((re) => re.test(t));
}

function isTroubleshootingQuestion(text) {
    if (isLikelyMetaAboutAssistant(text)) {
        return false;
    }
    const normalized = text.toLowerCase();
    return TROUBLESHOOTING_KEYWORDS.some((keyword) =>
        normalized.includes(keyword.toLowerCase()),
    );
}

function parseExecutionRequest(text) {
    const normalized = String(text || '').trim();
    const matchedPrefix = getOpenClawPrefixes().find((prefix) =>
        normalized.toLowerCase().startsWith(prefix.toLowerCase()),
    );

    if (!matchedPrefix) {
        // 未带 #hermes/#openclaw 等前缀：命中问题类关键词 → 逛答答；否则统一深度分析 Agent
        const isTroubleshooting = isTroubleshootingQuestion(normalized);
        return {
            mode: isTroubleshooting ? 'knowledge' : 'openclaw',
            cleanedText: normalized,
            triggerPrefix: '',
            isTroubleshooting,
        };
    }

    const cleanedText = normalized
        .slice(matchedPrefix.length)
        .replace(/^[:：\s-]+/, '')
        .trim();

    return {
        mode: 'openclaw',
        cleanedText,
        triggerPrefix: matchedPrefix,
        isTroubleshooting: false,
    };
}

async function analyzeByQualityHub(text, mode = 'knowledge', screenshotRefs = []) {
    const url = `${getQualityHubBaseUrl()}${DEFAULT_ANALYZE_PATH}`;
    let lastError = null;

    for (let attempt = 1; attempt <= 2; attempt += 1) {
        try {
            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    text,
                    mode,
                    screenshotRefs,
                }),
            });

            if (!response.ok) {
                const errorText = await response.text();
                throw buildQualityHubAnalyzeError(response.status, errorText);
            }

            const result = await response.json();
            if (!result?.success || !result?.data) {
                throw new Error(
                    `quality-hub analyze failed: ${summarizeQualityHubErrorText(
                        JSON.stringify(result),
                    )}`,
                );
            }

            return result.data;
        } catch (error) {
            lastError = error;
            if (attempt >= 2 || !shouldRetryQualityHubAnalyze(error)) {
                throw error;
            }
            await waitMs(800);
        }
    }

    throw lastError || new Error('quality-hub analyze failed');
}

function buildQualityHubAnalyzeError(status, bodyText) {
    const summary = summarizeQualityHubErrorText(bodyText);
    return new Error(`quality-hub analyze failed: ${status} ${summary}`);
}

function summarizeQualityHubErrorText(text) {
    const raw = String(text || '').trim();
    if (!raw) {
        return 'empty response';
    }

    if (isLikelyHtmlResponse(raw)) {
        const titleMatch = raw.match(/<title[^>]*>([^<]+)<\/title>/i);
        if (titleMatch?.[1]) {
            return `HTML error page: ${titleMatch[1].trim()}`;
        }

        const preMatch = raw.match(/<pre[^>]*>([\s\S]*?)<\/pre>/i);
        if (preMatch?.[1]) {
            const preText = stripHtml(preMatch[1]).replace(/\s+/g, ' ').trim();
            if (preText) {
                return truncateErrorText(preText);
            }
        }

        const bodyText = stripHtml(raw).replace(/\s+/g, ' ').trim();
        return truncateErrorText(bodyText || 'HTML error page');
    }

    return truncateErrorText(raw.replace(/\s+/g, ' '));
}

function isLikelyHtmlResponse(text) {
    return /<!doctype html>|<html[\s>]/i.test(String(text || ''));
}

function stripHtml(text) {
    return String(text || '')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&amp;/gi, '&');
}

function shouldRetryQualityHubAnalyze(error) {
    const message = String(error?.message || error || '');
    return (
        /quality-hub analyze failed: 5\d{2}/i.test(message) ||
        /HTML error page/i.test(message) ||
        /fetch failed/i.test(message) ||
        /ECONNREFUSED|ECONNRESET|ETIMEDOUT|EPIPE/i.test(message)
    );
}

function waitMs(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function truncateErrorText(text, maxLength = 220) {
    const normalized = String(text || '').trim();
    if (normalized.length <= maxLength) {
        return normalized;
    }
    return `${normalized.slice(0, maxLength - 3).trimEnd()}...`;
}

/**
 * OpenClaw 远程/CLI 目前只接收纯文本 message；逛答答知识库模式会把 screenshotRefs 单独传给 /api/guangdada/analyze，
 * 但 OpenClaw 分支历史上未拼接附图 URL，Agent 侧（尤其远程 webchat）看不到图，会误报「图片没传过来」。
 * 将钉钉侧已下载到 public/uploads 的公网可访问链接附在文末，便于模型读取或自行拉取。
 */
function appendScreenshotRefsToOpenClawMessage(text, screenshotRefs) {
    const base = String(text || '');
    const refs = Array.isArray(screenshotRefs)
        ? screenshotRefs.map((r) => String(r || '').trim()).filter(Boolean)
        : [];
    if (refs.length === 0) {
        return base;
    }
    const lines = [
        base,
        '',
        '---',
        '（以下为钉钉消息中的附图链接，已由机器人从钉钉 downloadCode 换链并暂存；请结合正文理解。若飞牛/OpenClaw 拉不到图，请设环境变量 QUALITY_HUB_PUBLIC_URL 为内网可访问的 quality-hub 根地址，勿用 127.0.0.1）',
        ...refs.map((url, i) => `${i + 1}. ${url}`),
    ];
    return lines.join('\n');
}

async function chatWithOpenClawAgent(message, screenshotRefs = []) {
    const augmented = appendScreenshotRefsToOpenClawMessage(message, screenshotRefs);
    const timeoutSec = 120;
    const hasTrimRemoteChatUrl = String(process.env.GUANGDADA_OPENCLAW_REMOTE_CHAT_URL || '')
        .trim()
        .includes('/app/trim-openclaw/');
    // 默认先走 Next /api/openclaw/chat（与本机 dev 一致时更稳）；仅 CLI 时设 DINGTALK_OPENCLAW_USE_API=0。
    // 但飞牛 trim-openclaw 已接入 WS fallback，直调 invokeOpenClawAgent 更稳，避免本机 Next dev 的 ws 打包差异。
    const preferApi =
        process.env.DINGTALK_OPENCLAW_USE_API !== '0' && !hasTrimRemoteChatUrl;

    async function tryHttp() {
        const headers = {
            'Content-Type': 'application/json',
        };
        const token = String(process.env.GUANGDADA_OPENCLAW_REMOTE_BEARER || '').trim();
        if (token) {
            headers.Authorization = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
        }
        const forwardCookie = String(process.env.GUANGDADA_OPENCLAW_REMOTE_COOKIE || '').trim();
        if (forwardCookie) {
            headers['X-Guangdada-Remote-Cookie'] = forwardCookie;
        }
        if (token) {
            headers['X-Guangdada-Remote-Bearer'] = token.startsWith('Bearer ')
                ? token
                : `Bearer ${token}`;
        }
        const response = await fetch(getOpenClawChatPostUrl(), {
            method: 'POST',
            headers,
            body: JSON.stringify({
                message: augmented,
                timeoutSec,
            }),
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`HTTP ${response.status} ${errorText.slice(0, 160)}`);
        }

        const result = await response.json();
        if (result?.success && typeof result?.data?.text === 'string' && result.data.text.trim()) {
            return result.data.text.trim();
        }

        throw new Error(`openclaw API: ${JSON.stringify(result).slice(0, 200)}`);
    }

    async function tryCli() {
        const direct = await invokeOpenClawAgent({ message: augmented, timeoutSec });
        const text = typeof direct.text === 'string' ? direct.text.trim() : '';
        if (!text) {
            throw new Error('OpenClaw CLI 返回为空');
        }
        return text;
    }

    const first = preferApi ? tryHttp : tryCli;
    const second = preferApi ? tryCli : tryHttp;

    try {
        return await first();
    } catch (error) {
        console.warn(
            '[dingtalk-guangdada] OpenClaw 首次调用失败，尝试备用通道:',
            error instanceof Error ? error.message : String(error),
        );
        return await second();
    }
}

function normalizeReplyMentions(mentions) {
    if (!Array.isArray(mentions)) {
        return [];
    }

    const seen = new Set();
    return mentions
        .map((item) => ({
            name: String(item?.name || '').trim(),
            userId: String(item?.userId || '').trim(),
        }))
        .filter((item) => item.name && item.userId)
        .filter((item) => {
            const key = `${item.name}::${item.userId}`;
            if (seen.has(key)) {
                return false;
            }
            seen.add(key);
            return true;
        });
}

function buildReplyPayload(text, mentions = []) {
    const normalizedMentions = normalizeReplyMentions(mentions);
    const content = String(text || '').trim();

    if (Array.isArray(mentions) && mentions.length > 0 && normalizedMentions.length === 0) {
        console.warn(
            '[dingtalk-guangdada] 分析结果包含人工接手人，但缺少可用于钉钉 @ 的 userId；请配置 GUANGDADA_MANUAL_OWNER_USER_ID',
        );
    }

    if (normalizedMentions.length === 0) {
        return {
            msgtype: 'text',
            text: {
                content,
            },
        };
    }

    return {
        msgtype: 'text',
        text: {
            content,
        },
        at: {
            atUserIds: normalizedMentions.map((item) => item.userId),
            isAtAll: false,
        },
    };
}

async function replyBySessionWebhook(message, text, mentions = []) {
    const webhook = String(message?.sessionWebhook || '').trim();
    if (!webhook) {
        throw new Error('missing sessionWebhook');
    }

    const payload = buildReplyPayload(text, mentions);
    const response = await fetch(webhook, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`session webhook reply failed: ${response.status} ${errorText}`);
    }

    return response.json().catch(() => ({}));
}

async function processDingTalkRobotMessage(message) {
    const rawText = normalizeMessageText(message);
    const handleDecision = shouldHandleMessage(message, rawText);
    const cleanedText = stripBotMentions(rawText);
    const screenshotRefs = await collectMessageScreenshotRefs(message);
    const debugStream = process.env.DINGTALK_STREAM_DEBUG === '1' || process.env.DINGTALK_STREAM_DEBUG === 'true';
    if (debugStream) {
        const m = unwrapDingTalkRobotPayload(message);
        const codes = collectMessageScreenshotDownloadCodes(message);
        console.log('[dingtalk-guangdada] 消息摘要', {
            msgtype: m?.msgtype,
            downloadCodeCount: codes.length,
            screenshotRefCount: screenshotRefs.length,
        });
    }
    if (String(rawText || '').includes('已粘贴图片') && screenshotRefs.length === 0) {
        console.warn(
            '[dingtalk-guangdada] 文案含「已粘贴图片」但未得到附图 URL：请检查消息是否包含 pictureDownloadCode/downloadCode（钉钉网页版/部分客户端可能不下发）；或换取图片失败（见上方「图片下载失败」日志）。',
        );
    }
    const pingCodeActionRequest = detectPingCodeActionRequestFromMessage(message, cleanedText);
    const executionRequest = parseExecutionRequest(
        pingCodeActionRequest ? cleanedText || rawText || '登记问题' : cleanedText,
    );
    const pingCodeAction = pingCodeActionRequest?.mode || null;

    if (!handleDecision.matched || (!executionRequest.cleanedText && !pingCodeActionRequest)) {
        if (
            handleDecision.matched &&
            executionRequest.mode === 'openclaw' &&
            !pingCodeActionRequest &&
            message?.sessionWebhook
        ) {
            const replyText = `请在 ${executionRequest.triggerPrefix || '#hermes'} 后补充需要 Hermes 处理的内容。`;
            const replyResult = await replyBySessionWebhook(message, replyText);
            return {
                handled: true,
                reason: 'openclaw trigger without content',
                rawText,
                cleanedText,
                executionRequest,
                replyText,
                replyResult,
            };
        }

        return {
            handled: false,
            reason: !handleDecision.matched ? handleDecision.reason : 'message text empty after stripping bot mention',
            rawText,
            cleanedText,
            executionRequest,
            handleDecision,
        };
    }

    let replyText;
    let replyMentions = [];

    // 特殊处理：PingCode 能力查询
    if (isPingCodeCapabilityQuestion(executionRequest.cleanedText)) {
        replyText = buildPingCodeCapabilityReply();
        const replyResult = await replyBySessionWebhook(message, replyText);
        return {
            handled: true,
            rawText,
            cleanedText: executionRequest.cleanedText,
            executionRequest,
            replyText,
            replyResult,
        };
    }

    // 根据模式选择处理方式
    console.log('[dingtalk-guangdada] 处理模式:', executionRequest.mode, '内容:', executionRequest.cleanedText);
    if (executionRequest.mode === 'knowledge') {
        if (pingCodeAction) {
            const conversationAnalysis = getConversationAnalysis(message);
            const ticketRawText = resolvePingCodeTicketRawText(
                pingCodeActionRequest,
                message,
                executionRequest.cleanedText,
                rawText,
                conversationAnalysis,
            );
            const draft = conversationAnalysis?.pingcodeDrafts?.[pingCodeAction];

            if (!ticketRawText && !draft?.title) {
                replyText = [
                    `当前没有可直接执行“${pingCodeAction === 'issue' ? '登记问题' : '转需求'}”的可用正文。`,
                    '请发送包含「店铺/宝贝/问题描述」的原文，或单独一行写「登记问题」沿用上一轮分析结果。',
                ].join('\n');
                const replyResult = await replyBySessionWebhook(message, replyText);
                return {
                    handled: true,
                    rawText,
                    cleanedText: executionRequest.cleanedText,
                    executionRequest,
                    replyText,
                    replyResult,
                    pingCodeAction,
                    reason: 'missing pingcode body',
                };
            }

            if (!ticketRawText && draft?.title && !pingCodeActionRequest?.commandOnly) {
                replyText = [
                    '为避免工单与「本条消息」不符，在未解析出本条可提单正文时，不会沿用历史分析草稿。',
                    '请在同一气泡内写清店铺/宝贝/问题描述后再发「登记问题」，或先发问题触发逛答答分析后，再单独一行发「登记问题」沿用上一轮结果。',
                ].join('\n');
                const replyResult = await replyBySessionWebhook(message, replyText);
                return {
                    handled: true,
                    rawText,
                    cleanedText: executionRequest.cleanedText,
                    executionRequest,
                    replyText,
                    replyResult,
                    pingCodeAction,
                    reason: 'stale pingcode draft blocked',
                };
            }

            if (!ticketRawText && (!draft?.title || !draft?.description)) {
                replyText = '当前分析结果未生成可用的 PingCode 草稿，请重新发送问题原文后再试。';
                const replyResult = await replyBySessionWebhook(message, replyText);
                return {
                    handled: true,
                    rawText,
                    cleanedText: executionRequest.cleanedText,
                    executionRequest,
                    replyText,
                    replyResult,
                    pingCodeAction,
                    reason: 'missing pingcode draft',
                };
            }

            if (draft && isDuplicatePingCodeSubmission(conversationAnalysis, pingCodeAction, draft.title)) {
                const lastRef = String(conversationAnalysis.lastSubmitted?.ticketRef || '').trim();
                replyText = [
                    `刚刚已经执行过“${pingCodeAction === 'issue' ? '登记问题' : '转需求'}”。`,
                    lastRef ? `最近一次单据标识：${lastRef}` : '如需再次提单，请先重新分析或补充新的问题信息。',
                ].join('\n');
                const replyResult = await replyBySessionWebhook(message, replyText);
                return {
                    handled: true,
                    rawText,
                    cleanedText: executionRequest.cleanedText,
                    executionRequest,
                    replyText,
                    replyResult,
                    pingCodeAction,
                    reason: 'duplicate pingcode action',
                };
            }

            console.log('[dingtalk-guangdada] 执行 PingCode 动作:', pingCodeAction);
            try {
                const combinedScreenshotRefs = mergeScreenshotRefLists(
                    conversationAnalysis?.screenshotRefs,
                    screenshotRefs,
                );
                const pingCodeResult = await createPingCodeTicket(
                    ticketRawText
                        ? {
                              mode: pingCodeAction,
                              rawText: ticketRawText,
                              screenshotRefs: combinedScreenshotRefs,
                              message,
                          }
                        : {
                              draft,
                              message,
                          },
                );
                replyText = buildPingCodeResultReply(pingCodeAction, pingCodeResult);
                markConversationSubmission(
                    message,
                    pingCodeAction,
                    extractPingCodeTicketTitle(pingCodeResult) || draft?.title || '',
                    pingCodeResult?.data?.status || '',
                    extractPingCodeTicketRef(pingCodeResult),
                );
                const replyResult = await replyBySessionWebhook(message, replyText);
                return {
                    handled: true,
                    rawText,
                    cleanedText: executionRequest.cleanedText,
                    executionRequest,
                    replyText,
                    replyResult,
                    pingCodeAction,
                    pingCodeResult,
                };
            } catch (error) {
                const detail = error instanceof Error ? error.message : String(error);
                console.error('[dingtalk-guangdada] PingCode 提单失败:', detail);
                replyText = [
                    `❌ “${pingCodeAction === 'issue' ? '登记问题' : '转需求'}”提交失败。`,
                    detail,
                ].join('\n');
                const replyResult = await replyBySessionWebhook(message, replyText);
                return {
                    handled: true,
                    rawText,
                    cleanedText: executionRequest.cleanedText,
                    executionRequest,
                    replyText,
                    replyResult,
                    pingCodeAction,
                    reason: 'pingcode submit failed',
                };
            }
        }

        // 问题分析模式：走逛答答分析链路
        console.log('[dingtalk-guangdada] 调用问题分析链路');
        const analysis = await analyzeByQualityHub(
            executionRequest.cleanedText,
            executionRequest.mode,
            screenshotRefs,
        );
        rememberConversationAnalysis(message, analysis, screenshotRefs);
        replyText = buildReplyText(analysis);
        replyMentions = Array.isArray(analysis?.mentions) ? analysis.mentions : [];
    } else {
        // 非问题类：深度分析 Agent（显式 #hermes/#openclaw 前缀亦走此分支）
        console.log('[dingtalk-guangdada] 调用深度分析 Agent');
        try {
            const reply = await chatWithOpenClawAgent(executionRequest.cleanedText, screenshotRefs);
            replyText = truncateReply(reply || '抱歉，我暂时无法回答这个问题。');
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            console.error('[dingtalk-guangdada] 深度分析 Agent 调用失败:', detail);
            const short = detail.length > 120 ? `${detail.slice(0, 118)}…` : detail;
            replyText = truncateReply(
                `抱歉，Hermes 未返回有效结果。请确认本机已配置 hermes（或切回 OpenClaw 兼容链路）。\n简要原因：${short}`,
            );
        }
    }

    const replyResult = await replyBySessionWebhook(message, replyText, replyMentions);

    return {
        handled: true,
        rawText,
        cleanedText: executionRequest.cleanedText,
        executionRequest,
        replyText,
        replyResult,
    };
}

module.exports = {
    buildReplyText,
    isBotMentioned,
    normalizeMessageText,
    unwrapDingTalkRobotPayload,
    collectMessageScreenshotDownloadCodes,
    processDingTalkRobotMessage,
    parseExecutionRequest,
    replyBySessionWebhook,
    stripBotMentions,
    shouldHandleMessage,
    /** @internal 供 scripts 验证「登记问题」正文解析 */
    stripTrailingPingCodeCommand,
    parsePingCodeActionRequest,
    resolvePingCodeTicketRawText,
};
