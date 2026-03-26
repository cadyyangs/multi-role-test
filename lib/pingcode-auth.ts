/**
 * PingCode 企业令牌：优先使用 PINGCODE_API_TOKEN；否则用 Client Credentials 换取 access_token。
 *
 * 注意：公有云 Open API 根为 https://open.pingcode.com；
 * 私有化部署一般为 https://<业务域名>/open（与 Agile 同域），凭据只在该环境校验。
 * 若仅用 client_id/secret，默认按「稿定内网」从 PINGCODE_API_BASE 推导 /open，勿再请求 open.pingcode.com。
 */

let cached: { token: string; expiresAt: number } | null = null;

const DEFAULT_AGILE_BASE = 'https://pingcode.intra.gaoding.com';

/**
 * Open API 根：显式 PINGCODE_OPEN_API_BASE > 由 Agile 域名推导 /open > 公有云
 */
function resolveOpenApiRoot(): string {
    const explicit = process.env.PINGCODE_OPEN_API_BASE?.trim();
    if (explicit) {
        return explicit.replace(/\/$/, '');
    }
    const agile = (process.env.PINGCODE_API_BASE || DEFAULT_AGILE_BASE).replace(/\/$/, '');
    if (agile === 'https://open.pingcode.com' || agile.endsWith('open.pingcode.com')) {
        return 'https://open.pingcode.com';
    }
    return `${agile}/open`;
}

function stripBearer(raw: string): string {
    return raw.startsWith('Bearer ') ? raw.slice(7).trim() : raw.trim();
}

/**
 * 解析 token.prod (JWT 格式)，提取 access_token 和 refresh_token
 */
function parseTokenProd(tokenProd: string): {
    accessToken?: string;
    refreshToken?: string;
    accessTokenExpiresAt?: Date;
    refreshTokenExpiresAt?: Date;
} | null {
    try {
        const payload = JSON.parse(Buffer.from(tokenProd, 'base64').toString('utf-8'));
        return {
            accessToken: payload.access_token,
            refreshToken: payload.refresh_token,
            accessTokenExpiresAt: payload.access_token_expires_at ? new Date(payload.access_token_expires_at) : undefined,
            refreshTokenExpiresAt: payload.refresh_token_expires_at ? new Date(payload.refresh_token_expires_at) : undefined,
        };
    } catch {
        return null;
    }
}

/**
 * 使用 refresh_token 刷新 access_token
 */
async function refreshAccessToken(refreshToken: string): Promise<string | null> {
    const openRoot = resolveOpenApiRoot();
    const url = new URL(`${openRoot}/v1/auth/token`);
    url.searchParams.set('grant_type', 'refresh_token');
    url.searchParams.set('refresh_token', refreshToken);

    try {
        const res = await fetch(url.toString(), { method: 'GET', cache: 'no-store' });
        const text = await res.text();
        
        if (!res.ok) {
            console.error('[pingcode-auth] refresh failed HTTP', res.status, text.slice(0, 300));
            return null;
        }

        const json = JSON.parse(text) as { access_token?: string; expires_in?: number };
        if (!json.access_token) {
            console.error('[pingcode-auth] refresh failed: missing access_token');
            return null;
        }

        console.log('[pingcode-auth] token refreshed successfully');
        return json.access_token;
    } catch (e) {
        console.error('[pingcode-auth] refresh failed', e);
        return null;
    }
}

/**
 * 返回可用于 Authorization: Bearer 的纯 token 字符串；失败返回 null。
 */
export async function resolvePingCodeAccessToken(): Promise<string | null> {
    const tokenProd = process.env.PINGCODE_API_TOKEN?.trim();
    
    // 如果有 token.prod，尝试解析并刷新
    if (tokenProd) {
        const parsed = parseTokenProd(tokenProd);
        
        if (parsed) {
            // 检查缓存
            if (cached && Date.now() < cached.expiresAt - 120_000) {
                return cached.token;
            }

            // 如果 access_token 还有效，直接使用
            if (parsed.accessToken && parsed.accessTokenExpiresAt && Date.now() < parsed.accessTokenExpiresAt.getTime() - 120_000) {
                if (process.env.NODE_ENV === 'development') {
                    console.log('[pingcode-auth] using cached access_token (expires:', parsed.accessTokenExpiresAt.toISOString(), ')');
                }
                cached = {
                    token: parsed.accessToken,
                    expiresAt: parsed.accessTokenExpiresAt.getTime(),
                };
                return parsed.accessToken;
            }

            // access_token 过期了，尝试用 refresh_token 刷新
            if (parsed.refreshToken && parsed.refreshTokenExpiresAt && Date.now() < parsed.refreshTokenExpiresAt.getTime() - 120_000) {
                if (process.env.NODE_ENV === 'development') {
                    console.log('[pingcode-auth] access_token expired, refreshing with refresh_token...');
                }
                const newAccessToken = await refreshAccessToken(parsed.refreshToken);
                if (newAccessToken) {
                    // 从新的 access_token 中提取过期时间（如果是 JWT 格式）
                    let expiresAt = Date.now() + 86400000; // 默认 24 小时
                    try {
                        const newParsed = parseTokenProd(newAccessToken);
                        if (newParsed?.accessTokenExpiresAt) {
                            expiresAt = newParsed.accessTokenExpiresAt.getTime();
                        }
                    } catch {}
                    
                    cached = {
                        token: newAccessToken,
                        expiresAt,
                    };
                    return newAccessToken;
                }
            }

            // refresh_token 也过期了，返回原始 access_token（可能还能用）
            if (parsed.accessToken) {
                console.warn('[pingcode-auth] refresh_token expired, using potentially expired access_token');
                return parsed.accessToken;
            }
        } else {
            // 不是 JWT 格式，直接返回
            return stripBearer(tokenProd);
        }
    }

    // 使用 Client Credentials
    const clientId = process.env.PINGCODE_CLIENT_ID?.trim();
    const clientSecret = process.env.PINGCODE_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
        return null;
    }

    if (cached && Date.now() < cached.expiresAt - 120_000) {
        return cached.token;
    }

    const openRoot = resolveOpenApiRoot();
    const tokenPath = '/v1/auth/token';
    const url = new URL(`${openRoot}${tokenPath}`);
    url.searchParams.set('grant_type', 'client_credentials');
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('client_secret', clientSecret);

    try {
        if (process.env.NODE_ENV === 'development') {
            console.log('[pingcode-auth] token endpoint:', `${openRoot}${tokenPath} (client_id len=${clientId.length})`);
        }
        const res = await fetch(url.toString(), { method: 'GET', cache: 'no-store' });
        const text = await res.text();
        if (!res.ok) {
            console.error('[pingcode-auth] token HTTP', res.status, text.slice(0, 300));
            return null;
        }
        let json: { access_token?: string; expires_in?: number };
        try {
            json = JSON.parse(text) as { access_token?: string; expires_in?: number };
        } catch {
            console.error('[pingcode-auth] invalid JSON');
            return null;
        }
        const access_token = json.access_token;
        if (!access_token) {
            console.error('[pingcode-auth] missing access_token');
            return null;
        }
        if (process.env.NODE_ENV === 'development') {
            console.log('[pingcode-auth] token OK (expires_in:', json.expires_in, ')');
        }
        let ttlMs = 30 * 24 * 3600 * 1000;
        if (typeof json.expires_in === 'number' && json.expires_in > 0 && json.expires_in < 86400 * 400) {
            ttlMs = json.expires_in * 1000;
        }
        cached = {
            token: access_token,
            expiresAt: Date.now() + ttlMs,
        };
        return access_token;
    } catch (e) {
        console.error('[pingcode-auth] fetch failed', e);
        return null;
    }
}
