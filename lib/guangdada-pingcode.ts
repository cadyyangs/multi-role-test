import { resolvePingCodeAccessToken } from '@/lib/pingcode-auth';
import {
    buildHuanleguangProductModulePropertyOverride,
    getCanonicalPlatformApplicationLabel,
} from '@/lib/huanleguang-pingcode-properties';
import {
    buildHuanleguangTemplateMemberNickSet,
    fetchShipTicketCreationTemplateProperties,
    resolveOwnerSupportOptionIdFromTemplate,
    resolveProductModuleOptionIdFromTemplate,
    resolveSubmitterUidFromTemplate,
    submitterTemplateHasSelectableOptions,
    type ShipCreationTemplateProperty,
} from '@/lib/pingcode-ship-creation-template';
import { resolvePingCodeSubmitterUid } from '@/lib/pingcode-ship-submitter';

type GuangdadaPingCodeMode = 'issue' | 'requirement';

type CreateDraftInput = {
    mode: GuangdadaPingCodeMode;
    title: string;
    description: string;
    /** 钉钉侧 id（staffId 等），会与 dingTalkSenderStaffIds、senderNick 一起解析为 PingCode uid */
    submitterId?: string;
    /** 钉钉 senderStaffId、senderId、staffId 列表（去重后参与映射） */
    dingTalkSenderStaffIds?: string[];
    /** 钉钉昵称，如 沐汐，用于 PINGCODE_GUANGDADA_DINGTALK_SUBMITTER_MAP_JSON 的 byNick */
    senderNick?: string;
    /** 解析自 *平台/应用，写入欢乐逛产品模块选项 */
    platformApplication?: string;
};

/**
 * 模板「提交人」无 options 时：优先仅用钉钉花名 / staffId 映射（不先用 SUBMITTER_ID），无命中再兜底。
 * 有 options 或模板未拉到：走原有「映射 + SUBMITTER_ID」一次解析。
 */
function resolvePingCodeSubmitterUidForTicket(input: {
    templateProps: ShipCreationTemplateProperty[] | null;
    dingTalkIds: string[];
    senderNick?: string;
    submitterFallback: string;
}): string {
    const { templateProps, dingTalkIds, senderNick, submitterFallback } = input;
    const nick = String(senderNick || '').trim();
    const huanleguangMemberNicks =
        Array.isArray(templateProps) && templateProps.length > 0
            ? buildHuanleguangTemplateMemberNickSet(templateProps)
            : null;
    const byNickAllowlist =
        huanleguangMemberNicks && huanleguangMemberNicks.size > 0 ? huanleguangMemberNicks : undefined;
    const noSelectableList =
        Array.isArray(templateProps) && !submitterTemplateHasSelectableOptions(templateProps);

    if (noSelectableList && nick) {
        const uidWithoutDefault = resolvePingCodeSubmitterUid({
            dingTalkIds,
            senderNick,
            fallbackUid: '',
            allowedNickForByNickMap: byNickAllowlist,
        });
        if (uidWithoutDefault) {
            return uidWithoutDefault;
        }
    }

    return resolvePingCodeSubmitterUid({
        dingTalkIds,
        senderNick,
        fallbackUid: submitterFallback,
        allowedNickForByNickMap: byNickAllowlist,
    });
}

export async function createGuangdadaPingCodeTicket(input: CreateDraftInput & { create: boolean }) {
    const config = loadGuangdadaPingCodeConfig();
    const typeId =
        input.mode === 'issue' ? config.issueTypeId : config.requirementTypeId;
    let properties: Record<string, unknown> =
        input.mode === 'issue'
            ? { ...config.commonProperties, ...config.issueProperties }
            : { ...config.commonProperties, ...config.requirementProperties };

    const accessToken = await resolvePingCodeAccessToken();
    const authHeaders: Record<string, string> = { accept: 'application/json' };
    if (accessToken) {
        authHeaders.authorization = `Bearer ${accessToken}`;
    }
    if (config.cookie) {
        authHeaders.cookie = config.cookie;
    }

    const templateProps =
        config.productId && typeId && (accessToken || config.cookie)
            ? await fetchShipTicketCreationTemplateProperties({
                  baseUrl: config.baseUrl,
                  productId: config.productId,
                  typeId,
                  headers: authHeaders,
              })
            : null;

    const moduleKey =
        process.env.PINGCODE_GUANGDADA_PRODUCT_MODULE_PROPERTY_KEY?.trim() || 'huanleguangchanpinmokuai_1';
    const platformRaw = String(input.platformApplication || '').trim();

    if (templateProps) {
        let moduleId: string | undefined;
        if (platformRaw) {
            const canonical = getCanonicalPlatformApplicationLabel(platformRaw);
            moduleId = canonical
                ? resolveProductModuleOptionIdFromTemplate(templateProps, canonical)
                : resolveProductModuleOptionIdFromTemplate(templateProps, platformRaw);
        }
        if (moduleId) {
            properties = { ...properties, [moduleKey]: [moduleId] };
        } else if (platformRaw) {
            const extra = buildHuanleguangProductModulePropertyOverride(platformRaw);
            if (extra && Object.keys(extra).length > 0) {
                properties = { ...properties, ...extra };
            }
        }

        const ownerNick = String(input.senderNick || '').trim();
        if (ownerNick) {
            const ownerId = resolveOwnerSupportOptionIdFromTemplate(templateProps, ownerNick);
            if (ownerId) {
                properties = { ...properties, [config.ownerPropertyKey]: ownerId };
            }
        }
    } else if (platformRaw) {
        const extra = buildHuanleguangProductModulePropertyOverride(platformRaw);
        if (extra && Object.keys(extra).length > 0) {
            properties = { ...properties, ...extra };
        }
    }

    const missing = [
        !config.baseUrl ? 'baseUrl' : '',
        !config.productId ? 'productId' : '',
        !typeId ? 'typeId' : '',
    ].filter(Boolean);
    const hasCookie = Boolean(config.cookie);
    const canCreate = missing.length === 0 && (Boolean(accessToken) || hasCookie);
    const dingTalkIds = Array.from(
        new Set(
            [...(input.dingTalkSenderStaffIds || []), input.submitterId]
                .map((item) => String(item || '').trim())
                .filter(Boolean),
        ),
    );

    /** 提交人：有模板 options → 花名命中选项 uid；无 options → 优先仅按钉钉花名/staffId 映射（不先落 SUBMITTER_ID），最后再兜底 */
    const resolvedSubmitterFromMap = resolvePingCodeSubmitterUidForTicket({
        templateProps,
        dingTalkIds,
        senderNick: input.senderNick,
        submitterFallback: config.submitterId,
    });

    const submitterFromTemplate =
        templateProps &&
        String(input.senderNick || '').trim() &&
        submitterTemplateHasSelectableOptions(templateProps)
            ? resolveSubmitterUidFromTemplate(templateProps, String(input.senderNick))
            : undefined;

    const submitterCandidates = Array.from(
        new Set(
            [submitterFromTemplate, resolvedSubmitterFromMap, config.submitterId]
                .map((item) => String(item || '').trim())
                .filter(Boolean),
        ),
    );
    const primarySubmitterId = submitterFromTemplate || resolvedSubmitterFromMap || '';
    const previewPayload = buildPayload({
        productId: config.productId,
        typeId,
        submitterId: primarySubmitterId,
        assigneeId: resolveAssigneeIdForMode(input.mode, config, primarySubmitterId),
        participantIds: config.participantIds,
        description: input.description,
        title: input.title,
        properties,
        tagIds: config.tagIds,
    });

    if (!input.create || !canCreate) {
        return {
            status: 'preview' as const,
            mode: input.mode,
            endpoint: `${config.baseUrl}${config.ticketPath}`,
            missing,
            authMode: accessToken ? 'token' : hasCookie ? 'cookie' : 'missing',
            payload: previewPayload,
        };
    }

    try {
        const headers: Record<string, string> = {
            'content-type': 'application/json',
        };
        if (accessToken) {
            headers.authorization = `Bearer ${accessToken}`;
        }
        if (config.cookie) {
            headers.cookie = config.cookie;
        }

        let finalPayload = previewPayload;
        let finalData: unknown = {};
        let finalStatus: 'success' | 'failed' = 'failed';
        let usedSubmitterId = primarySubmitterId;

        for (const submitterId of submitterCandidates.length > 0 ? submitterCandidates : ['']) {
            const payload = buildPayload({
                productId: config.productId,
                typeId,
                submitterId,
                assigneeId: resolveAssigneeIdForMode(input.mode, config, submitterId || config.submitterId),
                participantIds: config.participantIds,
                description: input.description,
                title: input.title,
                properties,
                tagIds: config.tagIds,
            });
            const response = await fetch(`${config.baseUrl}${config.ticketPath}`, {
                method: 'POST',
                headers,
                body: JSON.stringify(payload),
            });
            const data = await safeReadJson(response);

            finalPayload = payload;
            finalData = data;
            finalStatus = response.ok ? 'success' : 'failed';
            usedSubmitterId = submitterId;

            if (response.ok || submitterId === submitterCandidates[submitterCandidates.length - 1]) {
                break;
            }
        }

        return {
            status: finalStatus,
            mode: input.mode,
            endpoint: `${config.baseUrl}${config.ticketPath}`,
            payload: finalPayload,
            data: finalData,
            usedSubmitterId,
        };
    } catch (error) {
        return {
            status: 'failed' as const,
            mode: input.mode,
            endpoint: `${config.baseUrl}${config.ticketPath}`,
            payload: previewPayload,
            error: error instanceof Error ? error.message : String(error),
        };
    }
}

function resolveAssigneeIdForMode(
    mode: GuangdadaPingCodeMode,
    config: ReturnType<typeof loadGuangdadaPingCodeConfig>,
    submitterFallback: string,
) {
    const modeDefault =
        mode === 'issue' ? config.issueAssigneeId : config.requirementAssigneeId;
    return (
        modeDefault ||
        config.assigneeId ||
        submitterFallback ||
        config.submitterId ||
        ''
    );
}

function loadGuangdadaPingCodeConfig() {
    const ownerPropertyKey =
        process.env.PINGCODE_GUANGDADA_OWNER_PROPERTY_KEY || 'huanleguangyonghuzhichirenyuan';
    const ownerUserId =
        process.env.PINGCODE_GUANGDADA_OWNER_USER_ID || '64b7669ef81c86fe5b3ccef5';
    const commonProperties = parseJsonObject(process.env.PINGCODE_GUANGDADA_COMMON_PROPERTIES_JSON);

    return {
        baseUrl: (process.env.PINGCODE_API_BASE || 'https://pingcode.intra.gaoding.com').replace(/\/$/, ''),
        ticketPath: process.env.PINGCODE_GUANGDADA_TICKET_PATH || '/api/ship/ticket',
        cookie: process.env.PINGCODE_COOKIE || '',
        productId: process.env.PINGCODE_GUANGDADA_PRODUCT_ID || '',
        ownerPropertyKey,
        issueTypeId: process.env.PINGCODE_GUANGDADA_ISSUE_TYPE_ID || '',
        requirementTypeId: process.env.PINGCODE_GUANGDADA_REQUIREMENT_TYPE_ID || '',
        submitterId: process.env.PINGCODE_GUANGDADA_SUBMITTER_ID || '',
        issueAssigneeId: (process.env.PINGCODE_GUANGDADA_ISSUE_ASSIGNEE_ID || '').trim(),
        requirementAssigneeId: (process.env.PINGCODE_GUANGDADA_REQUIREMENT_ASSIGNEE_ID || '').trim(),
        assigneeId: process.env.PINGCODE_GUANGDADA_ASSIGNEE_ID || '',
        participantIds: parseJsonArray(process.env.PINGCODE_GUANGDADA_PARTICIPANT_IDS_JSON),
        tagIds: parseJsonArray(process.env.PINGCODE_GUANGDADA_TAG_IDS_JSON),
        commonProperties: compactObject({
            ...commonProperties,
            [ownerPropertyKey]: ownerUserId,
        }),
        issueProperties: parseJsonObject(process.env.PINGCODE_GUANGDADA_ISSUE_PROPERTIES_JSON),
        requirementProperties: parseJsonObject(process.env.PINGCODE_GUANGDADA_REQUIREMENT_PROPERTIES_JSON),
    };
}

function buildPayload(input: {
    productId: string;
    typeId: string;
    submitterId: string;
    assigneeId: string;
    participantIds: string[];
    description: string;
    title: string;
    properties: Record<string, unknown>;
    tagIds: string[];
}) {
    return compactObject({
        product_id: input.productId,
        type_id: input.typeId,
        submitter: input.submitterId,
        creator: input.submitterId, // 默认按提交人填写
        updater: input.submitterId, // 默认按提交人填写
        assignee: input.assigneeId,
        participants: input.participantIds,
        description: toHtmlDescription(input.description),
        title: input.title,
        properties: input.properties,
        tag_ids: input.tagIds,
    });
}

function parseJsonArray(value?: string) {
    if (!value) {
        return [] as string[];
    }
    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
    } catch {
        return [];
    }
}

function parseJsonObject(value?: string) {
    if (!value) {
        return {} as Record<string, unknown>;
    }
    try {
        const parsed = JSON.parse(value);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : {};
    } catch {
        return {};
    }
}

function compactObject(value: Record<string, unknown>) {
    return Object.fromEntries(
        Object.entries(value).filter(([, item]) => {
            if (item == null || item === '') {
                return false;
            }
            if (Array.isArray(item)) {
                return item.length > 0;
            }
            if (typeof item === 'object') {
                return Object.keys(item as Record<string, unknown>).length > 0;
            }
            return true;
        }),
    );
}

function toHtmlDescription(text: string) {
    return text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
            if (isImageUrl(line)) {
                const escapedUrl = escapeHtmlAttribute(line);
                return `<p><img src="${escapedUrl}" alt="问题截图" style="max-width: 100%; height: auto;" /></p>`;
            }
            return `<p>${escapeHtml(line)}</p>`;
        })
        .join('\n');
}

function escapeHtml(text: string) {
    return text
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;');
}

function escapeHtmlAttribute(text: string) {
    return escapeHtml(text).replaceAll('"', '&quot;');
}

function isImageUrl(text: string) {
    return /^https?:\/\/\S+\.(png|jpe?g|gif|webp)(\?\S*)?$/i.test(text.trim());
}

async function safeReadJson(response: Response) {
    try {
        return await response.json();
    } catch {
        return {};
    }
}
