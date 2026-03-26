/**
 * PingCode Insight 报表：与浏览器「线上问题总数（不含不解决&已拒绝）」同源。
 * POST /api/insight/report/content（与 Network 中 cURL 一致），body 为完整报表定义，按统计周期覆盖 created_at。
 */
import { resolvePingCodeAccessToken } from './pingcode-auth';

const DEFAULT_API_BASE = 'https://pingcode.intra.gaoding.com';

/** 报表 _id（有效反馈问题数） */
export const DEFAULT_INSIGHT_FEEDBACK_REPORT_ID = '64ae3f92205ec4b3a221daee';

export const DEFAULT_INSIGHT_VIEW_ID = '64ae2492205ec4b3a221dac4';

/** 与浏览器一致的接口路径（单数 report） */
const DEFAULT_INSIGHT_CONTENT_PATH = '/api/insight/report/content';

/**
 * 构建 data_filter / origin_data_filter；created_at 使用区间 [begin,end]（Unix 秒）。
 * 可用 PINGCODE_INSIGHT_FEEDBACK_DATA_FILTER_JSON 覆盖为 JSON 数组（仍会替换 created_at）。
 */
function buildInsightFeedbackDataFilter(start: Date, end: Date): unknown[] {
    const beginSec = Math.floor(start.getTime() / 1000);
    const endSec = Math.floor(end.getTime() / 1000);
    const raw = process.env.PINGCODE_INSIGHT_FEEDBACK_DATA_FILTER_JSON;
    if (raw && raw.trim()) {
        try {
            const parsed = JSON.parse(raw) as unknown[];
            if (!Array.isArray(parsed)) {
                throw new Error('须为 JSON 数组');
            }
            return mergeCreatedAtIntoDataFilter(parsed, beginSec, endSec);
        } catch (e) {
            console.error('[pingcode-insight] PINGCODE_INSIGHT_FEEDBACK_DATA_FILTER_JSON 解析失败', e);
        }
    }
    return [
        { key: 'type', operation: 6, value: [5] },
        { key: 'project_id', operation: 6, value: ['643541adddba7cfcfadc01ca'] },
        { key: 'fankuilaiyuan', operation: 6, value: ['6436c3742826272d7e16312c'] },
        {
            key: 'state_id',
            operation: 9,
            value: ['64377c685731f079ab84528e', '64268bff054933074eba2085'],
        },
        { key: 'wentileixing', operation: 6, value: ['6436c41a9bb1351355597410'] },
        { key: 'created_at', operation: 4, value: [beginSec, endSec] },
    ];
}

function mergeCreatedAtIntoDataFilter(
    filters: unknown[],
    beginSec: number,
    endSec: number,
): unknown[] {
    const out = filters.map((f) => {
        if (!f || typeof f !== 'object') {
            return f;
        }
        const row = f as Record<string, unknown>;
        if (row.key === 'created_at') {
            return { ...row, value: [beginSec, endSec] };
        }
        return f;
    });
    const hasCreated = out.some(
        (f) => f && typeof f === 'object' && (f as Record<string, unknown>).key === 'created_at',
    );
    if (!hasCreated) {
        out.push({ key: 'created_at', operation: 4, value: [beginSec, endSec] });
    }
    return out;
}

function parseInsightReportMetricCount(json: unknown): number | null {
    const root = json as {
        code?: number;
        data?: { value?: { rows?: unknown[]; metrics?: unknown[] } };
    };
    if (root.code != null && root.code !== 200) {
        return null;
    }
    const val = root?.data?.value;
    if (!val?.rows?.length || !val.metrics?.length) {
        return null;
    }
    const metrics = val.metrics as Array<{ real_key?: string }>;
    const realKey = metrics[0]?.real_key;
    if (!realKey) {
        return null;
    }
    const row = val.rows[0] as Record<string, unknown>;
    const n = row[realKey];
    return typeof n === 'number' && !Number.isNaN(n) ? n : null;
}

/**
 * 与浏览器 cURL 一致的完整报表 POST 体（仅时间条件随周期变化）。
 */
function buildInsightReportContentBody(start: Date, end: Date): Record<string, unknown> {
    const tpl = process.env.PINGCODE_INSIGHT_FEEDBACK_REQUEST_BODY_JSON;
    if (tpl && tpl.trim()) {
        const beginSec = Math.floor(start.getTime() / 1000);
        const endSec = Math.floor(end.getTime() / 1000);
        const replaced = tpl
            .replace(/\{\{BEGIN\}\}/g, String(beginSec))
            .replace(/\{\{END\}\}/g, String(endSec));
        try {
            return JSON.parse(replaced) as Record<string, unknown>;
        } catch (e) {
            console.error('[pingcode-insight] PINGCODE_INSIGHT_FEEDBACK_REQUEST_BODY_JSON 解析失败', e);
        }
    }

    const filters = buildInsightFeedbackDataFilter(start, end);
    const reportId =
        process.env.PINGCODE_INSIGHT_FEEDBACK_REPORT_ID || DEFAULT_INSIGHT_FEEDBACK_REPORT_ID;
    const viewId = process.env.PINGCODE_INSIGHT_VIEW_ID || DEFAULT_INSIGHT_VIEW_ID;

    return {
        _id: reportId,
        view_id: viewId,
        name: '线上问题总数（不含不解决&已拒绝）',
        description: null,
        chart_type: 3,
        dataset: 'work_item',
        metrics: [
            {
                key: 'count',
                real_key: 'count_1707036804144_121',
                display_alias: '工作项数量',
                settings: {},
                warning_line_settings: [],
                axis_position: 'left',
                name: '工作项数量',
                description: '统计所有的工作项数量。',
                type: 991,
                unit: '个',
            },
        ],
        dimensions: [],
        data_filter: filters,
        fine_grained: [],
        show_empty: 0,
        category_ids: [],
        is_drill: 0,
        style_config: {},
        created_at: 1689141138,
        created_by: 'bebbc9fd88d44935886fd15daf532454',
        updated_at: 1769169696,
        updated_by: 'bebbc9fd88d44935886fd15daf532454',
        is_deleted: 0,
        is_archived: 0,
        team: '64268bff92c8483900d9f363',
        filter_logic: 1,
        filter_type: 1,
        period_over_period: null,
        row_limit: 50,
        broad_object_type: 'insight_view',
        dimension_cols: [],
        is_system: 0,
        report_type: 1,
        short_id: 'R_YOI7xg',
        expr_filter: { expression: '', expression_snapshot: {} },
        key: null,
        origin_dimensions: [],
        origin_data_filter: filters.map((f) =>
            typeof f === 'object' && f !== null ? { ...(f as object) } : f,
        ),
        panel_ids: ['64ae24b1205ec4b3a221dad2'],
    };
}

/**
 * 拉取 Insight 报表「线上问题总数（不含不解决&已拒绝）」的计数值；失败返回 null（由上层回退为工作项条数）。
 */
export async function fetchInsightFeedbackReportCount(
    start: Date,
    end: Date,
): Promise<number | null> {
    if (process.env.PINGCODE_INSIGHT_FEEDBACK_DISABLE === '1') {
        return null;
    }
    const base = (process.env.PINGCODE_API_BASE || DEFAULT_API_BASE).replace(/\/$/, '');
    const cookie = process.env.PINGCODE_COOKIE;

    const accessToken = await resolvePingCodeAccessToken();
    if (!accessToken && !cookie) {
        return null;
    }

    const path =
        process.env.PINGCODE_INSIGHT_FEEDBACK_PATH?.trim() || DEFAULT_INSIGHT_CONTENT_PATH;

    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/plain, */*',
    };
    if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
    }
    if (cookie) {
        headers.Cookie = cookie;
    }

    try {
        const body = buildInsightReportContentBody(start, end);
        const res = await fetch(`${base}${path}`, {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
            cache: 'no-store',
        });

        const text = await res.text();
        if (!res.ok) {
            if (process.env.NODE_ENV === 'development') {
                console.error('[pingcode-insight] report/content HTTP', res.status, text.slice(0, 500));
            }
            return null;
        }
        let json: unknown;
        try {
            json = JSON.parse(text) as unknown;
        } catch {
            return null;
        }
        const n = parseInsightReportMetricCount(json);
        if (process.env.NODE_ENV === 'development') {
            console.log('[pingcode-insight] 有效反馈报表 count=', n, 'path=', path);
        }
        return n;
    } catch (e) {
        console.error('[pingcode-insight] fetch failed', e);
        return null;
    }
}
