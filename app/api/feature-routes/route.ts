/**
 * 功能路由知识库 API
 * 用于查看和维护「平台 + 模块 + 功能 -> 页面地址」映射，供测试用例生成和自动执行寻址使用。
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

function optionalString(input: unknown): string | null {
    if (input === undefined || input === null) return null;
    const value = String(input).trim();
    return value ? value : null;
}

function parseKeywords(input: unknown): string {
    if (Array.isArray(input)) {
        return JSON.stringify(input.map((item) => String(item).trim()).filter(Boolean));
    }
    const value = optionalString(input);
    if (!value) return '[]';
    try {
        const parsed = JSON.parse(value) as unknown;
        return Array.isArray(parsed) ? JSON.stringify(parsed) : JSON.stringify([value]);
    } catch {
        return JSON.stringify(value.split(/[,，\n]/).map((item) => item.trim()).filter(Boolean));
    }
}

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        const platform = optionalString(searchParams.get('platform'));
        const moduleName = optionalString(searchParams.get('module'));
        const q = optionalString(searchParams.get('q'));
        const list = await prisma.featureRoute.findMany({
            where: {
                ...(platform ? { platform } : {}),
                ...(moduleName ? { module: moduleName } : {}),
                ...(q
                    ? {
                          OR: [
                              { featureName: { contains: q } },
                              { keywords: { contains: q } },
                              { url: { contains: q } },
                          ],
                      }
                    : {}),
            },
            orderBy: [{ platform: 'asc' }, { module: 'asc' }, { updatedAt: 'desc' }],
            take: 300,
        });
        return NextResponse.json({ routes: list });
    } catch (error) {
        console.error('feature-routes GET error', error);
        return NextResponse.json({ error: String(error) }, { status: 500 });
    }
}

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const platform = optionalString(body.platform);
        const moduleName = optionalString(body.module);
        const featureName = optionalString(body.featureName);
        const url = optionalString(body.url);
        if (!platform || !moduleName || !featureName || !url) {
            return NextResponse.json(
                { error: '缺少必填字段：platform, module, featureName, url' },
                { status: 400 },
            );
        }
        const route = await prisma.featureRoute.upsert({
            where: {
                platform_module_featureName: {
                    platform,
                    module: moduleName,
                    featureName,
                },
            },
            create: {
                platform,
                appName: optionalString(body.appName),
                module: moduleName,
                featureName,
                keywords: parseKeywords(body.keywords),
                url,
                source: optionalString(body.source) || 'manual',
                confidence: Number(body.confidence) || 90,
            },
            update: {
                appName: optionalString(body.appName),
                keywords: parseKeywords(body.keywords),
                url,
                source: optionalString(body.source) || 'manual',
                confidence: Number(body.confidence) || 90,
            },
        });
        return NextResponse.json({ route });
    } catch (error) {
        console.error('feature-routes POST error', error);
        return NextResponse.json({ error: String(error) }, { status: 500 });
    }
}
