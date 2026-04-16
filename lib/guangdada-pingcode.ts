import { resolvePingCodeAccessToken } from '@/lib/pingcode-auth';

type GuangdadaPingCodeMode = 'issue' | 'requirement';

type CreateDraftInput = {
    mode: GuangdadaPingCodeMode;
    title: string;
    description: string;
};

export async function createGuangdadaPingCodeTicket(input: CreateDraftInput & { create: boolean }) {
    const config = loadGuangdadaPingCodeConfig();
    const typeId =
        input.mode === 'issue' ? config.issueTypeId : config.requirementTypeId;
    const properties =
        input.mode === 'issue'
            ? { ...config.commonProperties, ...config.issueProperties }
            : { ...config.commonProperties, ...config.requirementProperties };

    const payload = compactObject({
        product_id: config.productId,
        type_id: typeId,
        submitter: config.submitterId,
        participants: config.participantIds,
        description: toHtmlDescription(input.description),
        title: input.title,
        properties,
        tag_ids: config.tagIds,
    });

    const missing = [
        !config.baseUrl ? 'baseUrl' : '',
        !config.productId ? 'productId' : '',
        !typeId ? 'typeId' : '',
    ].filter(Boolean);

    const accessToken = await resolvePingCodeAccessToken();
    const hasCookie = Boolean(config.cookie);
    const canCreate = missing.length === 0 && (Boolean(accessToken) || hasCookie);

    if (!input.create || !canCreate) {
        return {
            status: 'preview' as const,
            mode: input.mode,
            endpoint: `${config.baseUrl}${config.ticketPath}`,
            missing,
            authMode: accessToken ? 'token' : hasCookie ? 'cookie' : 'missing',
            payload,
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

        const response = await fetch(`${config.baseUrl}${config.ticketPath}`, {
            method: 'POST',
            headers,
            body: JSON.stringify(payload),
        });
        const data = await safeReadJson(response);

        return {
            status: response.ok ? ('success' as const) : ('failed' as const),
            mode: input.mode,
            endpoint: `${config.baseUrl}${config.ticketPath}`,
            payload,
            data,
        };
    } catch (error) {
        return {
            status: 'failed' as const,
            mode: input.mode,
            endpoint: `${config.baseUrl}${config.ticketPath}`,
            payload,
            error: error instanceof Error ? error.message : String(error),
        };
    }
}

function loadGuangdadaPingCodeConfig() {
    return {
        baseUrl: (process.env.PINGCODE_API_BASE || 'https://pingcode.intra.gaoding.com').replace(/\/$/, ''),
        ticketPath: process.env.PINGCODE_GUANGDADA_TICKET_PATH || '/api/ship/ticket',
        cookie: process.env.PINGCODE_COOKIE || '',
        productId: process.env.PINGCODE_GUANGDADA_PRODUCT_ID || '',
        issueTypeId: process.env.PINGCODE_GUANGDADA_ISSUE_TYPE_ID || '',
        requirementTypeId: process.env.PINGCODE_GUANGDADA_REQUIREMENT_TYPE_ID || '',
        submitterId: process.env.PINGCODE_GUANGDADA_SUBMITTER_ID || '',
        participantIds: parseJsonArray(process.env.PINGCODE_GUANGDADA_PARTICIPANT_IDS_JSON),
        tagIds: parseJsonArray(process.env.PINGCODE_GUANGDADA_TAG_IDS_JSON),
        commonProperties: parseJsonObject(process.env.PINGCODE_GUANGDADA_COMMON_PROPERTIES_JSON),
        issueProperties: parseJsonObject(process.env.PINGCODE_GUANGDADA_ISSUE_PROPERTIES_JSON),
        requirementProperties: parseJsonObject(process.env.PINGCODE_GUANGDADA_REQUIREMENT_PROPERTIES_JSON),
    };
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
        .map((line) => `<p>${escapeHtml(line)}</p>`)
        .join('');
}

function escapeHtml(text: string) {
    return text
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;');
}

async function safeReadJson(response: Response) {
    try {
        return await response.json();
    } catch {
        return {};
    }
}
