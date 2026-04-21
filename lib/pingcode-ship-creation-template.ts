/**
 * Ship 提单页同源接口：GET /api/ship/products/{productId}/ticket/creation-template/properties
 * 用于按选项展示名（text）解析「欢乐逛产品模块」「欢乐逛用户支持人员」「提交人」等字段。
 */

export type ShipCreationTemplateOption = {
    _id?: string;
    text?: string;
    /** 部分成员选项仅有 name */
    name?: string;
};

export type ShipCreationTemplateProperty = {
    key?: string;
    raw_key?: string;
    name?: string;
    type?: number;
    options?: ShipCreationTemplateOption[];
};

type TemplateCacheEntry = { at: number; properties: ShipCreationTemplateProperty[] };
const templateCache = new Map<string, TemplateCacheEntry>();
const TEMPLATE_TTL_MS = 120_000;

function cacheKey(productId: string, typeId: string) {
    return `${productId}:${typeId}`;
}

/**
 * 拉取创建页属性定义（含 options[].text / _id）。
 * 需 Bearer 与/或 Cookie，与 POST /api/ship/ticket 一致。
 */
export async function fetchShipTicketCreationTemplateProperties(input: {
    baseUrl: string;
    productId: string;
    typeId: string;
    headers: Record<string, string>;
}): Promise<ShipCreationTemplateProperty[] | null> {
    const { baseUrl, productId, typeId, headers } = input;
    const key = cacheKey(productId, typeId);
    const hit = templateCache.get(key);
    if (hit && Date.now() - hit.at < TEMPLATE_TTL_MS) {
        return hit.properties;
    }

    const url = new URL(
        `${baseUrl.replace(/\/$/, '')}/api/ship/products/${encodeURIComponent(productId)}/ticket/creation-template/properties`,
    );
    url.searchParams.set('type_id', typeId);
    url.searchParams.set('t', String(Date.now()));

    try {
        const res = await fetch(url.toString(), {
            method: 'GET',
            headers: { ...headers, accept: headers.accept || 'application/json' },
            cache: 'no-store',
        });
        const json = (await res.json()) as {
            code?: number;
            data?: { value?: { properties?: ShipCreationTemplateProperty[] } };
        };
        const code = json?.code;
        if (!res.ok || (code != null && code !== 200)) {
            return null;
        }
        const properties = json?.data?.value?.properties;
        if (!Array.isArray(properties)) {
            return null;
        }
        templateCache.set(key, { at: Date.now(), properties });
        return properties;
    } catch {
        return null;
    }
}

export function findTemplatePropertyByKey(
    properties: ShipCreationTemplateProperty[] | undefined,
    rawKey: string,
): ShipCreationTemplateProperty | undefined {
    if (!properties?.length) {
        return undefined;
    }
    return properties.find((p) => p.key === rawKey || p.raw_key === rawKey);
}

/** 创建页「提交人」是否提供可选成员列表（无 options 时只能依赖钉钉花名/staffId 映射） */
export function submitterTemplateHasSelectableOptions(
    properties: ShipCreationTemplateProperty[] | undefined,
): boolean {
    const field = findTemplatePropertyByKey(properties, 'submitter');
    return Boolean(field?.options && field.options.length > 0);
}

/** 与创建页「欢乐逛产品模块」某一选项的展示名完全一致时返回其 _id（写入 properties 为单元素数组） */
export function resolveProductModuleOptionIdFromTemplate(
    properties: ShipCreationTemplateProperty[] | undefined,
    moduleOptionDisplayName: string,
): string | undefined {
    const label = String(moduleOptionDisplayName || '').trim();
    if (!label) {
        return undefined;
    }
    const field = findTemplatePropertyByKey(properties, 'huanleguangchanpinmokuai_1');
    const opt = field?.options?.find((o) => String(o.text || '').trim() === label);
    const id = opt?._id;
    return id ? String(id) : undefined;
}

/** 与「欢乐逛用户支持人员」选项文案（钉钉侧展示名需一致）匹配时返回选项 _id */
export function resolveOwnerSupportOptionIdFromTemplate(
    properties: ShipCreationTemplateProperty[] | undefined,
    dingTalkDisplayName: string,
): string | undefined {
    const nick = String(dingTalkDisplayName || '').trim();
    if (!nick) {
        return undefined;
    }
    const field = findTemplatePropertyByKey(properties, 'huanleguangyonghuzhichirenyuan');
    const opt = field?.options?.find((o) => String(o.text || '').trim() === nick);
    const id = opt?._id;
    return id ? String(id) : undefined;
}

function optionDisplayText(o: ShipCreationTemplateOption): string {
    return String(o.text || o.name || '').trim();
}

/**
 * 创建页「提交人」（根字段 `submitter`，与 value_path 一致）与钉钉花名 **完全一致** 时返回成员 uid（options[]._id）。
 * 未命中时返回 undefined，由调用方回退到 env 映射与 SUBMITTER_ID。
 */
export function resolveSubmitterUidFromTemplate(
    properties: ShipCreationTemplateProperty[] | undefined,
    dingTalkHuaMing: string,
): string | undefined {
    const nick = String(dingTalkHuaMing || '').trim();
    if (!nick) {
        return undefined;
    }
    const field = findTemplatePropertyByKey(properties, 'submitter');
    if (!field?.options?.length) {
        return undefined;
    }
    const opt = field.options.find((o) => optionDisplayText(o) === nick);
    const id = opt?._id;
    return id ? String(id) : undefined;
}

/** 「欢乐逛用户支持人员」「提交人」创建页选项展示名，用于约束 DINGTALK_SUBMITTER_MAP 花名映射仅命中项目成员 */
export function buildHuanleguangTemplateMemberNickSet(
    properties: ShipCreationTemplateProperty[] | undefined,
): Set<string> {
    const out = new Set<string>();
    if (!properties?.length) {
        return out;
    }
    for (const rawKey of ['huanleguangyonghuzhichirenyuan', 'submitter'] as const) {
        const field = findTemplatePropertyByKey(properties, rawKey);
        for (const o of field?.options || []) {
            const t = optionDisplayText(o);
            if (t) {
                out.add(t);
            }
        }
    }
    return out;
}
