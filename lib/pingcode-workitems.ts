/**
 * PingCode 工作项拉取（与浏览器 Network 一致，本仓库不依赖 pingcode_plugin）。
 *
 * 默认：POST /api/agile/projects/{projectId}/defect/views/{viewId}/content
 * （含问题类型 wentileixing=线上问题 等 criteria，与页面缺陷列表同源）
 *
 * 备选：POST /api/agile/queries/{savedQueryId}/work-items（设 PINGCODE_FETCH_MODE=queries）
 *
 * 单条链接：https://pingcode.intra.gaoding.com/pjm/items/{_id}
 */
import type { PingCodeNormalizedItem } from './quality-report-types';
import { resolvePingCodeAccessToken } from './pingcode-auth';

/** 保存查询模式下的默认 ID（仅 PINGCODE_FETCH_MODE=queries 时使用） */
export const DEFAULT_PINGCODE_QUERY_ID = 'zEj6THVU';

/** Agile 项目 ID（与 defect/content 请求 URL 一致） */
export const DEFAULT_PINGCODE_AGILE_PROJECT_ID = '643541adddba7cfcfadc01ca';

/**
 * 缺陷视图后端 ID（页面 URL 中 slug zEj6THVU 对应 views/ 后的 ObjectId）
 * 以浏览器 Network 中 .../defect/views/{id}/content 为准
 */
export const DEFAULT_PINGCODE_DEFECT_VIEW_ID = '652692c1a5244157b8845e2f';

/** 缺陷列表 addon_setting_id（与浏览器请求体一致） */
export const DEFAULT_PINGCODE_DEFECT_ADDON_SETTING_ID = '643541adddba7cfcfadc01ce';

/** 问题类型「线上问题」选项 ID（wentileixing 条件 value） */
export const DEFAULT_PINGCODE_WENTILEIXING_ONLINE_ID = '6436c41a9bb1351355597410';

const DEFAULT_API_BASE = 'https://pingcode.intra.gaoding.com';
const DEFAULT_QUERY_ID = DEFAULT_PINGCODE_QUERY_ID;

/** 默认数据来源说明（仅用于 meta 展示，不参与请求） */
export const DEFAULT_PINGCODE_DEFECT_SOURCE_URL =
    'https://pingcode.intra.gaoding.com/pjm/projects/HLGISV/defect/zEj6THVU';

/** Insight 仪表盘（与指标口径说明对齐，不参与 API 请求） */
export const DEFAULT_PINGCODE_INSIGHT_URL =
    'https://pingcode.intra.gaoding.com/insight/views/HLG/dashboards/0rclt9EX';

/**
 * 终态「已修复」类状态，与 Insight「线上问题修复率」一致；可用 PINGCODE_RESOLVED_STATE_REGEX 覆盖（不含 / 分隔）
 */
function resolvedStatePattern(): RegExp {
    const raw = (process.env.PINGCODE_RESOLVED_STATE_REGEX || '').trim();
    if (raw) {
        try {
            return new RegExp(raw, 'i');
        } catch {
            console.error('[pingcode] PINGCODE_RESOLVED_STATE_REGEX 无效，使用默认');
        }
    }
    return /已关闭|已完成|已解决|已验证|已发布|已修复|验证通过|已上线|归档|Done|Closed|Resolved/i;
}


/** 欢乐逛平台选项 ID 到名称的映射 */
const HUANLEGUANG_PLATFORM_MAP: Record<string, string> = {
    '64b8b16e66263491b2315252': '欢乐逛打折',
    '67872a0594cf549f598c3b1e': '多店铺',
    '67872a0594cf549f598c3b1f': '后台',
    '64b8b16e66263491b2315253': '稿定商品 - 抖音',
    '64b8b16e66263491b2315254': '稿定商品 - 小红书',
    '64b8b16e66263491b2315255': '稿定商品 -1688',
    '64b8b16e66263491b2315256': '稿定商品 - 拼多多',
    '64b8b16e66263491b2315257': '稿定商品 - 京东',
    '64b8b16e66263491b2315258': '稿定商品 - 快手',
    '64b8b16e66263491b2315259': '稿定商品 - 微信小店',
    '64b8b16e66263491b231525a': '稿定商品 - 微信小商店 (旧)',
    '64b8b16e66263491b231525b': '稿定视频 - 淘宝',
    '64b8b16e66263491b231525c': '稿定视频 -1688',
    '64b8b16e66263491b231525d': '稿定设计 - 淘宝',
    '64b8b16e66263491b231525e': '稿定设计 - 抖音',
    '64b8b16e66263491b231525f': '稿定设计 - 有赞',
    '64b8b16e66263491b2315260': '稿定设计 - 拼多多',
    '64b8b16e66263491b2315261': '稿定设计 - 快手',
    '64b8b16e66263491b2315262': '稿定设计 - 唯品会',
    '64d34bfb977c7212dbf3c758': '稿定设计 -1688',
    '64b90bc566263491b231e09e': 'CRM+CID',
    '64b90bc566263491b231e09f': '官方合作项目',
    '64c0dc8066263491b2349265': '阿里妈妈',
    '64eea6211a8a6a963d45084d': '巨量引擎',
    '64d34bfb977c7212dbf3c752': '稿定商品 -1688 分销',
    '64d34bfb977c7212dbf3c756': '稿定商品 - 爱库存',
    '64d34bfb977c7212dbf3c757': '稿定商品 - 淘宝',
    '64d34bfb977c7212dbf3c759': '逛打单 - 淘宝',
    '64d34bfb977c7212dbf3c75a': '逛打单 -1688',
    '64d34bfb977c7212dbf3c75b': '逛打单 - 拼多多',
    '64d34bfb977c7212dbf3c75c': '淘宝小程序',
    '64d34bfb977c7212dbf3c761': '欢乐逛 CRM 应用',
    '658a7b4227085c9d4d39c3f2': '小时达',
    '65e5612a71f888dc95445126': 'Tiktok',
    '67da1eeab5029380d4399fcc': '巨量千川',
    '6882ecc9e97febe92a4f4eab': '京东微应用',
};
/** 问题分类选项 ID 到名称的映射 */
const PROBLEM_CATEGORY_MAP: Record<string, string> = {
    '64b8cff766263491b2316314': '代码缺陷',
    '64b8cff766263491b2316315': '第三方问题',
    '64b8cff766263491b2316316': '非问题',
    '64b8cff766263491b2316317': '无法复现',
    '64b8cff766263491b2316318': '需求设计缺陷',
    '64b8cff766263491b2316319': 'UI 设计缺陷',
    '64b8cff766263491b231631a': '重复提交',
};

/** 缺陷类别选项 ID 到名称的映射 */
const DEFECT_TYPE_MAP: Record<string, string> = {
    '6436c21c2ca5bce20743db6b': '无',
    '5cd93686e32f8d44d0070001': '功能',
    '5cd93686e32f8d44d0070002': '性能',
    '5cd93686e32f8d44d0070003': '用户体验',
    '5cd93686e32f8d44d0070006': '兼容性',
    '5cd93686e32f8d44d0070004': '安全',
    '5cd93686e32f8d44d0070005': '数据',
    '5cd93686e32f8d44d0070007': '资金',
    '6436c21c2ca5bce20743db6c': '埋点',
    '65e6b52771f888dc95453b98': '应用风险',
};



function extractPropertyText(value: unknown): string {
    if (value == null) {
        return '';
    }
    if (typeof value === 'string') {
        return value.trim();
    }
    if (typeof value === 'object' && value !== null && 'name' in value) {
        return String((value as { name?: string }).name ?? '').trim();
    }
    return String(value).trim();
}

/**
 * 从 properties 数组中按字段名模糊匹配取值（PingCode 各环境 label 可能不同）
 */
function getPropertyValueByLabel(
    row: Record<string, unknown>,
    labelPatterns: RegExp[],
): string | undefined {
    const props = row.properties;
    if (!Array.isArray(props)) {
        return undefined;
    }
    for (const p of props) {
        if (!p || typeof p !== 'object') {
            continue;
        }
        const pr = p as Record<string, unknown>;
        const label = String(pr.name ?? pr.label ?? pr.field_name ?? pr.title ?? '');
        if (!labelPatterns.some((re) => re.test(label))) {
            continue;
        }
        const v = extractPropertyText(pr.value);
        if (v) {
            return v;
        }
    }
    return undefined;
}

function inferNewIntro(row: Record<string, unknown>, title: string, props?: Record<string, any>, propsArray?: any[]): boolean {
    // 6436c1be2ca5bce20743db1a = 新引入（问题来源字段）
    const NEW_INTRO_SOURCE_ID = '6436c1be2ca5bce20743db1a';
    
    // 优先从 properties 数组中提取"问题来源"（wentilaiyuan）字段
    const rowProps = propsArray || row.properties;
    if (Array.isArray(rowProps)) {
        for (const p of rowProps) {
            if (!p || typeof p !== 'object') {
                continue;
            }
            const pr = p as Record<string, unknown>;
            const fieldName = String(pr.field_name ?? '');
            const name = String(pr.name ?? '');
            // 匹配"问题来源"字段
            if (fieldName === 'wentilaiyuan' || name === '问题来源') {
                const value = pr.value;
                // value 可能是字符串 ID 或对象
                const sourceId = typeof value === 'string' ? value : 
                                 (value && typeof value === 'object' ? String((value as { _id?: string; id?: string })._id ?? (value as { _id?: string; id?: string }).id ?? '') : String(value ?? ''));
                if (sourceId === NEW_INTRO_SOURCE_ID) {
                    console.log('[newintro] Found 新引入 from wentilaiyuan field for item', row._id);
                    return true;
                }
                break;
            }
        }
    }
    
    // 兼容：从传入的 props 对象获取
    if (props?.wentilaiyuan) {
        const sourceId = typeof props.wentilaiyuan === 'string' ? props.wentilaiyuan : 
                         (props.wentilaiyuan?._id ?? props.wentilaiyuan?.id ?? String(props.wentilaiyuan));
        if (sourceId === NEW_INTRO_SOURCE_ID) {
            return true;
        }
    }
    
    // 兼容：从标题判断
    if (/新引入/.test(title)) {
        return true;
    }
    
    return false;
}

function inferCodeDefectOnline(
    issueTypeName: string | undefined,
    row: Record<string, unknown>,
    title: string,
): boolean {
    const fromProp = getPropertyValueByLabel(row, [/问题类型|子类型|缺陷类型|类型/i]);
    const blob = `${issueTypeName || ''} ${fromProp || ''} ${title}`;
    if (/代码缺陷/.test(blob) && /线上/.test(blob)) {
        return true;
    }
    if (issueTypeName && /代码缺陷.*线上|线上.*代码缺陷/.test(issueTypeName.replace(/\s/g, ''))) {
        return true;
    }
    return false;
}

function inferPlatform(row: Record<string, unknown>, title: string, propsArray?: any[]): string | undefined {
    // 优先从"欢乐逛平台"字段（key: huanleguangpingtai）获取
    // 支持两种格式：1) 对象格式 { huanleguangpingtai: [...] }  2) 数组格式 [{ field_name: 'huanleguangpingtai', value: [...] }]
    
    // 1. 先尝试对象格式（直接从 properties 对象访问）
    const propsObj = row.properties as Record<string, any> | undefined;
    if (propsObj?.huanleguangpingtai) {
        const value = propsObj.huanleguangpingtai;
        let platformId: string | undefined;
        if (Array.isArray(value) && value.length > 0) {
            platformId = String(value[0]);
        } else if (typeof value === 'string') {
            platformId = value;
        }
        
        if (platformId && HUANLEGUANG_PLATFORM_MAP[platformId]) {
            const platformName = HUANLEGUANG_PLATFORM_MAP[platformId];
            console.log('[platform] Found (obj) 欢乐逛平台:', platformName, '(ID:', platformId, ') for item', row._id);
            return platformName;
        } else if (platformId) {
            console.log('[platform] Unknown platform ID (obj):', platformId, 'for item', row._id);
        }
    }
    
    // 2. 再尝试数组格式（遍历 properties 数组）
    const props = propsArray || (Array.isArray(row.properties) ? row.properties : []);
    if (Array.isArray(props)) {
        for (const p of props) {
            if (!p || typeof p !== 'object') {
                continue;
            }
            const pr = p as Record<string, unknown>;
            const fieldName = String(pr.field_name ?? '');
            const name = String(pr.name ?? '');
            const label = String(pr.label ?? '');
            
            // 精确匹配"欢乐逛平台"字段
            if (fieldName === 'huanleguangpingtai' || name === '欢乐逛平台' || label === '欢乐逛平台') {
                const value = pr.value;
                // value 可能是数组（如 ['64b8b16e66263491b2315252']）或字符串或对象
                let platformId: string | undefined;
                if (Array.isArray(value) && value.length > 0) {
                    platformId = String(value[0]);
                } else if (typeof value === 'string') {
                    platformId = value;
                } else if (value && typeof value === 'object') {
                    platformId = String((value as { _id?: string; id?: string })._id ?? (value as { _id?: string; id?: string }).id ?? '');
                }
                
                if (platformId && HUANLEGUANG_PLATFORM_MAP[platformId]) {
                    const platformName = HUANLEGUANG_PLATFORM_MAP[platformId];
                    console.log('[platform] Found (arr) 欢乐逛平台:', platformName, '(ID:', platformId, ') for item', row._id);
                    return platformName;
                } else if (platformId) {
                    console.log('[platform] Unknown platform ID (arr):', platformId, 'for item', row._id);
                }
            }
        }
    }
    
    // 备选：从其他平台相关字段获取
    const v = getPropertyValueByLabel(row, [/平台 | 产品 | 业务 | 应用 | 端 | 渠道/i]);
    if (v) {
        return v.slice(0, 48);
    }
    
    // 最后从标题中提取
    const m = title.match(/[「【]([^】」]{2,20})[」\]]/);
    if (m) {
        return m[1].trim();
    }
    return undefined;
}

function inRange(iso: string, start: Date, end: Date): boolean {
    const t = new Date(iso).getTime();
    return t >= start.getTime() && t <= end.getTime();
}

/**
 * 从标题/标签解析业务分类（资损、回滚等）
 */
export function classifyTitle(title: string): {
    isFinancialLoss: boolean;
    isRollback: boolean;
    isP1Plus: boolean;
    side: 'frontend' | 'backend' | 'unknown';
} {
    const t = title;
    const isFinancialLoss = /资损/.test(t);
    const isRollback = /回滚/.test(t);
    const isP1Plus = /【\s*P[01]\s*】|P0|P1|优先级[：:]\s*P[01]/i.test(t) || /P1/.test(t);
    let side: 'frontend' | 'backend' | 'unknown' = 'unknown';
    if (/前端|front/i.test(t)) {
        side = 'frontend';
    }
    if (/后端|back|server/i.test(t)) {
        side = 'backend';
    }
    return { isFinancialLoss, isRollback, isP1Plus, side };
}

type StateLookup = { _id: string; name: string };
type PriorityLookup = { _id: string; name: string };

function getCreatedIso(row: Record<string, unknown>): string | null {
    const created = row.created as { date?: number } | undefined;
    if (created?.date != null) {
        return new Date(created.date * 1000).toISOString();
    }
    if (typeof row.created === 'number') {
        const ts = row.created;
        return new Date(ts > 1e12 ? ts : ts * 1000).toISOString();
    }
    const createdAtObj = row.created_at;
    if (createdAtObj && typeof createdAtObj === 'object' && 'date' in createdAtObj) {
        const d = (createdAtObj as { date?: number }).date;
        if (d != null) {
            return new Date(d * 1000).toISOString();
        }
    }
    if (typeof row.created_at === 'number') {
        const ts = row.created_at;
        return new Date(ts > 1e12 ? ts : ts * 1000).toISOString();
    }
    if (typeof row.created_at === 'string') {
        const d = new Date(row.created_at);
        if (!Number.isNaN(d.getTime())) {
            return d.toISOString();
        }
    }
    const start = row.start as { date?: number } | undefined;
    if (start?.date != null) {
        return new Date(start.date * 1000).toISOString();
    }
    const crt = row.crtime ?? row.create_time ?? row.ctime;
    if (typeof crt === 'number') {
        const ts = crt;
        return new Date(ts > 1e12 ? ts : ts * 1000).toISOString();
    }
    if (typeof crt === 'string') {
        const d = new Date(crt);
        if (!Number.isNaN(d.getTime())) {
            return d.toISOString();
        }
    }
    return null;
}

function buildCriteriaForRange(start: Date, end: Date): Record<string, unknown> {
    const beginSec = Math.floor(start.getTime() / 1000);
    const endSec = Math.floor(end.getTime() / 1000);
    
    // 优化：过滤 2025 年 1 月 1 日之前的数据，不再请求
    const MIN_CREATE_TIMESTAMP = Math.floor(new Date('2025-01-01').getTime() / 1000);
    const effectiveBegin = Math.max(beginSec, MIN_CREATE_TIMESTAMP);
    
    const raw = process.env.PINGCODE_CRITERIA_JSON;
    if (raw && raw.trim()) {
        try {
            const parsed = JSON.parse(raw) as Record<string, unknown>;
            return {
                ...parsed,
                date_range: { begin: effectiveBegin, end: endSec },
            };
        } catch (e) {
            console.error('[pingcode] PINGCODE_CRITERIA_JSON 解析失败', e);
        }
    }
    return {
        search: { keywords: '', scopes: ['identifier', 'title'] },
        conditions: [],
        mode: 1,
        sort_by: 'created_at',
        sort_type: -1,
        date_range: { begin: effectiveBegin, end: endSec },
    };
}

/**
 * 缺陷列表默认条件：问题类型 wentileixing = 线上问题（选项 ID 可 env 覆盖）
 * 如果查询结果为空，尝试不使用问题类型过滤
 */
function defaultDefectCriteriaConditions(): unknown[] {
    // 检查是否配置了自定义的问题类型 ID
    const optId =
        process.env.PINGCODE_WENTILEIXING_OPTION_ID || DEFAULT_PINGCODE_WENTILEIXING_ONLINE_ID;
    
    // 如果配置了 SKIP_ONLINE_FILTER，则不过滤问题类型，返回所有缺陷
    if (process.env.PINGCODE_SKIP_ONLINE_FILTER === 'true') {
        console.log('[pingcode] 跳过线上问题过滤，查询所有缺陷');
        return [];
    }
    
    return [
        {
            operation: 6,
            property_key: 'wentileixing',
            value: [optId],
            logic: 1,
        },
    ];
}

/**
 * 与浏览器 POST .../defect/views/.../content 的 criteria 一致，并合并统计周期 date_range
 */
function buildDefectViewCriteriaForRange(start: Date, end: Date): Record<string, unknown> {
    const beginSec = Math.floor(start.getTime() / 1000);
    const endSec = Math.floor(end.getTime() / 1000);
    
    // 优化：过滤 2025 年 1 月 1 日之前的数据，不再请求
    const MIN_CREATE_TIMESTAMP = Math.floor(new Date('2025-01-01').getTime() / 1000);
    const effectiveBegin = Math.max(beginSec, MIN_CREATE_TIMESTAMP);
    
    const raw = process.env.PINGCODE_DEFECT_CRITERIA_JSON;
    if (raw && raw.trim()) {
        try {
            const parsed = JSON.parse(raw) as Record<string, unknown>;
            return {
                ...parsed,
                date_range: { begin: effectiveBegin, end: endSec },
            };
        } catch (e) {
            console.error('[pingcode] PINGCODE_DEFECT_CRITERIA_JSON 解析失败', e);
        }
    }
    return {
        search: { keywords: '', scopes: ['identifier', 'title'] },
        condition_logic: 1,
        sort_by: 'created_at',
        sort_direction: -1,
        conditions: defaultDefectCriteriaConditions(),
        mode: 1,
        pql: '',
        pql_snapshot: {},
        group_by: '',
        show_type: 2,
        sort_type: -1,
        date_range: { begin: effectiveBegin, end: endSec },
    };
}

type AgileListPayload = {
    value: unknown[];
    page_count?: number;
    references?: { lookups?: { states?: StateLookup[]; priorities?: PriorityLookup[]; } | null; } | null;
};

function extractAgileListPayload(json: unknown): AgileListPayload {
    const root = json as { data?: Record<string, unknown> };
    const data = root?.data;
    if (!data || typeof data !== 'object') {
        return { value: [] };
    }
    const candidates = [
        data.value,
        data.list,
        data.items,
        (data as { work_items?: unknown }).work_items,
    ];
    for (const c of candidates) {
        if (Array.isArray(c)) {
            return {
                value: c,
                page_count: typeof data.page_count === 'number' ? data.page_count : undefined,
                references: data.references as AgileListPayload['references'],
            };
        }
    }
    return { value: [] };
}

/**
 * 从 Agile 工作项行解析「问题类型」展示名（字段结构因实例略有差异）
 */
function getIssueTypeName(row: Record<string, unknown>): string | undefined {
    const t = row.type;
    if (t && typeof t === 'object' && t !== null && 'name' in t) {
        const n = (t as { name?: string }).name;
        if (typeof n === 'string' && n.trim()) {
            return n.trim();
        }
    }
    const w = row.work_item_type;
    if (w && typeof w === 'object' && w !== null && 'name' in w) {
        const n = (w as { name?: string }).name;
        if (typeof n === 'string' && n.trim()) {
            return n.trim();
        }
    }
    if (typeof row.issue_type_name === 'string' && row.issue_type_name.trim()) {
        return row.issue_type_name.trim();
    }
    const props = row.properties;
    if (Array.isArray(props)) {
        for (const p of props) {
            if (!p || typeof p !== 'object') {
                continue;
            }
            const pr = p as Record<string, unknown>;
            const label = String(pr.name ?? pr.label ?? pr.field_name ?? '');
            if (/问题类型|issue\s*type/i.test(label)) {
                const v = pr.value;
                if (typeof v === 'string' && v.trim()) {
                    return v.trim();
                }
                if (v && typeof v === 'object' && 'name' in v) {
                    const vn = (v as { name?: string }).name;
                    if (typeof vn === 'string' && vn.trim()) {
                        return vn.trim();
                    }
                }
            }
        }
    }
    return undefined;
}

/**
 * 若配置了 PINGCODE_ISSUE_TYPE_NAME（如「线上问题」），仅保留该问题类型。
 * 未解析到 issueTypeName 时保留条目（避免误杀：保存查询本身可能已限定类型）。
 */
function applyIssueTypeNameFilter(items: PingCodeNormalizedItem[]): PingCodeNormalizedItem[] {
    const want = (process.env.PINGCODE_ISSUE_TYPE_NAME || '').trim();
    if (!want) {
        return items;
    }
    return items.filter((i) => {
        if (!i.issueTypeName) {
            return true;
        }
        return i.issueTypeName === want || i.issueTypeName.includes(want);
    });
}

function resolveStateName(
    stateId: unknown,
    lookups: StateLookup[] | undefined,
): string {
    if (!stateId || !lookups?.length) {
        return '';
    }
    const sid = String(stateId);
    const found = lookups.find((s) => s._id === sid);
    return found?.name ?? '';
}

/**
 * POST .../defect/views/{viewId}/content（与浏览器 cURL 一致），分页拉取后按创建时间过滤。
 */
async function fetchDefectViewContentForRange(
    start: Date,
    end: Date,
): Promise<PingCodeNormalizedItem[]> {
    const base = (process.env.PINGCODE_API_BASE || DEFAULT_API_BASE).replace(/\/$/, '');
    const cookie = process.env.PINGCODE_COOKIE;
    const projectId = process.env.PINGCODE_AGILE_PROJECT_ID || DEFAULT_PINGCODE_AGILE_PROJECT_ID;
    const viewId = process.env.PINGCODE_DEFECT_VIEW_ID || DEFAULT_PINGCODE_DEFECT_VIEW_ID;
    const addonId =
        process.env.PINGCODE_DEFECT_ADDON_SETTING_ID || DEFAULT_PINGCODE_DEFECT_ADDON_SETTING_ID;

    const accessToken = await resolvePingCodeAccessToken();
    if (!accessToken && !cookie) {
        return [];
    }

    const path = `/api/agile/projects/${projectId}/defect/views/${viewId}/content`;
    const criteria = buildDefectViewCriteriaForRange(start, end);
    
    // 优化：使用最大页面大小（默认 500，可通过环境变量调整）
    // PingCode 默认 20 条/页，最大支持 500 条/页
    const pageSize = parseInt(process.env.PINGCODE_PAGE_SIZE || '500', 10);
    
    // 调试：输出实际查询的时间范围
    const criteriaBegin = (criteria.date_range as { begin?: number })?.begin;
    console.log(
        '[pingcode] 查询时间范围:',
        '原始开始:', start.toISOString(),
        '实际开始:', criteriaBegin ? new Date(criteriaBegin * 1000).toISOString() : 'N/A',
        '结束:', end.toISOString(),
        'pageSize:', pageSize,
    );

    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
    };
    if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
    }
    if (cookie) {
        headers.Cookie = cookie;
    }

    const all: PingCodeNormalizedItem[] = [];
    let stateLookups: StateLookup[] | undefined;
    let priorityLookups: PriorityLookup[] | undefined;

    try {
        let pi = 0;
        let pageCount = 1;
        const maxPages = 8; // 优化：限制最多 8 页（500*8=4000 条）
        const requestTimeout = 30000; // 30 秒超时

        while (pi < pageCount && pi < maxPages) {
            const crit = {
                ...criteria,
                sort_by: criteria.sort_by ?? 'created_at',
                sort_type: criteria.sort_type ?? -1,
                sort_direction:
                    typeof criteria.sort_direction === 'number' ? criteria.sort_direction : -1,
                // 在 criteria 中也添加分页配置（某些 API 需要）
                page_size: pageSize,
                page_index: pi,
            };
            const body = {
                addon_setting_id: addonId,
                criteria: crit,
                pi,
                ps: pageSize,
            };

            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), requestTimeout);
            
            const res = await fetch(`${base}${path}`, {
                method: 'POST',
                headers,
                body: JSON.stringify(body),
                cache: 'no-store',
                signal: controller.signal,
            });
            
            clearTimeout(timeoutId);

            if (!res.ok) {
                const errText = await res.text().catch(() => '');
                console.error('[pingcode] defect/content HTTP', res.status, errText.slice(0, 500));
                break;
            }

            const json = await res.json();
            const data = extractAgileListPayload(json);
            
            // 调试：记录每页实际返回的数据量
            if (process.env.NODE_ENV === 'development' || pi === 0) {
                console.log(
                    `[pingcode] defect/content page ${pi}: count=${data.value.length}, page_count=${data.page_count}, requested_ps=${pageSize}`,
                );
            }
            if (!data.value.length) {
                break;
            }

            if (data.references?.lookups?.states?.length) {
                stateLookups = data.references.lookups.states;
            }
            if (data.references?.lookups?.priorities?.length) {
                priorityLookups = data.references.lookups.priorities;
                if (pi === 0) {
                    console.log('[priority-lookup] Found priorities:', JSON.stringify(priorityLookups));
                }
            } else {
                if (pi === 0) {
                    console.log('[priority-lookup] No priorities in references, keys:', Object.keys(data.references?.lookups || {}));
                    // 检查第一个工作项的 priority 字段
                    if (data.value?.length > 0) {
                        const first = data.value[0] as any;
                        console.log('[priority-lookup] First item priority:', JSON.stringify(first.priority));
                    }
                }
            }

            const batch = normalizeAgileWorkItems(data.value, stateLookups, priorityLookups, base);
            const filteredBatch = applyIssueTypeNameFilter(batch);
            const trustQueryDateOnly = process.env.PINGCODE_TRUST_QUERY_DATE_ONLY === '1';
            for (const it of filteredBatch) {
                if (trustQueryDateOnly || inRange(it.createdAt, start, end)) {
                    all.push(it);
                }
            }
            if (
                process.env.NODE_ENV === 'development' &&
                pi === 0 &&
                filteredBatch.length > 0 &&
                all.length === 0 &&
                !trustQueryDateOnly
            ) {
                const sample = filteredBatch[0];
                console.warn(
                    '[pingcode] 本页工单在客户端日期过滤后为空（检查创建时间字段或设 PINGCODE_TRUST_QUERY_DATE_ONLY=1）',
                    'sample createdAt=',
                    sample?.createdAt,
                    'range=',
                    start.toISOString(),
                    end.toISOString(),
                );
            }

            pageCount = typeof data.page_count === 'number' ? data.page_count : pi + 1;
            if (data.value.length < pageSize) {
                break;
            }
            pi += 1;
        }
    } catch (e) {
        console.error('[pingcode] fetch failed', e);
        return [];
    }

    return all;
}

/**
 * 备选：POST /api/agile/queries/{id}/work-items（保存查询）
 */
async function fetchAgileQueryWorkItemsForRange(
    start: Date,
    end: Date,
): Promise<PingCodeNormalizedItem[]> {
    const base = (process.env.PINGCODE_API_BASE || DEFAULT_API_BASE).replace(/\/$/, '');
    const cookie = process.env.PINGCODE_COOKIE;
    const queryId = process.env.PINGCODE_QUERY_ID || DEFAULT_QUERY_ID;

    const accessToken = await resolvePingCodeAccessToken();
    if (!accessToken && !cookie) {
        return [];
    }

    const path = `/api/agile/queries/${queryId}/work-items`;
    const criteria = buildCriteriaForRange(start, end);
    // 优化：使用最大页面大小 500（PingCode 上限）
    const pageSize = Math.min(
        500,
        Math.max(20, parseInt(process.env.PINGCODE_PAGE_SIZE || '500', 10) || 500),
    );

    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
    };
    if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
    }
    if (cookie) {
        headers.Cookie = cookie;
    }

    const all: PingCodeNormalizedItem[] = [];
    let stateLookups: StateLookup[] | undefined;

    try {
        let pi = 0;
        let pageCount = 1;
        const maxPages = 10; // 优化：限制最多 10 页（500*10=5000 条）

        while (pi < pageCount && pi < maxPages) {
            const body = {
                criteria: {
                    ...criteria,
                    sort_by: criteria.sort_by ?? 'created_at',
                    sort_type: criteria.sort_type ?? -1,
                },
                pi,
                ps: pageSize,
            };

            const res = await fetch(`${base}${path}`, {
                method: 'POST',
                headers,
                body: JSON.stringify(body),
                cache: 'no-store',
            });

            if (!res.ok) {
                const errText = await res.text().catch(() => '');
                console.error('[pingcode] work-items HTTP', res.status, errText.slice(0, 500));
                break;
            }

            const json = (await res.json()) as {
                data?: {
                    value?: unknown[];
                    page_count?: number;
                    references?: { lookups?: { states?: StateLookup[] } };
                };
            };

            const data = json.data;
            if (process.env.NODE_ENV === 'development' && pi === 0) {
                console.log(
                    '[pingcode] queries/work-items page 0: count=',
                    data?.value?.length ?? 0,
                    'page_count=',
                    data?.page_count,
                );
            }
            if (!data?.value?.length) {
                break;
            }

            if (data.references?.lookups?.states?.length) {
                stateLookups = data.references.lookups.states;
            }
            const priorityLookups = (data.references?.lookups as { priorities?: PriorityLookup[] } | undefined)?.priorities;

            const batch = normalizeAgileWorkItems(data.value, stateLookups, priorityLookups, base);
            const filteredBatch = applyIssueTypeNameFilter(batch);
            const trustQueryDateOnly = process.env.PINGCODE_TRUST_QUERY_DATE_ONLY === '1';
            for (const it of filteredBatch) {
                if (trustQueryDateOnly || inRange(it.createdAt, start, end)) {
                    all.push(it);
                }
            }
            if (
                process.env.NODE_ENV === 'development' &&
                pi === 0 &&
                filteredBatch.length > 0 &&
                all.length === 0 &&
                !trustQueryDateOnly
            ) {
                const sample = filteredBatch[0];
                console.warn(
                    '[pingcode] 本页工单在客户端日期过滤后为空（检查创建时间字段或设 PINGCODE_TRUST_QUERY_DATE_ONLY=1）',
                    'sample createdAt=',
                    sample?.createdAt,
                    'range=',
                    start.toISOString(),
                    end.toISOString(),
                );
            }

            pageCount = typeof data.page_count === 'number' ? data.page_count : pi + 1;
            if (data.value.length < pageSize) {
                break;
            }
            pi += 1;
        }
    } catch (e) {
        console.error('[pingcode] fetch failed', e);
        return [];
    }

    return all;
}

/**
 * 拉取时间范围内工作项（分页）。
 * 默认走缺陷列表 content API；PINGCODE_FETCH_MODE=queries 时走保存查询 work-items。
 */
export async function fetchPingCodeItemsForRange(
    start: Date,
    end: Date,
): Promise<PingCodeNormalizedItem[]> {
    const mode = (process.env.PINGCODE_FETCH_MODE || 'defect-content').trim();
    if (mode === 'queries') {
        return fetchAgileQueryWorkItemsForRange(start, end);
    }
    return fetchDefectViewContentForRange(start, end);
}

function normalizeAgileWorkItems(
    rawList: unknown[],
    stateLookups: StateLookup[] | undefined,
    priorityLookups: PriorityLookup[] | undefined,
    baseUrl: string,
): PingCodeNormalizedItem[] {
    const out: PingCodeNormalizedItem[] = [];
    for (const row of rawList) {
        if (!row || typeof row !== 'object') {
            continue;
        }
        const r = row as Record<string, unknown>;
        const _id = r._id != null ? String(r._id) : '';
        const title = String(r.title ?? '');
        if (!_id || !title) {
            continue;
        }

        const createdIso = getCreatedIso(r);
        if (!createdIso) {
            if (process.env.NODE_ENV === 'development') {
                console.warn('[pingcode] 跳过无创建时间字段的工作项', _id);
            }
            continue;
        }
        const stateId = r.state_id ?? r.state;
        let stateName = '';
        if (typeof stateId === 'string' && stateLookups) {
            stateName = resolveStateName(stateId, stateLookups);
        } else if (typeof r.state === 'string' && !stateId) {
            stateName = r.state;
        }

        // 获取优先级：从查找表中解析名称，或从对象中获取 name 属性
        let priority: string | undefined;
        let priorityId: string | undefined;
        const rawPriorityId = r.priority_id ?? r.priority;
        
        // PingCode 优先级 ID 到名称的映射（当 API 不返回 priorities 查找表时使用）
        // 根据实际数据修正：
        const PRIORITY_ID_MAP: Record<string, string> = {
            '5cb9466afda1ce4ca0090005': '最高',    // P0 - 紧急
            '5cb9466afda1ce4ca0090004': '较高',    // P1
            '5cb9466afda1ce4ca0090003': '普通',    // P2 - 最多
            '5cb9466afda1ce4ca0090002': '较低',    // P3 - 较少
            '5cb9466afda1ce4ca0090001': '最低',    // P4 - 最低
        };
        
        if (typeof rawPriorityId === 'string') {
            priorityId = rawPriorityId;
            if (priorityLookups?.length) {
                // 从查找表中获取优先级名称
                const found = priorityLookups.find(p => p._id === rawPriorityId);
                priority = found?.name;
            } else {
                // 使用硬编码映射
                priority = PRIORITY_ID_MAP[rawPriorityId] || rawPriorityId;
            }
        } else if (r.priority != null) {
            // 兼容旧逻辑：priority 可能是对象或字符串
            priority = typeof r.priority === 'object' && r.priority !== null && 'name' in r.priority
                ? String((r.priority as { name?: string }).name)
                : String(r.priority);
            priorityId = typeof r.priority === 'object' && r.priority !== null && '_id' in r.priority
                ? String((r.priority as { _id?: string })._id)
                : undefined;
        }
        
        

        const url = `${baseUrl}/pjm/items/${_id}`;
        const identifier = String(r.whole_identifier ?? r.identifier ?? _id);
        const excluded = /拒绝|不解决|已取消/i.test(stateName);
        const issueTypeName = getIssueTypeName(r);
        const resolvedRe = resolvedStatePattern();
        const isResolved = Boolean(stateName && resolvedRe.test(stateName));
        
        // 提取 properties 用于后续判断（支持对象和数组两种格式）
        const props = r.properties as Record<string, any> | undefined;
        const propsArray = Array.isArray(r.properties) ? r.properties : 
                          (props ? Object.entries(props).map(([key, value]) => ({ field_name: key, name: key, value })) : undefined);
        
        // 调试：打印新引入问题的 properties
        if (props?.wentilaiyuan) {
            const sourceId = typeof props.wentilaiyuan === 'string' ? props.wentilaiyuan : 
                             (props.wentilaiyuan?._id ?? props.wentilaiyuan?.id ?? String(props.wentilaiyuan));
            if (/6436c1be2ca5bce20743db1a/i.test(sourceId)) {
                console.log('[pingcode] 发现新引入问题:', _id, 'wentilaiyuan:', sourceId);
            }
        }
        
        const isNewIntro = inferNewIntro(r, title, props, propsArray);
        const isCodeDefectOnline = inferCodeDefectOnline(issueTypeName, r, title);
        const platform = inferPlatform(r, title, propsArray);
        
        // 提取问题分类（wentifenlei）和缺陷类别（bug_type）
        let problemCategory: string | undefined;
        let defectType: string | undefined;
        
        if (Array.isArray(propsArray)) {
            for (const p of propsArray) {
                if (!p || typeof p !== 'object') continue;
                const fieldName = String(p.field_name ?? '');
                const value = p.value;
                let optionId: string | undefined;
                
                if (Array.isArray(value) && value.length > 0) {
                    optionId = String(value[0]);
                } else if (typeof value === 'string') {
                    optionId = value;
                }
                
                if (fieldName === 'wentifenlei') {
                    console.log('[debug] wentifenlei value:', value, 'optionId:', optionId, 'mapped:', optionId && PROBLEM_CATEGORY_MAP[optionId]);
                    if (optionId && PROBLEM_CATEGORY_MAP[optionId]) {
                        problemCategory = PROBLEM_CATEGORY_MAP[optionId];
                    }
                }
                if (fieldName === 'bug_type') {
                    console.log('[debug] bug_type value:', value, 'optionId:', optionId, 'mapped:', optionId && DEFECT_TYPE_MAP[optionId]);
                    if (optionId && DEFECT_TYPE_MAP[optionId]) {
                        defectType = DEFECT_TYPE_MAP[optionId];
                    }
                }
            }
        }
        
        // 调试：打印欢乐逛平台字段
        if (props?.huanleguangpingtai) {
            console.log('[platform-debug] Item', _id, 'huanleguangpingtai:', props.huanleguangpingtai);
        }
        if (!platform && props && Array.isArray(props)) {
            const platformProps = props.filter((p: any) => {
                const fn = String(p.field_name ?? p.name ?? '');
                return /平台 | 产品 | 业务/i.test(fn);
            });
            if (platformProps.length > 0) {
                console.log('[platform-debug] Item', _id, 'found platform props:', JSON.stringify(platformProps.map((p: any) => ({
                    field_name: p.field_name,
                    name: p.name,
                    value: p.value
                }))));
            }
        }
        
        // 提取问题分类（从 properties 对象的 wentifenlei 字段）
        let category: string | undefined;
        if (props?.wentifenlei) {
            // wentifenlei 可能是 ID 或对象
            category = typeof props.wentifenlei === 'string' ? props.wentifenlei : 
                       (props.wentifenlei?.name ?? String(props.wentifenlei));
        }
        
        
        
        // 提取标签（从 tags 字段）
        let tags: string[] | undefined;
        if (Array.isArray(r.tags)) {
            tags = r.tags.map((t: any) => {
                if (typeof t === 'string') return t;
                if (t && typeof t === 'object' && 'name' in t) return String(t.name);
                return String(t);
            }).filter(Boolean);
        }
        
        // 从标题中检测资损/回滚标签（当 tags 字段为空时的兼容处理）
        if (!tags?.length) {
            const titleTags: string[] = [];
            if (/资损/i.test(title)) titleTags.push('资损');
            if (/回滚/i.test(title)) titleTags.push('回滚');
            if (titleTags.length) {
                tags = titleTags;
            }
        }
        
        

        // 提取反馈来源（fankuilaiyuan）
        const feedbackSource = props?.fankuilaiyuan;
        
        out.push({
            id: identifier,
            title,
            createdAt: createdIso,
            stateName: stateName || undefined,
            priority,
            priorityId,
            platform,
            url,
            issueTypeName,
            isResolved,
            isNewIntro,
            isCodeDefectOnline,
            excluded,
            category,
            tags,
            feedbackSource,
            problemCategory,
            defectType,
        });
    }
    return out;
}
