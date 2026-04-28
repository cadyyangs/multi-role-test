/**
 * 欢乐逛 Ship 工单自定义属性：「欢乐逛产品模块」字段（name: 欢乐逛产品模块）
 * 识别 *平台/应用 后写入选项 ObjectId；环境变量可覆盖，未配置时使用内置默认（与 PingCode 选项 _id 一致）。
 */

/** 稿定商品 - 抖音（平台/应用：抖音稿定商品 等）对应选项 _id（与创建页 options.text「稿定商品 - 抖音」一致） */
export const DEFAULT_HUANLEGUANG_DOUYIN_GAODING_MODULE_OPTION_ID = '64b782a4f81c86fe5b3cd69a';

/** @deprecated 使用 DEFAULT_HUANLEGUANG_DOUYIN_GAODING_MODULE_OPTION_ID */
export const DEFAULT_HUANLEGUANG_PRODUCT_MODULE_OPTION_ID = DEFAULT_HUANLEGUANG_DOUYIN_GAODING_MODULE_OPTION_ID;

/** 稿定商品 - 微信小店（平台/应用：微信 - 稿定商品 等）对应选项 _id */
export const DEFAULT_HUANLEGUANG_WEIXIN_GAODING_MODULE_OPTION_ID = '64b78b1ff81c86fe5b3cd879';

/** 用户输入（*平台/应用 的值）→ PingCode 树选项展示名 */
const PLATFORM_APPLICATION_TO_CANONICAL: Record<string, string> = {
    '抖音稿定商品': '稿定商品 - 抖音',
    '抖音-稿定商品': '稿定商品 - 抖音',
    '小红书': '稿定商品 - 小红书',
    '微信 - 稿定商品': '稿定商品 - 微信小店',
    '微信小店': '稿定商品 - 微信小店',
    '稿定商品 - 微信': '稿定商品 - 微信小店',
};

function normalizePlatformApplicationKey(raw: string) {
    return String(raw || '')
        .replace(/^\*+\s*/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function parseModuleOptionIdsJson(): Record<string, string[]> {
    const raw = process.env.PINGCODE_GUANGDADA_PLATFORM_APP_MODULE_OPTION_IDS_JSON?.trim();
    if (!raw) {
        return {};
    }
    try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const out: Record<string, string[]> = {};
        for (const [k, v] of Object.entries(parsed)) {
            const key = normalizePlatformApplicationKey(k);
            if (!key) {
                continue;
            }
            if (Array.isArray(v)) {
                const ids = v.map((item) => String(item || '').trim()).filter(Boolean);
                if (ids.length) {
                    out[key] = ids;
                }
            } else if (typeof v === 'string' && v.trim()) {
                out[key] = [v.trim()];
            }
        }
        return out;
    } catch {
        return {};
    }
}

function builtinModuleOptionIdForPlatformValue(key: string): string | undefined {
    const xhs =
        process.env.PINGCODE_GUANGDADA_GAODING_稿定商品_小红书_MODULE_OPTION_ID?.trim() ||
        process.env.PINGCODE_GUANGDADA_XHS_GAODING_MODULE_OPTION_ID?.trim();
    if (key === '小红书' || PLATFORM_APPLICATION_TO_CANONICAL[key] === '稿定商品 - 小红书') {
        return xhs || undefined;
    }
    if (key === '抖音稿定商品' || PLATFORM_APPLICATION_TO_CANONICAL[key] === '稿定商品 - 抖音') {
        return DEFAULT_HUANLEGUANG_DOUYIN_GAODING_MODULE_OPTION_ID;
    }
    if (
        key === '微信 - 稿定商品' ||
        key === '微信小店' ||
        PLATFORM_APPLICATION_TO_CANONICAL[key] === '稿定商品 - 微信小店'
    ) {
        return DEFAULT_HUANLEGUANG_WEIXIN_GAODING_MODULE_OPTION_ID;
    }
    return undefined;
}

/**
 * 登记问题 / 转需求：若解析到「平台/应用」，写入欢乐逛产品模块（huanleguangchanpinmokuai_1）选项。
 * 优先级：PINGCODE_GUANGDADA_PLATFORM_APP_MODULE_OPTION_IDS_JSON → 内置（抖音/小红书）→ 不再用抖音 id 误伤小红书。
 */
export function buildHuanleguangProductModulePropertyOverride(
    platformApplication: string,
): Record<string, unknown> | undefined {
    const key = normalizePlatformApplicationKey(platformApplication);
    if (!key) {
        return undefined;
    }

    const byEnv = parseModuleOptionIdsJson();
    let optionIds = byEnv[key];
    if (!optionIds?.length) {
        const canonical = PLATFORM_APPLICATION_TO_CANONICAL[key];
        if (canonical && byEnv[canonical]?.length) {
            optionIds = byEnv[canonical];
        }
    }

    if (!optionIds?.length) {
        const builtin = builtinModuleOptionIdForPlatformValue(key);
        if (builtin) {
            optionIds = [builtin];
        }
    }

    if (!optionIds?.length) {
        return undefined;
    }

    const propKey =
        process.env.PINGCODE_GUANGDADA_PRODUCT_MODULE_PROPERTY_KEY?.trim() || 'huanleguangchanpinmokuai_1';
    return { [propKey]: optionIds };
}

/** @deprecated 使用 buildHuanleguangProductModulePropertyOverride */
export function buildRequirementShipPropertyOverride(platformApplication: string): Record<string, unknown> | undefined {
    return buildHuanleguangProductModulePropertyOverride(platformApplication);
}

export function getCanonicalPlatformApplicationLabel(userInput: string): string | undefined {
    const key = normalizePlatformApplicationKey(userInput);
    if (!key) {
        return undefined;
    }
    return PLATFORM_APPLICATION_TO_CANONICAL[key] ?? key;
}

/**
 * 从钉钉群名中提取平台标识，映射到「欢乐逛产品模块」选项。
 * 问题工单专用：
 * - 群名无【xxx】→ 默认映射到 "tbgr助手"
 * - 群名有【抖音】→ 映射到 "稿定商品-抖音"
 */
const CHAT_NAME_PLATFORM_MAP_FOR_ISSUE: Record<string, string> = {
    抖音: '稿定商品-抖音',
    dy: '稿定商品-抖音',
    dygr: '稿定商品-抖音',
};

const DEFAULT_ISSUE_PLATFORM = 'tbgr助手';

export function extractPlatformFromChatName(chatName: string, mode: 'issue' | 'requirement' = 'issue'): string | undefined {
    const match = String(chatName || '').match(/【([^】]+)】/);
    
    // 问题工单逻辑
    if (mode === 'issue') {
        if (!match) {
            // 无【xxx】→ 默认 tbgr助手
            return DEFAULT_ISSUE_PLATFORM;
        }
        const platformKey = match[1].toLowerCase();
        // 有【抖音】等 → 映射到对应平台
        return CHAT_NAME_PLATFORM_MAP_FOR_ISSUE[platformKey] ?? CHAT_NAME_PLATFORM_MAP_FOR_ISSUE[match[1]] ?? DEFAULT_ISSUE_PLATFORM;
    }
    
    // 需求工单：暂不使用群名映射，由 platformApplication 参数决定
    return undefined;
}
