/**
 * 本地 Playwright 执行用的各平台 authorization（JWT）缓存
 * 仅存于浏览器 localStorage，供 /test-runs 与新建任务启动时传给服务端内存使用，不落库
 * 稿定商品域名下的 token 需用户在目标站 F12 → Application → Local Storage 中复制后粘贴到此处（跨域无法自动读取）
 */

export const LOCAL_PLAYWRIGHT_TOKENS_KEY = 'quality-hub:local-playwright-tokens-v1';

/** 单平台缓存：JWT + 可选店铺名称（可手动填写或由 JWT 推断） */
export type PlatformTokenEntry = {
    token: string;
    shopName?: string;
};

/**
 * 平台 id → 缓存项（兼容旧版：仅存字符串 JWT）
 */
export type PlatformTokenMap = Partial<Record<string, PlatformTokenEntry | string>>;

/**
 * 解析用户粘贴的 authorization 头或纯 JWT
 * @param raw - 如 "Bearer eyJ..." 或 "eyJ..."
 */
export function parseAuthorizationInput(raw: string): string {
    const t = raw.trim();
    if (!t) {
        return '';
    }
    if (t.toLowerCase().startsWith('bearer ')) {
        return t.slice(7).trim();
    }
    return t;
}

function base64UrlToUtf8(segment: string): string {
    const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
    const pad = base64.length % 4;
    const padded = pad ? base64 + '='.repeat(4 - pad) : base64;
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
}

/**
 * 从 JWT payload 尝试解析店铺相关展示名（字段因业务而异，未命中则返回 null）
 */
export function tryInferShopNameFromJwt(jwt: string): string | null {
    const parts = jwt.split('.');
    if (parts.length < 2) {
        return null;
    }
    try {
        const json = base64UrlToUtf8(parts[1]);
        const payload = JSON.parse(json) as Record<string, unknown>;
        const extra =
            payload.extra && typeof payload.extra === 'object'
                ? (payload.extra as Record<string, unknown>)
                : null;

        const pick = (v: unknown): string | null =>
            typeof v === 'string' && v.trim() ? v.trim() : null;

        const candidates: unknown[] = [
            payload.shop_name,
            payload.shopName,
            payload.shop_title,
            payload.shopTitle,
            payload.store_name,
            payload.storeName,
            (payload.shop as { name?: unknown } | undefined)?.name,
            extra?.shop_name,
            extra?.shopName,
            extra?.shop_title,
            extra?.shopTitle,
            extra?.store_name,
        ];

        for (const c of candidates) {
            const s = pick(c);
            if (s) {
                return s;
            }
        }
    } catch {
        return null;
    }
    return null;
}

function normalizeEntry(raw: unknown): PlatformTokenEntry | null {
    if (typeof raw === 'string') {
        const token = parseAuthorizationInput(raw);
        if (!token) {
            return null;
        }
        return { token, shopName: tryInferShopNameFromJwt(token) || undefined };
    }
    if (raw && typeof raw === 'object' && 'token' in raw) {
        const token = parseAuthorizationInput(String((raw as { token: unknown }).token || ''));
        if (!token) {
            return null;
        }
        const sn = (raw as { shopName?: unknown }).shopName;
        const shopName = typeof sn === 'string' && sn.trim() ? sn.trim() : undefined;
        return { token, shopName };
    }
    return null;
}

function migrateMap(parsed: unknown): PlatformTokenMap {
    if (!parsed || typeof parsed !== 'object') {
        return {};
    }
    const out: PlatformTokenMap = {};
    for (const [k, v] of Object.entries(parsed)) {
        const e = normalizeEntry(v);
        if (e) {
            out[k] = e;
        }
    }
    return out;
}

export function loadLocalPlaywrightTokens(): PlatformTokenMap {
    if (typeof window === 'undefined') {
        return {};
    }
    try {
        const s = window.localStorage.getItem(LOCAL_PLAYWRIGHT_TOKENS_KEY);
        if (!s) {
            return {};
        }
        const parsed = JSON.parse(s) as unknown;
        return migrateMap(parsed);
    } catch {
        return {};
    }
}

export function saveLocalPlaywrightTokens(map: PlatformTokenMap): void {
    if (typeof window === 'undefined') {
        return;
    }
    window.localStorage.setItem(LOCAL_PLAYWRIGHT_TOKENS_KEY, JSON.stringify(map));
}

function getEntryToken(entry: PlatformTokenEntry | string | undefined): string {
    if (!entry) {
        return '';
    }
    if (typeof entry === 'string') {
        return parseAuthorizationInput(entry);
    }
    return parseAuthorizationInput(entry.token || '');
}

/**
 * 写入某平台 token；店铺名优先使用 shopName，否则在保存时尝试从 JWT 推断
 */
export function setTokenForPlatform(
    platform: string,
    rawAuthorization: string,
    shopName?: string | null,
): PlatformTokenMap {
    const token = parseAuthorizationInput(rawAuthorization);
    const prev = loadLocalPlaywrightTokens();
    const next: PlatformTokenMap = { ...prev };
    if (!token) {
        delete next[platform];
        saveLocalPlaywrightTokens(next);
        return next;
    }
    const trimmedShop = typeof shopName === 'string' ? shopName.trim() : '';
    const inferred = tryInferShopNameFromJwt(token);
    const resolvedShop = trimmedShop || inferred || undefined;
    next[platform] = { token, ...(resolvedShop ? { shopName: resolvedShop } : {}) };
    saveLocalPlaywrightTokens(next);
    return next;
}

/**
 * 仅更新店铺名称（不改变 token）
 */
export function setShopNameForPlatform(platform: string, shopName: string): PlatformTokenMap {
    const prev = loadLocalPlaywrightTokens();
    const entry = prev[platform];
    const token = getEntryToken(entry);
    if (!token) {
        return prev;
    }
    const next = { ...prev };
    const trimmed = shopName.trim();
    next[platform] = trimmed ? { token, shopName: trimmed } : { token };
    saveLocalPlaywrightTokens(next);
    return next;
}

/**
 * 读取某平台已保存的 JWT（不含 Bearer 前缀）
 */
export function getLocalTokenForPlatform(platform: string | null | undefined): string | null {
    if (!platform?.trim()) {
        return null;
    }
    const entry = loadLocalPlaywrightTokens()[platform.trim()];
    const t = getEntryToken(entry);
    return t?.trim() || null;
}

/**
 * 读取某平台展示用店铺名称（手动优先，否则与 JWT 推断一致）
 */
export function getLocalShopNameForPlatform(platform: string | null | undefined): string | null {
    if (!platform?.trim()) {
        return null;
    }
    const entry = loadLocalPlaywrightTokens()[platform.trim()];
    if (!entry || typeof entry === 'string') {
        const tok = typeof entry === 'string' ? parseAuthorizationInput(entry) : '';
        return tok ? tryInferShopNameFromJwt(tok) : null;
    }
    if (entry.shopName?.trim()) {
        return entry.shopName.trim();
    }
    return tryInferShopNameFromJwt(entry.token) || null;
}
