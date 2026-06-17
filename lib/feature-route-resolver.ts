/**
 * 功能路由解析器
 * 根据平台、模块、功能名与用例标题自动匹配页面地址，并在探索发现新入口后写回知识库。
 * 主要用于测试用例生成与 Playwright 执行前的自动寻址。
 */
import type { Page } from 'playwright';
import { prisma } from '@/lib/db';

export type FeatureRouteInput = {
    platform?: string | null;
    module: string;
    caseId?: string | null;
    title?: string | null;
    taskName?: string | null;
};

export type ResolvedFeatureRoute = {
    url: string;
    source: string;
    confidence: number;
    featureName: string;
    keywords: string[];
};

type SeedRoute = {
    platform: string;
    appName?: string;
    module: string;
    featureName: string;
    keywords: string[];
    url: string;
    confidence: number;
};

const JD_MICRO_BULKMOD_BASE_URL =
    process.env.PLAYWRIGHT_JD_MICRO_BULKMOD_BASE_URL?.trim().replace(/\/$/, '') ||
    'https://micro-bulkmod-jingdong-dev.huanleguang.com';

const SEED_ROUTES: SeedRoute[] = [
    {
        platform: 'jd-micro',
        appName: '京东批量修改微应用',
        module: '商品管理',
        featureName: '规格图',
        keywords: ['规格图', 'spec-img', 'spec image', 'sku图', 'sku 图'],
        url: `${JD_MICRO_BULKMOD_BASE_URL}/batch-update-spec-img`,
        confidence: 100,
    },
    {
        platform: 'jd-micro',
        appName: '京东批量修改微应用',
        module: '商品管理',
        featureName: '修改类目',
        keywords: ['修改类目', '改类目', '类目', 'category'],
        url: `${JD_MICRO_BULKMOD_BASE_URL}/batch-update-category`,
        confidence: 95,
    },
];

function normalize(input: string | null | undefined): string {
    return (input || '').trim().toLowerCase();
}

function tokenize(input: string): string[] {
    return input
        .toLowerCase()
        .split(/[\s,.;:|/\\()[\]{}<>@#$%^&*+='"?!~`\n\r\t-]+/)
        .map((item) => item.trim())
        .filter((item) => item.length >= 2);
}

function featureNameFromCaseId(caseId: string | null | undefined): string | null {
    if (!caseId) return null;
    const parts = caseId.split('-').map((item) => item.trim()).filter(Boolean);
    if (parts.length < 3) return null;
    return parts.slice(1, -1).join('-') || null;
}

function contextFor(input: FeatureRouteInput): string {
    return [
        input.platform,
        input.module,
        featureNameFromCaseId(input.caseId),
        input.title,
        input.taskName,
        input.caseId,
    ].filter(Boolean).join('\n').toLowerCase();
}

function parseKeywords(input: string | null | undefined): string[] {
    if (!input) return [];
    try {
        const parsed = JSON.parse(input) as unknown;
        return Array.isArray(parsed)
            ? parsed.map((item) => String(item).trim()).filter(Boolean)
            : [];
    } catch {
        return [];
    }
}

function scoreRoute(input: FeatureRouteInput, route: {
    platform: string;
    module: string;
    featureName: string;
    keywords: string | string[];
    confidence: number;
}): number {
    const context = contextFor(input);
    let score = route.confidence || 0;
    if (normalize(input.platform) && normalize(input.platform) === normalize(route.platform)) {
        score += 50;
    } else if (input.platform) {
        score -= 100;
    }
    if (normalize(input.module) === normalize(route.module)) {
        score += 20;
    }
    if (context.includes(normalize(route.featureName))) {
        score += 40;
    }
    const keywords = Array.isArray(route.keywords) ? route.keywords : parseKeywords(route.keywords);
    for (const keyword of keywords) {
        if (keyword && context.includes(keyword.toLowerCase())) {
            score += 12;
        }
    }
    return score;
}

function seedRouteFor(input: FeatureRouteInput): ResolvedFeatureRoute | null {
    const ranked = SEED_ROUTES
        .map((route) => ({ route, score: scoreRoute(input, route) }))
        .filter((item) => item.score >= 90)
        .sort((a, b) => b.score - a.score);
    const hit = ranked[0]?.route;
    return hit
        ? {
              url: hit.url,
              source: 'seed',
              confidence: hit.confidence,
              featureName: hit.featureName,
              keywords: hit.keywords,
          }
        : null;
}

export async function resolveFeatureRoute(input: FeatureRouteInput): Promise<ResolvedFeatureRoute | null> {
    const platform = input.platform?.trim();
    if (platform) {
        const dbRoutes = await prisma.featureRoute.findMany({
            where: { platform },
            take: 200,
            orderBy: [{ confidence: 'desc' }, { updatedAt: 'desc' }],
        });
        const ranked = dbRoutes
            .map((route) => ({ route, score: scoreRoute(input, route) }))
            .filter((item) => item.score >= 90)
            .sort((a, b) => b.score - a.score);
        const hit = ranked[0]?.route;
        if (hit) {
            await prisma.featureRoute.update({
                where: { id: hit.id },
                data: {
                    usageCount: { increment: 1 },
                    lastUsedAt: new Date(),
                },
            });
            return {
                url: hit.url,
                source: hit.source,
                confidence: hit.confidence,
                featureName: hit.featureName,
                keywords: parseKeywords(hit.keywords),
            };
        }
    }
    return seedRouteFor(input);
}

export async function learnFeatureRoute(input: FeatureRouteInput & {
    url: string;
    source?: string;
    confidence?: number;
}) {
    const platform = input.platform?.trim();
    if (!platform || !input.url.trim()) return;
    const featureName = featureNameFromCaseId(input.caseId) || input.taskName || input.title || input.module;
    const keywords = Array.from(new Set([
        ...tokenize(featureName),
        ...tokenize(input.title || ''),
        ...tokenize(input.taskName || ''),
    ])).slice(0, 20);

    await prisma.featureRoute.upsert({
        where: {
            platform_module_featureName: {
                platform,
                module: input.module,
                featureName,
            },
        },
        create: {
            platform,
            module: input.module,
            featureName,
            keywords: JSON.stringify(keywords),
            url: input.url,
            source: input.source || 'discovered',
            confidence: input.confidence ?? 70,
            usageCount: 1,
            lastUsedAt: new Date(),
        },
        update: {
            keywords: JSON.stringify(keywords),
            url: input.url,
            source: input.source || 'discovered',
            confidence: input.confidence ?? 70,
            usageCount: { increment: 1 },
            lastUsedAt: new Date(),
        },
    });
}

function candidateBases(baseUrl: string, platform: string | null | undefined): string[] {
    const bases = [baseUrl.replace(/\/$/, '')];
    if (platform === 'jd-micro') {
        bases.push(JD_MICRO_BULKMOD_BASE_URL);
    }
    return Array.from(new Set(bases));
}

export async function discoverFeatureRoute(page: Page, baseUrl: string, input: FeatureRouteInput): Promise<ResolvedFeatureRoute | null> {
    const tokens = Array.from(new Set(tokenize(contextFor(input)).filter((item) => item.length >= 2)));
    for (const base of candidateBases(baseUrl, input.platform)) {
        await page.goto(base, { waitUntil: 'load', timeout: 60000 }).catch(() => undefined);
        await page.waitForTimeout(1000);
        const candidates = await page.locator('a[href]').evaluateAll((nodes) =>
            nodes.map((node) => ({
                text: (node.textContent || '').trim(),
                href: (node as HTMLAnchorElement).href,
            }))
        ).catch(() => []);
        const ranked = candidates
            .map((candidate) => ({
                ...candidate,
                score: tokens.reduce((sum, token) => {
                    const haystack = `${candidate.text}\n${candidate.href}`.toLowerCase();
                    return haystack.includes(token) ? sum + 1 : sum;
                }, 0),
            }))
            .filter((candidate) => candidate.href && candidate.score > 0)
            .sort((a, b) => b.score - a.score);
        const hit = ranked[0];
        if (hit) {
            await learnFeatureRoute({
                ...input,
                url: hit.href,
                source: 'discovered',
                confidence: 70 + Math.min(hit.score * 5, 20),
            });
            return {
                url: hit.href,
                source: 'discovered',
                confidence: 70,
                featureName: featureNameFromCaseId(input.caseId) || input.module,
                keywords: tokens,
            };
        }
    }
    return null;
}
