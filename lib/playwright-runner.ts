/**
 * Playwright 自动化执行：内置用例 + 库内用例（steps / 模块路径推断）
 * 浏览器需显式配置代理（见 getPlaywrightProxyFromEnv），否则在 Clash fake-ip 环境下会直连失败
 */
import { chromium, Browser, Page, BrowserContext } from 'playwright';
import type { BrowserContextOptions } from 'playwright';
import { PrismaClient } from '@/generated/prisma';
import { sanitizeRunIdForFilePath } from '@/lib/test-run-id';
import { parseCaseSourceFromSummary } from '@/lib/test-run-classify';
import { taskDescriptionForInference } from '@/lib/task-description';
import {
  discoverFeatureRoute,
  resolveFeatureRoute,
} from '@/lib/feature-route-resolver';
import * as path from 'path';
import * as fs from 'fs';

const prisma = new PrismaClient();

const GOTO_TIMEOUT_MS = Number(process.env.PLAYWRIGHT_GOTO_TIMEOUT_MS) || 60000;

/** SPA 站点 networkidle 易挂起；默认 load，可通过 PLAYWRIGHT_GOTO_WAIT_UNTIL 覆盖 */
function getGotoOptions(): { waitUntil: 'load' | 'domcontentloaded' | 'networkidle' | 'commit'; timeout: number } {
  const w = process.env.PLAYWRIGHT_GOTO_WAIT_UNTIL?.trim();
  const allowed = new Set(['load', 'domcontentloaded', 'networkidle', 'commit']);
  const waitUntil = (w && allowed.has(w) ? w : 'load') as 'load' | 'domcontentloaded' | 'networkidle' | 'commit';
  return { waitUntil, timeout: GOTO_TIMEOUT_MS };
}

/**
 * Chromium 不继承 Node 的 HTTPS_PROXY；解析后传给 chromium.launch({ proxy })（HTTPS 走 CONNECT 时比仅写在 newContext 更稳）
 * 优先级：PLAYWRIGHT_PROXY > PLAYWRIGHT_SOCKS_PROXY > HTTPS_PROXY > HTTP_PROXY
 * PLAYWRIGHT_SOCKS_PROXY 示例：socks5://127.0.0.1:7890（FlClash 混合口常对 SOCKS 更友好）
 */
/**
 * 无代理账号密码时，用 Chromium 原生 --proxy-server（部分环境比仅依赖 launch.proxy 更稳）
 * 需强制走 Playwright API 时设 PLAYWRIGHT_PROXY_USE_PLAYWRIGHT_API=1
 */
function buildChromiumLaunchOptions(proxy: BrowserContextOptions['proxy'] | undefined): Parameters<
  typeof chromium.launch
>[0] {
  const baseArgs = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-accelerated-2d-canvas',
    '--disable-gpu',
    '--disable-quic',
  ];
  const extra =
    process.env.PLAYWRIGHT_CHROME_EXTRA_ARGS?.split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean) ?? [];
  const useSystemChrome =
    process.env.PLAYWRIGHT_USE_SYSTEM_CHROME === '1' ||
    process.env.PLAYWRIGHT_USE_SYSTEM_CHROME === 'true';
  const forcePlaywrightProxy =
    process.env.PLAYWRIGHT_PROXY_USE_PLAYWRIGHT_API === '1' ||
    process.env.PLAYWRIGHT_PROXY_USE_PLAYWRIGHT_API === 'true';
  const useChromeProxyFlag =
    proxy &&
    !forcePlaywrightProxy &&
    !proxy.username &&
    !proxy.password;

  const args = [...baseArgs, ...extra];
  if (proxy && useChromeProxyFlag) {
    args.push(`--proxy-server=${proxy.server}`);
  }

  const opts: Parameters<typeof chromium.launch>[0] = {
    headless: process.env.PLAYWRIGHT_HEADED === '1' || process.env.PLAYWRIGHT_HEADED === 'true' ? false : true,
    args,
    ...(useSystemChrome ? { channel: 'chrome' as const } : {}),
    ...(proxy && !useChromeProxyFlag ? { proxy } : {}),
  };
  return opts;
}

/** 将网络类错误附上可操作的排查说明（写入 DB，详情页可见） */
function augmentNetworkErrorMessage(raw: string): string {
  if (!raw) {
    return raw;
  }
  const isNet =
    raw.includes('ERR_CONNECTION_CLOSED') ||
    raw.includes('ERR_CONNECTION_RESET') ||
    raw.includes('ERR_SSL') ||
    raw.includes('ERR_TUNNEL') ||
    raw.includes('net::ERR');
  if (!isNet) {
    return raw;
  }
  return `${raw}\n\n【排查】多为本机出网/代理未生效。请确认：1）FlClash 已开启且端口与 .env.local 中 PLAYWRIGHT_PROXY 一致；2）可尝试 http://127.0.0.1:端口 替代 socks5；3）设 PLAYWRIGHT_USE_SYSTEM_CHROME=1 使用本机 Chrome；4）重启 yarn dev 使环境变量生效。`;
}

function getPlaywrightProxyFromEnv(): BrowserContextOptions['proxy'] | undefined {
  const disable = process.env.PLAYWRIGHT_DISABLE_PROXY === '1' || process.env.PLAYWRIGHT_DISABLE_PROXY === 'true';
  if (disable) {
    return undefined;
  }
  const raw = (
    process.env.PLAYWRIGHT_PROXY ||
    process.env.PLAYWRIGHT_SOCKS_PROXY ||
    process.env.HTTPS_PROXY ||
    process.env.HTTP_PROXY ||
    ''
  ).trim();
  if (!raw) {
    return undefined;
  }
  try {
    const normalized = raw.includes('://') ? raw : `http://${raw}`;
    const u = new URL(normalized);
    const port = u.port || (u.protocol === 'https:' ? '443' : u.protocol === 'socks5:' ? '1080' : '80');
    const server = `${u.protocol}//${u.hostname}:${port}`;
    const proxy: NonNullable<BrowserContextOptions['proxy']> = { server };
    if (u.username) {
      proxy.username = decodeURIComponent(u.username);
    }
    if (u.password) {
      proxy.password = decodeURIComponent(u.password);
    }
    return proxy;
  } catch {
    console.warn('[playwright] 无法解析代理地址，已忽略:', raw);
    return undefined;
  }
}

export interface TestExecutionConfig {
  runId: string;
  platform: string | null;
  taskName: string | null;
  /** 与 taskName 拼接后用于内置用例关键词筛选（未勾选库内用例时） */
  taskDescription?: string | null;
  environment: string;
  testType: string;
  /**
   * 从 /api/test-cases 勾选的 caseId 列表；不传或空数组则沿用内置 TEST_CASES（按 testType 筛选）
   */
  selectedCaseIds?: string[];
  /**
   * 任务来源：勾选执行 → library；默认内置套件 → builtin（写入 summary，供趋势按「库内任务」聚合）
   */
  caseSource?: 'library' | 'builtin';
  /**
   * 本地开发时由前端从 localStorage 随请求传入的 JWT（可带或不带 Bearer），优先于环境变量与内置兜底
   */
  authTokenOverride?: string | null;
  /** multi_role_test 时可选，写入临时需求文件供 openclaw orchestrate 使用 */
  multiRoleTargetUrl?: string | null;
}

export interface TestResult {
  caseId: string;
  caseName: string;
  module: string;
  status: 'passed' | 'failed' | 'skipped';
  durationMs: number;
  errorMessage?: string;
  screenshotPath?: string;
}

// 平台配置映射（jd / jd-micro 由 resolvePlatformConfig 解析，见 PLAYWRIGHT_JD_BASE_URL）
const PLATFORM_CONFIGS: Record<string, { baseUrl: string; loginUrl: string }> = {
  douyin: {
    baseUrl: 'https://fx.huanleguang.com',
    loginUrl: 'https://fx.huanleguang.com/account/login',
  },
  jd: {
    baseUrl: 'https://jingdong-dev.huanleguang.com',
    loginUrl: 'https://jingdong-dev.huanleguang.com/account/login',
  },
  'jd-micro': {
    baseUrl: 'https://jingdong-dev.huanleguang.com',
    loginUrl: 'https://jingdong-dev.huanleguang.com/account/login',
  },
  wechat: {
    baseUrl: 'https://xg.huanleguang.com',
    loginUrl: 'https://xg.huanleguang.com/account/login',
  },
  kuaishou: {
    baseUrl: 'https://ks.huanleguang.com',
    loginUrl: 'https://ks.huanleguang.com/account/login',
  },
  pinduoduo: {
    baseUrl: 'https://pdd.huanleguang.com',
    loginUrl: 'https://pdd.huanleguang.com/account/login',
  },
  /** 小红书：默认与 gdsp dev SPA 同源；线上可设 PLAYWRIGHT_XHS_BASE_URL */
  xhs: {
    baseUrl: 'https://gdsp-dev.huanleguang.com',
    loginUrl: 'https://gdsp-dev.huanleguang.com/account/login',
  },
};

/**
 * 京东/京东微应用：默认 jingdong-dev；线上 gsp 可设 PLAYWRIGHT_JD_BASE_URL=https://gsp.huanleguang.com
 */
function resolvePlatformConfig(platform: string): { baseUrl: string; loginUrl: string } {
  const p = platform || 'douyin';
  if (p === 'xhs') {
    const base = (
      process.env.PLAYWRIGHT_XHS_BASE_URL?.trim() ||
      PLATFORM_CONFIGS.xhs?.baseUrl ||
      'https://gdsp-dev.huanleguang.com'
    ).replace(/\/$/, '');
    const login =
      process.env.PLAYWRIGHT_XHS_LOGIN_URL?.trim() || `${base}/account/login`;
    return { baseUrl: base, loginUrl: login };
  }
  if (p === 'jd' || p === 'jd-micro') {
    const base = (
      process.env.PLAYWRIGHT_JD_BASE_URL?.trim() ||
      PLATFORM_CONFIGS[p]?.baseUrl ||
      'https://jingdong-dev.huanleguang.com'
    ).replace(/\/$/, '');
    const login =
      process.env.PLAYWRIGHT_JD_LOGIN_URL?.trim() || `${base}/account/login`;
    return { baseUrl: base, loginUrl: login };
  }
  return PLATFORM_CONFIGS[p] || PLATFORM_CONFIGS.douyin;
}

/** 京东 dev 批量改标题等页面路径（与 gsp 的 /product/batch-edit 不同） */
const JD_MODULE_PATH_OVERRIDES: Record<string, string> = {
  '商品管理:批量修改': '/items/update-preview',
  '商品管理:批量改标题': '/items/update-preview',
  '商品管理:批量改价': '/items/update-preview',
  '商品管理:批量改库存': '/items/update-preview',
  '批量操作:批量修改': '/items/update-preview',
};

const JD_MICRO_BULKMOD_BASE_URL =
  process.env.PLAYWRIGHT_JD_MICRO_BULKMOD_BASE_URL?.trim().replace(/\/$/, '') ||
  'https://micro-bulkmod-jingdong-dev.huanleguang.com';

/** 京东批量修改微应用独立域名页面，不能使用 jingdong-dev 主站 base 拼接。 */
const JD_MICRO_MODULE_PATH_OVERRIDES: Record<string, string> = {
  '商品管理:规格图': `${JD_MICRO_BULKMOD_BASE_URL}/batch-update-spec-img`,
};

function effectivePlatformForPathInference(platform?: string | null): string | null {
  if (platform === 'jd' || platform === 'jd-micro') {
    return platform;
  }
  if (process.env.PLAYWRIGHT_JD_PATHS_DEFAULT === '1') {
    return 'jd';
  }
  const base = process.env.PLAYWRIGHT_JD_BASE_URL?.trim() || '';
  if (base.includes('jingdong-dev')) {
    return 'jd';
  }
  return null;
}

/** 内置 BATCH-001：京东 dev 域名走 /items/update-preview */
function batchEditPathForBaseUrl(baseUrl: string): string {
  const override = process.env.PLAYWRIGHT_JD_BATCH_PATH?.trim();
  if (override) {
    return override.startsWith('/') ? override : `/${override}`;
  }
  try {
    const h = new URL(baseUrl).hostname;
    if (h.includes('jingdong-dev')) {
      return '/items/update-preview';
    }
  } catch {
    /* ignore */
  }
  return '/product/batch-edit';
}

/** 内置兜底 JWT（aud=doudian）；未配置环境变量时使用。京东任务请配置 PLAYWRIGHT_AUTH_TOKEN_JD */
const HARDCODED_FALLBACK_DOUYIN_JWT =
  'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJhaSI6IjEiLCJhdWQiOiJkb3VkaWFuIiwiaXNzIjoiZG91ZGlhbiIsImlpIjoiMSIsInN1YiI6InVuaW9uIiwiaWF0IjoxNzcyNDQ1Mzk5LCJuYmYiOjE3NzI0NDUzOTksImV4dHJhIjp7ImxvZ2luX2Zyb20iOiJhZG1pbiIsIm9yZ19pZCI6IiIsIm9yZ19jb2RlIjoiIiwibWFpbl91c2VyX2lkIjoiIiwiYWRtaW4iOiJcdTZjOTBcdTZjNTAifSwiZXhwIjoxNzc2ODIyNzMwLCJqdGkiOiI2OWE1NWVkNzBjYzgxIn0.xgjUiktpjYJayIOPCr8ClcgN0lYtm3pTVzzQXctP6E8';

/**
 * 按测试任务平台选择 authorization Bearer（纯 token，不含 Bearer 前缀）
 * 京东/稿定商品 gsp：优先 PLAYWRIGHT_AUTH_TOKEN_JD 或 PLAYWRIGHT_GSP_AUTH_TOKEN
 */
function normalizeBearerValue(raw: string): string {
  const t = raw.trim();
  if (t.toLowerCase().startsWith('bearer ')) {
    return t.slice(7).trim();
  }
  return t;
}

function getBearerTokenForPlatform(platform: string): string {
  const jdLike = platform === 'jd' || platform === 'jd-micro';
  if (jdLike) {
    const jd =
      process.env.PLAYWRIGHT_AUTH_TOKEN_JD?.trim() ||
      process.env.PLAYWRIGHT_GSP_AUTH_TOKEN?.trim();
    if (jd) {
      return normalizeBearerValue(jd);
    }
    const generic = process.env.PLAYWRIGHT_AUTH_TOKEN?.trim();
    if (generic) {
      return normalizeBearerValue(generic);
    }
    return normalizeBearerValue(HARDCODED_FALLBACK_DOUYIN_JWT);
  }
  const generic = process.env.PLAYWRIGHT_AUTH_TOKEN?.trim();
  if (generic) {
    return normalizeBearerValue(generic);
  }
  return normalizeBearerValue(HARDCODED_FALLBACK_DOUYIN_JWT);
}

/**
 * 模块与功能到页面路径的映射表
 * 当用例既非内置脚本、steps 也无 automation JSON 时，根据 module + caseId 中的功能名自动推断目标页面
 * key 格式：精确匹配用 "模块:功能"，默认回退用 "模块"
 */
const MODULE_PATH_MAP: Record<string, string> = {
  '商品管理:批量修改': '/product/batch-edit',
  '商品管理:商品列表': '/product/list',
  '商品管理:商品裂变': '/product/clone',
  '商品管理:商品克隆': '/product/clone',
  '商品管理:一键上货': '/product/upload',
  '商品管理:商品查询': '/product/list',
  '商品管理:批量改标题': '/product/batch-edit',
  '商品管理:批量改价': '/product/batch-edit',
  '商品管理:批量改库存': '/product/batch-edit',
  '素材管理:主图打标': '/material/watermark',
  '素材管理:批量换图': '/material/batch-replace',
  '素材管理:批量换主图': '/material/batch-replace',
  '订单管理:订单列表': '/order/list',
  '批量操作:批量修改': '/product/batch-edit',
  '多店铺:商品同步': '/shop/sync',

  '商品管理': '/product/list',
  '素材管理': '/material/list',
  '订单管理': '/order/list',
  '批量操作': '/product/batch-edit',
  '多店铺': '/shop/list',
  '权益': '/account/rights',
  '首页': '/',
};

/**
 * 根据模块名和 caseId 推断自动化测试目标页面路径
 * caseId 约定格式 "[模块]-[功能]-[序号]"，如 "商品管理-批量修改-001"
 * 优先匹配 "模块:功能" 精确键，回退到模块默认路径
 * platform 为 jd 时批量类走 /items/update-preview（京东 dev）；未传时若配置了 PLAYWRIGHT_JD_BASE_URL=jingdong-dev 则同 jd
 */
export function inferPathFromModuleAndCaseId(
  module: string,
  caseId: string,
  platform?: string | null,
): string | null {
  const plat = effectivePlatformForPathInference(platform);
  const pick = (key: string): string | undefined => {
    if (plat === 'jd-micro') {
      const microPath = JD_MICRO_MODULE_PATH_OVERRIDES[key];
      if (microPath) {
        return microPath;
      }
    }
    if (plat === 'jd' || plat === 'jd-micro') {
      const jdPath = JD_MODULE_PATH_OVERRIDES[key];
      if (jdPath) {
        return jdPath;
      }
    }
    return MODULE_PATH_MAP[key];
  };
  const parts = caseId.split('-');
  if (parts.length >= 3) {
    const funcName = parts.slice(1, -1).join('-');
    const exactKey = `${module}:${funcName}`;
    const hit = pick(exactKey);
    if (hit) {
      return hit;
    }
  }
  return pick(module) || null;
}

// 测试用例定义
const TEST_CASES = {
  // 首页相关
  'HOME-001': {
    caseId: 'HOME-001',
    caseName: '首页加载测试',
    module: '首页',
    test: async (page: Page, baseUrl: string) => {
      await page.goto(baseUrl, getGotoOptions());
      await page.waitForSelector('body', { timeout: 5000 });
    },
  },
  // 商品相关
  'PRODUCT-001': {
    caseId: 'PRODUCT-001',
    caseName: '商品列表页加载',
    module: '商品管理',
    test: async (page: Page, baseUrl: string) => {
      await page.goto(`${baseUrl}/product/list`, getGotoOptions());
      await page.waitForTimeout(2000);
    },
  },
  // 批量操作相关
  'BATCH-001': {
    caseId: 'BATCH-001',
    caseName: '批量修改页面访问',
    module: '批量操作',
    test: async (page: Page, baseUrl: string) => {
      const path = batchEditPathForBaseUrl(baseUrl);
      await page.goto(`${baseUrl.replace(/\/$/, '')}${path}`, getGotoOptions());
      await page.waitForTimeout(2000);
    },
  },
  // 订单相关
  'ORDER-001': {
    caseId: 'ORDER-001',
    caseName: '订单列表页加载',
    module: '订单管理',
    test: async (page: Page, baseUrl: string) => {
      await page.goto(`${baseUrl}/order/list`, getGotoOptions());
      await page.waitForTimeout(2000);
    },
  },
  // 素材相关
  'MATERIAL-001': {
    caseId: 'MATERIAL-001',
    caseName: '素材管理页加载',
    module: '素材管理',
    test: async (page: Page, baseUrl: string) => {
      await page.goto(`${baseUrl}/material/list`, getGotoOptions());
      await page.waitForTimeout(2000);
    },
  },
};

/** 可执行的 UI 步骤（内置或 steps JSON 解析） */
type RunnableCase = {
  caseId: string;
  caseName: string;
  module: string;
  run: (page: Page, baseUrl: string) => Promise<void>;
};

type AutomationSpec = {
  type: 'ui' | 'api';
  path: string;
  method: string;
  actions?: AutomationAction[];
  jsonAssertions?: JsonAssertion[];
  expectStatus?: number[];
  expectStatusBelow?: number;
  headers?: Record<string, string>;
  body?: unknown;
  responseIncludes?: string[];
  textIncludes?: string[];
  textExcludes?: string[];
};

type AutomationLevel = 'auto' | 'semi' | 'manual';

type AutomationAction = {
  type: string;
  target?: string;
  value?: string;
};

type JsonAssertion = {
  path: string;
  exists?: boolean;
  equals?: unknown;
  includes?: string;
};

function resolveAutomationTarget(baseUrl: string, pathOrUrl: string): string {
  const base = baseUrl.replace(/\/$/, '');
  return pathOrUrl.startsWith('http://') || pathOrUrl.startsWith('https://')
    ? pathOrUrl
    : `${base}${pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`}`;
}

function resolveAutomationFilePath(value: string): string {
  if (path.isAbsolute(value)) {
    return value;
  }
  return path.join(process.cwd(), value);
}

/**
 * 从 TestCase.steps 解析自动化路径（JSON）
 * 约定：
 * UI:  {"automation":{"path":"/product/list","textIncludes":["保存成功"]}} 或 {"path":"/product/list"}
 * API: {"automation":{"type":"api","method":"GET","path":"/api/xxx","expectStatusBelow":500,"responseIncludes":["success"]}}
 * path 可为相对路径（拼到 baseUrl）或完整 http(s) URL。
 */
export function parseAutomationSpecFromSteps(steps: string | null): AutomationSpec | null {
  if (!steps || !steps.trim()) {
    return null;
  }
  try {
    const o = JSON.parse(steps) as Record<string, unknown>;
    if (!o || typeof o !== 'object' || Array.isArray(o)) {
      return null;
    }
    const raw =
      o.automation && typeof o.automation === 'object' && !Array.isArray(o.automation)
        ? (o.automation as Record<string, unknown>)
        : o;
    const automationLevel =
      typeof o.automationLevel === 'string' ? o.automationLevel.trim().toLowerCase() : '';
    if (automationLevel === 'semi' || automationLevel === 'manual') {
      return null;
    }
    const pathValue =
      typeof raw.path === 'string' && raw.path.trim()
        ? raw.path.trim()
        : typeof raw.url === 'string' && raw.url.trim()
          ? raw.url.trim()
          : '';
    if (!pathValue) {
      return null;
    }
    const method = typeof raw.method === 'string' && raw.method.trim()
      ? raw.method.trim().toUpperCase()
      : 'GET';
    const rawType = typeof raw.type === 'string' ? raw.type.trim().toLowerCase() : '';
    const expectedRaw =
      Array.isArray(raw.expectStatus)
        ? raw.expectStatus
        : Array.isArray(raw.expectedStatus)
          ? raw.expectedStatus
          : Array.isArray(raw.expectedStatuses)
            ? raw.expectedStatuses
            : undefined;
    const singleStatus =
      typeof raw.expectStatus === 'number'
        ? raw.expectStatus
        : typeof raw.expectedStatus === 'number'
          ? raw.expectedStatus
          : undefined;
    const expectStatus = expectedRaw
      ? expectedRaw.map((item) => Number(item)).filter((item) => Number.isFinite(item))
      : singleStatus !== undefined && Number.isFinite(singleStatus)
        ? [singleStatus]
        : undefined;
    const headers =
      raw.headers && typeof raw.headers === 'object' && !Array.isArray(raw.headers)
        ? Object.fromEntries(
            Object.entries(raw.headers as Record<string, unknown>).map(([key, value]) => [
              key,
              String(value),
            ]),
          )
        : undefined;
    const responseIncludes = parseStringList(raw.responseIncludes);
    const assertionText = parseAssertionText(raw.assertions);
    const jsonAssertions = [
      ...parseJsonAssertions(raw.jsonAssertions ?? raw.expectJson ?? raw.jsonIncludes),
      ...parseJsonAssertions(raw.assertions),
    ];
    const textIncludes = [
      ...parseStringList(raw.textIncludes ?? raw.expectText ?? raw.textContains),
      ...assertionText.includes,
    ];
    const textExcludes = [
      ...parseStringList(raw.textExcludes ?? raw.rejectText ?? raw.textNotIncludes),
      ...assertionText.excludes,
    ];
    const expectStatusBelowRaw = raw.expectStatusBelow ?? raw.expectedStatusBelow;
    const expectStatusBelow =
      typeof expectStatusBelowRaw === 'number' && Number.isFinite(expectStatusBelowRaw)
        ? expectStatusBelowRaw
        : undefined;

    return {
      type: rawType === 'api' ? 'api' : 'ui',
      path: pathValue,
      method,
      actions: parseAutomationActions(raw.actions),
      jsonAssertions: jsonAssertions.length > 0 ? jsonAssertions : undefined,
      expectStatus,
      expectStatusBelow,
      headers,
      body: raw.body ?? raw.data,
      responseIncludes: responseIncludes.length > 0 ? responseIncludes : undefined,
      textIncludes: textIncludes.length > 0 ? Array.from(new Set(textIncludes)) : undefined,
      textExcludes: textExcludes.length > 0 ? Array.from(new Set(textExcludes)) : undefined,
    };
  } catch {
    return null;
  }
}

function parseAutomationLevelFromSteps(steps: string | null): AutomationLevel | null {
  if (!steps || !steps.trim()) {
    return null;
  }
  try {
    const parsed = JSON.parse(steps) as Record<string, unknown>;
    const level = typeof parsed.automationLevel === 'string'
      ? parsed.automationLevel.trim().toLowerCase()
      : '';
    if (level === 'auto' || level === 'semi' || level === 'manual') {
      return level;
    }
    return null;
  } catch {
    return null;
  }
}

function parseStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return Array.from(new Set(value.map((item) => String(item).trim()).filter(Boolean)));
  }
  if (typeof value !== 'string') {
    return [];
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return [];
  }
  return Array.from(
    new Set(
      trimmed
        .split(/[\n;,|]/)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  );
}

function parseAutomationActions(value: unknown): AutomationAction[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const actions = value
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item))
    .map((item) => ({
      type: String(item.type ?? item.action ?? '').trim().toLowerCase(),
      target: typeof item.target === 'string'
        ? item.target.trim()
        : typeof item.selector === 'string'
          ? item.selector.trim()
          : undefined,
      value: item.value == null ? undefined : String(item.value),
    }))
    .filter((item) => item.type);
  return actions.length > 0 ? actions : undefined;
}

function parseAssertionText(value: unknown): { includes: string[]; excludes: string[] } {
  if (!Array.isArray(value)) {
    return { includes: [], excludes: [] };
  }
  const includes: string[] = [];
  const excludes: string[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const assertion = item as Record<string, unknown>;
    const type = String(assertion.type ?? assertion.assertion ?? '').trim().toLowerCase();
    const text = String(assertion.value ?? assertion.text ?? '').trim();
    if (!text) continue;
    if (type === 'textexcludes' || type === 'nottext' || type === 'textnotincludes') {
      excludes.push(text);
    } else if (type === 'textincludes' || type === 'text' || type === 'expecttext' || type === 'visible') {
      includes.push(text);
    }
  }
  return {
    includes: Array.from(new Set(includes)),
    excludes: Array.from(new Set(excludes)),
  };
}

function parseJsonAssertions(value: unknown): JsonAssertion[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item))
    .map((item) => {
      const pathValue = item.path ?? item.jsonPath ?? item.target;
      const pathText = typeof pathValue === 'string' ? pathValue.trim() : '';
      if (!pathText) return null;
      return {
        path: pathText,
        ...(typeof item.exists === 'boolean' ? { exists: item.exists } : {}),
        ...('equals' in item ? { equals: item.equals } : {}),
        ...(item.includes != null ? { includes: String(item.includes) } : {}),
      };
    })
    .filter((item): item is JsonAssertion => !!item);
}

function readJsonPath(input: unknown, pathText: string): unknown {
  const segments = pathText
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .map((item) => item.trim())
    .filter(Boolean);
  let current = input;
  for (const segment of segments) {
    if (current === null || current === undefined) {
      return undefined;
    }
    if (Array.isArray(current)) {
      current = current[Number(segment)];
    } else if (typeof current === 'object') {
      current = (current as Record<string, unknown>)[segment];
    } else {
      return undefined;
    }
  }
  return current;
}

export function parseAutomationPathFromSteps(steps: string | null): string | null {
  const spec = parseAutomationSpecFromSteps(steps);
  return spec?.type === 'api' ? null : spec?.path ?? null;
}

async function runApiAutomation(page: Page, baseUrl: string, spec: AutomationSpec) {
  const target = resolveAutomationTarget(baseUrl, spec.path);
  const method = spec.method || 'GET';
  if (method === 'DELETE' || /(\/delete|\/publish|\/pay|\/payment|\/auth)/i.test(target)) {
    throw new Error(`已阻断高风险 API 自动化请求：${method} ${target}`);
  }
  const response = await page.request.fetch(target, {
    method,
    headers: spec.headers,
    data: spec.body === undefined ? undefined : spec.body,
    timeout: GOTO_TIMEOUT_MS,
  });
  const status = response.status();
  const explicitStatusOk = spec.expectStatus?.length
    ? spec.expectStatus.includes(status)
    : true;
  const statusBelowOk =
    spec.expectStatusBelow === undefined ? status < 500 : status < spec.expectStatusBelow;
  const statusOk = explicitStatusOk && statusBelowOk;

  let text = '';
  if (!statusOk || spec.responseIncludes?.length || spec.jsonAssertions?.length) {
    text = await response.text().catch(() => '');
  }

  if (!statusOk) {
    throw new Error(
      `API ${method} ${target} 返回 ${status}，不满足期望状态。${text ? `\n响应片段：${text.slice(0, 500)}` : ''}`,
    );
  }

  if (spec.responseIncludes?.length) {
    const missing = spec.responseIncludes.filter((item) => !text.includes(item));
    if (missing.length > 0) {
      throw new Error(
        `API ${method} ${target} 响应缺少期望内容：${missing.join('、')}`,
      );
    }
  }

  if (spec.jsonAssertions?.length) {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`API ${method} ${target} 响应不是有效 JSON，无法执行 JSON 字段断言。响应片段：${text.slice(0, 500)}`);
    }
    const failures: string[] = [];
    for (const assertion of spec.jsonAssertions) {
      const actual = readJsonPath(json, assertion.path);
      if (assertion.exists === true && actual === undefined) {
        failures.push(`${assertion.path} 不存在`);
      }
      if ('equals' in assertion && JSON.stringify(actual) !== JSON.stringify(assertion.equals)) {
        failures.push(`${assertion.path} 期望 ${JSON.stringify(assertion.equals)}，实际 ${JSON.stringify(actual)}`);
      }
      if (assertion.includes !== undefined && !String(actual ?? '').includes(assertion.includes)) {
        failures.push(`${assertion.path} 不包含 ${assertion.includes}`);
      }
    }
    if (failures.length > 0) {
      throw new Error(`API ${method} ${target} JSON 断言失败：${failures.join('；')}`);
    }
  }
}

async function runUiAssertions(page: Page, target: string, spec: AutomationSpec) {
  const includes = spec.textIncludes || [];
  const excludes = spec.textExcludes || [];
  if (includes.length === 0 && excludes.length === 0) {
    return;
  }

  const bodyText = await page
    .locator('body')
    .innerText({ timeout: 5000 })
    .catch(async () => page.content());

  const missing = includes.filter((item) => !bodyText.includes(item));
  if (missing.length > 0) {
    throw new Error(`UI ${target} 页面缺少期望文案：${missing.join('、')}`);
  }

  const present = excludes.filter((item) => bodyText.includes(item));
  if (present.length > 0) {
    throw new Error(`UI ${target} 页面出现了不应出现的文案：${present.join('、')}`);
  }
}

async function runUiAutomation(page: Page, target: string, spec: AutomationSpec) {
  await page.goto(target, getGotoOptions());
  await page.waitForTimeout(1500);

  for (const action of spec.actions || []) {
    const type = action.type.toLowerCase();
    if (type === 'wait' || type === 'waitfortimeout') {
      const ms = Number(action.value || 500);
      await page.waitForTimeout(Number.isFinite(ms) ? Math.min(Math.max(ms, 0), 5000) : 500);
      continue;
    }
    if (type === 'waitfortext') {
      const text = action.value || action.target;
      if (!text) throw new Error('UI 自动化步骤 waitForText 缺少 value/target');
      await page.getByText(text, { exact: false }).first().waitFor({ timeout: 5000 });
      continue;
    }
    if (!action.target) {
      throw new Error(`UI 自动化步骤 ${type} 缺少 target`);
    }

    const locator = page.locator(action.target).first();
    if (type === 'click') {
      if (/(支付|授权|发布|删除|确认提交|最终提交)/.test(action.target)) {
        throw new Error(`已阻断高风险点击动作：${action.target}`);
      }
      await locator.click({ timeout: 5000 });
    } else if (type === 'fill' || type === 'input') {
      await locator.fill(action.value ?? '', { timeout: 5000 });
    } else if (type === 'upload' || type === 'setinputfiles') {
      if (!action.value) {
        throw new Error('UI 自动化步骤 upload 缺少 value 文件路径');
      }
      const filePath = resolveAutomationFilePath(action.value);
      if (!fs.existsSync(filePath)) {
        throw new Error(`上传文件不存在：${filePath}。请使用真实测试文件路径，或将该用例标记为 semi/manual。`);
      }
      await locator.setInputFiles(filePath, { timeout: 5000 });
    } else if (type === 'select' || type === 'selectoption') {
      await locator.selectOption(action.value ?? '', { timeout: 5000 });
    } else if (type === 'check') {
      await locator.check({ timeout: 5000 });
    } else if (type === 'uncheck') {
      await locator.uncheck({ timeout: 5000 });
    } else if (type === 'press') {
      await locator.press(action.value ?? 'Enter', { timeout: 5000 });
    } else {
      throw new Error(`暂不支持的 UI 自动化步骤：${type}`);
    }
  }

  await runUiAssertions(page, target, spec);
}

function builtinToRunnable(key: keyof typeof TEST_CASES): RunnableCase {
  const c = TEST_CASES[key];
  return {
    caseId: c.caseId,
    caseName: c.caseName,
    module: c.module,
    run: (page, baseUrl) => c.test(page, baseUrl),
  };
}

async function buildRunnableCases(
  config: TestExecutionConfig,
): Promise<{ runnables: RunnableCase[]; skippedResults: TestResult[] }> {
  const ids = config.selectedCaseIds;
  if (!ids?.length) {
    const keys = selectBuiltinKeysForTaskContext(
      config.testType,
      config.taskName,
      config.taskDescription,
    );
    return {
      runnables: keys.map((k) => builtinToRunnable(k)),
      skippedResults: [],
    };
  }

  const rows = await prisma.testCase.findMany({
    where: { caseId: { in: ids } },
  });
  const order = new Map(ids.map((id, i) => [id, i]));
  rows.sort((a, b) => (order.get(a.caseId) ?? 0) - (order.get(b.caseId) ?? 0));

  const out: RunnableCase[] = [];
  const skippedResults: TestResult[] = [];

  for (const caseId of ids) {
    const row = rows.find((r) => r.caseId === caseId);
    if (!row) {
      skippedResults.push({
        caseId,
        caseName: `未找到：${caseId}`,
        module: '—',
        status: 'skipped',
        durationMs: 0,
        errorMessage: '库中不存在该 caseId，请先在 /test-cases 导入',
      });
      continue;
    }
    if (caseId in TEST_CASES) {
      out.push(builtinToRunnable(caseId as keyof typeof TEST_CASES));
      continue;
    }
    if (row.caseId.toUpperCase().includes('-CODE-') || row.caseType.includes('代码')) {
      skippedResults.push({
        caseId: row.caseId,
        caseName: row.title,
        module: row.module,
        status: 'skipped',
        durationMs: 0,
        errorMessage:
          '代码走查用例不进入 Playwright 页面/API 执行，已交由质量契约 code_review 执行器聚合代码证据。',
      });
      continue;
    }
    const automationLevel = parseAutomationLevelFromSteps(row.steps ?? null);
    if (automationLevel === 'semi' || automationLevel === 'manual') {
      skippedResults.push({
        caseId: row.caseId,
        caseName: row.title,
        module: row.module,
        status: 'skipped',
        durationMs: 0,
        errorMessage:
          automationLevel === 'semi'
            ? '该用例标记为半自动，需要人工确认或交由探索式 Agent 执行，已跳过 Playwright 自动执行。'
            : '该用例标记为人工执行或包含高风险动作，已跳过 Playwright 自动执行。',
      });
      continue;
    }
    const automationSpec = parseAutomationSpecFromSteps(row.steps ?? null);
    const featureRoute = await resolveFeatureRoute({
      platform: config.platform ?? null,
      module: row.module,
      caseId: row.caseId,
      title: row.title,
      taskName: config.taskName,
    });
    const fallbackApiSpec =
      !automationSpec &&
      (row.module.toLowerCase() === 'api' ||
        row.caseId.toUpperCase().includes('-API-') ||
        row.caseType.includes('接口'))
        ? ({
            type: 'api',
            path: '/',
            method: 'GET',
            expectStatusBelow: 500,
          } satisfies AutomationSpec)
        : null;
    const effectiveSpec = automationSpec || fallbackApiSpec;
    if (effectiveSpec?.type === 'api') {
      out.push({
        caseId: row.caseId,
        caseName: row.title,
        module: row.module,
        run: async (page, baseUrl) => {
          await runApiAutomation(page, baseUrl, effectiveSpec);
        },
      });
      continue;
    }
    const automationPath = effectiveSpec?.path ?? null;
    const resolvedPath =
      featureRoute?.url ||
      automationPath ||
      inferPathFromModuleAndCaseId(row.module, row.caseId, config.platform ?? null);
    if (resolvedPath) {
      out.push({
        caseId: row.caseId,
        caseName: row.title,
        module: row.module,
        run: async (page, baseUrl) => {
          const target = resolveAutomationTarget(baseUrl, resolvedPath);
          if (effectiveSpec) {
            await runUiAutomation(page, target, { ...effectiveSpec, path: resolvedPath });
          } else {
            await page.goto(target, getGotoOptions());
            await page.waitForTimeout(1500);
          }
        },
      });
      continue;
    }
    out.push({
      caseId: row.caseId,
      caseName: row.title,
      module: row.module,
      run: async (page, baseUrl) => {
        const discovered = await discoverFeatureRoute(page, baseUrl, {
          platform: config.platform ?? null,
          module: row.module,
          caseId: row.caseId,
          title: row.title,
          taskName: config.taskName,
        });
        if (!discovered) {
          throw new Error(
            `未能自动发现模块「${row.module}」用例「${row.caseId}」对应页面，请补充功能路由知识库或在 steps.automation.path 中指定地址。`,
          );
        }
        await page.goto(discovered.url, getGotoOptions());
        await page.waitForTimeout(1500);
      },
    });
  }
  return { runnables: out, skippedResults };
}

export async function persistTestRunResult(runId: string, result: TestResult) {
  let dbTestCase = await prisma.testCase.findUnique({
    where: { caseId: result.caseId },
  });

  if (!dbTestCase) {
    dbTestCase = await prisma.testCase.create({
      data: {
        caseId: result.caseId,
        title: result.caseName,
        module: result.module,
        priority: 'P1',
        caseType: '功能',
        source: 'AI-test auto-generated',
      },
    });
  }

  await prisma.testResult.create({
    data: {
      runId,
      caseId: result.caseId,
      caseName: result.caseName,
      module: result.module,
      status: result.status,
      durationMs: result.durationMs,
      errorMessage: result.errorMessage || null,
      screenshotPath: result.screenshotPath || null,
    },
  });
}

export async function executePlaywrightTests(config: TestExecutionConfig): Promise<TestResult[]> {
  if (config.testType === 'multi_role_test') {
    const { executeMultiRoleOrchestrator } = await import('@/lib/multi-role-orchestrator');
    return executeMultiRoleOrchestrator(config);
  }

  const results: TestResult[] = [];
  const platform = config.platform || 'douyin';
  const platformConfig = resolvePlatformConfig(platform);
  
  console.log(`🎭 Starting Playwright tests for ${platform} (${config.environment})`);
  console.log(`   Base URL: ${platformConfig.baseUrl}`);
  console.log(`   Run ID: ${config.runId}`);

  const proxy = getPlaywrightProxyFromEnv();
  if (proxy) {
    const viaFlag = !proxy.username && !proxy.password &&
      (process.env.PLAYWRIGHT_PROXY_USE_PLAYWRIGHT_API !== '1' &&
        process.env.PLAYWRIGHT_PROXY_USE_PLAYWRIGHT_API !== 'true');
    console.log(
      `   Proxy: ${proxy.server} (${viaFlag ? 'Chromium --proxy-server' : 'Playwright launch.proxy'})`,
    );
  } else {
    console.warn(
      '   [playwright] 未配置 PLAYWRIGHT_PROXY，访问 gsp 等域名可能因 fake-ip 直连失败',
    );
  }

  const usingAuthOverride = !!(config.authTokenOverride && config.authTokenOverride.trim());
  const bearerToken = usingAuthOverride
    ? normalizeBearerValue(config.authTokenOverride!)
    : getBearerTokenForPlatform(platform);
  const jdConfigured =
    !!(process.env.PLAYWRIGHT_AUTH_TOKEN_JD?.trim() || process.env.PLAYWRIGHT_GSP_AUTH_TOKEN?.trim());
  const authGenericConfigured = !!process.env.PLAYWRIGHT_AUTH_TOKEN?.trim();
  if (
    (platform === 'jd' || platform === 'jd-micro') &&
    !jdConfigured &&
    !authGenericConfigured &&
    !usingAuthOverride
  ) {
    console.warn(
      '   [playwright] 京东 gsp 未配置 PLAYWRIGHT_AUTH_TOKEN_JD / PLAYWRIGHT_AUTH_TOKEN，正使用内置抖音 JWT，可能无法通过登录',
    );
  }
  if (usingAuthOverride) {
    console.log('   Auth: 使用请求传入的本地 token 覆盖（未写入日志内容）');
  }

  const ignoreHTTPSErrors =
    process.env.PLAYWRIGHT_IGNORE_HTTPS_ERRORS === '1' ||
    process.env.PLAYWRIGHT_IGNORE_HTTPS_ERRORS === 'true';

  let browser: Browser | null = null;
  let context: BrowserContext | null = null;
  let page: Page | null = null;
  
  try {
    browser = await chromium.launch(buildChromiumLaunchOptions(proxy));

    const contextOptions: BrowserContextOptions = {
      viewport: { width: 1920, height: 1080 },
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      ignoreHTTPSErrors,
      storageState: {
        cookies: [{
          name: 'authorization',
          value: `Bearer ${bearerToken}`,
          domain: new URL(platformConfig.baseUrl).hostname,
          path: '/',
          expires: Math.floor(Date.now() / 1000) + 86400 * 365,
          httpOnly: true,
          secure: platformConfig.baseUrl.startsWith('https'),
          sameSite: 'Lax' as const,
        }],
        origins: [],
      },
    };
    context = await browser.newContext(contextOptions);
    
    page = await context.newPage();

    const { runnables, skippedResults } = await buildRunnableCases(config);
    if (!config.selectedCaseIds?.length && runnables.length) {
      if (config.testType === 'all') {
        console.log(
          `   内置全量（Playwright）：${runnables.map((r) => r.caseId).join(' → ')}（all 类型不按任务关键词裁剪）`,
        );
      } else {
        console.log(
          `   Builtin caseIds: ${runnables.map((r) => r.caseId).join(', ')}（任务名称+任务描述关键词匹配，未命中则按测试类型全量）`,
        );
      }
    }

    for (const result of skippedResults) {
      results.push(result);
      await persistTestRunResult(config.runId, result);
      console.log(`   ⏭️ ${result.caseName} (skipped)`);
    }

    for (const runnable of runnables) {
      const result = await runSingleRunnable(
        page,
        runnable,
        platformConfig.baseUrl,
        config.runId,
      );
      results.push(result);
      await persistTestRunResult(config.runId, result);
      const mark =
        result.status === 'passed' ? '✅' : result.status === 'skipped' ? '⏭️' : '❌';
      console.log(`   ${mark} ${result.caseName} (${result.durationMs}ms)`);
    }
    
  } catch (error: any) {
    console.error('❌ Playwright execution failed:', error.message);
    
    // 记录全局错误
    results.push({
      caseId: 'SYSTEM-ERROR',
      caseName: '系统错误',
      module: '系统',
      status: 'failed',
      durationMs: 0,
      errorMessage: error.message,
    });
  } finally {
    // 关闭浏览器
    if (page) await page.close().catch(() => {});
    if (context) await context.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
  }
  
  return results;
}

function selectTestCases(testType: string): Array<keyof typeof TEST_CASES> {
  const allCases = Object.keys(TEST_CASES) as Array<keyof typeof TEST_CASES>;
  
  switch (testType) {
    case 'api':
      // API 类型只执行库内可执行接口用例；没有选中/规划到用例时不再混跑 UI 冒烟。
      return [];
    case 'all':
      return allCases;
    case 'ui':
    default:
      return allCases;
  }
}

const BUILTIN_ORDER: Array<keyof typeof TEST_CASES> = [
  'HOME-001',
  'PRODUCT-001',
  'BATCH-001',
  'ORDER-001',
  'MATERIAL-001',
];

/**
 * 未勾选库内用例时：根据任务名称 + 任务描述关键词筛选内置用例；无匹配则退回 testType 全量策略
 * testType === 'all'：始终跑满内置 Playwright 冒烟套件，不按任务关键词裁剪
 */
function selectBuiltinKeysForTaskContext(
  testType: string,
  taskName: string | null | undefined,
  taskDescription: string | null | undefined,
): Array<keyof typeof TEST_CASES> {
  if (testType === 'api') {
    return selectTestCases(testType);
  }
  if (testType === 'all') {
    return selectTestCases('all');
  }
  const combined = `${taskName || ''} ${taskDescriptionForInference(taskDescription)}`.trim();
  if (!combined) {
    return selectTestCases(testType);
  }
  const text = combined.toLowerCase();
  const hits = new Set<keyof typeof TEST_CASES>();

  const rules: Array<{ keys: Array<keyof typeof TEST_CASES>; test: (s: string) => boolean }> = [
    {
      keys: ['HOME-001'],
      test: (s) =>
        /home-001\b/i.test(s) ||
        /首页/.test(s) ||
        /\bhome\b/.test(s),
    },
    {
      keys: ['PRODUCT-001'],
      test: (s) =>
        /product-001\b/i.test(s) ||
        /商品(列表|管理)?/.test(s) ||
        /列表页/.test(s) ||
        /\b(sku|product)\b/i.test(s),
    },
    {
      keys: ['BATCH-001'],
      test: (s) =>
        /batch-001\b/i.test(s) ||
        /批量/.test(s) ||
        /\bbatch\b/i.test(s) ||
        /改(标题|价|库存)/.test(s),
    },
    {
      keys: ['ORDER-001'],
      test: (s) =>
        /order-001\b/i.test(s) ||
        /订单/.test(s) ||
        /\border\b/i.test(s),
    },
    {
      keys: ['MATERIAL-001'],
      test: (s) =>
        /material-001\b/i.test(s) ||
        /素材/.test(s) ||
        /(主图|水印|换图|换主图)/.test(s) ||
        /\bmaterial\b/i.test(s),
    },
  ];

  for (const { keys, test } of rules) {
    if (test(text)) {
      keys.forEach((k) => hits.add(k));
    }
  }

  if (hits.size === 0) {
    return selectTestCases(testType);
  }

  const ordered = BUILTIN_ORDER.filter((k) => hits.has(k));
  return ordered.length ? ordered : selectTestCases(testType);
}

async function runSingleRunnable(
  page: Page,
  runnable: RunnableCase,
  baseUrl: string,
  runId: string,
): Promise<TestResult> {
  const startTime = Date.now();

  try {
    await runnable.run(page, baseUrl);
    const durationMs = Date.now() - startTime;

    return {
      caseId: runnable.caseId,
      caseName: runnable.caseName,
      module: runnable.module,
      status: 'passed',
      durationMs,
    };
  } catch (error: any) {
    const durationMs = Date.now() - startTime;
    const screenshotPath = await captureScreenshot(page, runId, runnable.caseId);

    return {
      caseId: runnable.caseId,
      caseName: runnable.caseName,
      module: runnable.module,
      status: 'failed',
      durationMs,
      errorMessage: augmentNetworkErrorMessage(String(error.message || '')),
      screenshotPath,
    };
  }
}

async function captureScreenshot(page: Page, runId: string, caseId: string): Promise<string | undefined> {
  try {
    const dirSafe = sanitizeRunIdForFilePath(runId);
    const screenshotDir = path.join(process.cwd(), 'screenshots', dirSafe);
    if (!fs.existsSync(screenshotDir)) {
      fs.mkdirSync(screenshotDir, { recursive: true });
    }
    
    const screenshotPath = path.join(screenshotDir, `${caseId}-error.png`);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    
    return `/screenshots/${dirSafe}/${caseId}-error.png`;
  } catch (error) {
    console.error('Failed to capture screenshot:', error);
    return undefined;
  }
}

export async function updateTestRunSummary(
  runId: string,
  results: TestResult[],
  options?: { caseSource?: 'library' | 'builtin' },
) {
  const existing = await prisma.testRun.findUnique({
    where: { runId },
    select: { summary: true },
  });
  let summaryPrev: Record<string, unknown> = {};
  try {
    if (existing?.summary) {
      summaryPrev = JSON.parse(existing.summary) as Record<string, unknown>;
    }
  } catch {
    summaryPrev = {};
  }
  const preservedCaseSource =
    options?.caseSource ?? parseCaseSourceFromSummary(existing?.summary ?? null);

  const totalCases = results.length;
  const passedCases = results.filter((r) => r.status === 'passed').length;
  const failedCases = results.filter((r) => r.status === 'failed').length;
  const skippedCases = results.filter((r) => r.status === 'skipped').length;
  const counted = totalCases - skippedCases;
  const passRate =
    counted > 0 ? (passedCases / counted) * 100 : 0;
  const durationMs = results.reduce((sum, r) => sum + r.durationMs, 0);
  const status =
    totalCases === 0 || failedCases > 0 || passedCases === 0
      ? 'failure'
      : 'success';

  await prisma.testRun.update({
    where: { runId },
    data: {
      status,
      endTime: new Date(),
      durationMs,
      totalCases,
      passedCases,
      failedCases,
      passRate,
      summary: JSON.stringify({
        ...summaryPrev,
        total: totalCases,
        passed: passedCases,
        failed: failedCases,
        skipped: skippedCases,
        ...(preservedCaseSource ? { caseSource: preservedCaseSource } : {}),
      }),
    },
  });

  console.log(`📊 Test run ${runId} completed: ${passedCases}/${totalCases} passed (${passRate.toFixed(1)}%)`);
}
