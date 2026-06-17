import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

function optionalString(input: unknown): string | null {
    if (input === undefined || input === null) return null;
    const value = String(input).trim();
    return value ? value : null;
}

function normalizeStatus(input: unknown): string {
    const status = optionalString(input) || 'active';
    return ['active', 'done', 'archived'].includes(status) ? status : 'active';
}

async function nextRequirementKey(): Promise<string> {
    const list = await prisma.requirement.findMany({
        select: { key: true },
        orderBy: { key: 'desc' },
        take: 200,
    });
    const max = list.reduce((acc, item) => {
        const match = item.key.match(/(\d+)$/);
        if (!match) return acc;
        return Math.max(acc, Number.parseInt(match[1], 10) || 0);
    }, 0);
    return `REQ-${String(max + 1).padStart(3, '0')}`;
}

function summarizeRequirement(input: {
    title?: unknown;
    source?: unknown;
    content?: unknown;
}): string {
    const title = optionalString(input.title);
    if (title) return title;
    const source = optionalString(input.source);
    if (source) return source;
    const content = optionalString(input.content);
    if (!content) return '未命名需求';
    return content.split(/\r?\n/).find((line) => line.trim())?.trim().slice(0, 80) || '未命名需求';
}

export async function GET(request: NextRequest) {
    try {
        const { searchParams } = new URL(request.url);
        const status = optionalString(searchParams.get('status'));
        const q = optionalString(searchParams.get('q'));
        const where = {
            ...(status ? { status } : {}),
            ...(q
                ? {
                      OR: [
                          { key: { contains: q } },
                          { title: { contains: q } },
                          { source: { contains: q } },
                          { content: { contains: q } },
                      ],
                  }
                : {}),
        };

        const list = await prisma.requirement.findMany({
            where,
            orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
            take: 200,
            include: {
                qualityContracts: {
                    orderBy: [{ level: 'asc' }, { updatedAt: 'desc' }],
                    select: {
                        id: true,
                        code: true,
                        title: true,
                        level: true,
                        status: true,
                        isActive: true,
                        _count: {
                            select: {
                                testCases: true,
                                executions: true,
                            },
                        },
                    },
                },
                testRuns: {
                    orderBy: { startTime: 'desc' },
                    take: 5,
                    select: {
                        id: true,
                        runId: true,
                        taskName: true,
                        environment: true,
                        testType: true,
                        status: true,
                        passRate: true,
                        startTime: true,
                        _count: {
                            select: {
                                results: true,
                                contractExecutions: true,
                            },
                        },
                    },
                },
                _count: {
                    select: {
                        qualityContracts: true,
                        testRuns: true,
                    },
                },
            },
        });

        return NextResponse.json({ requirements: list });
    } catch (e) {
        console.error('requirements GET error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const key = optionalString(body.key) || await nextRequirementKey();
        const title = summarizeRequirement(body);

        const existing = await prisma.requirement.findUnique({
            where: { key },
        });
        if (existing) {
            const updated = await prisma.requirement.update({
                where: { key },
                data: {
                    title,
                    source: optionalString(body.source),
                    content: optionalString(body.content),
                    platform: optionalString(body.platform),
                    status: normalizeStatus(body.status),
                },
            });
            return NextResponse.json({ requirement: updated });
        }

        const created = await prisma.requirement.create({
            data: {
                key,
                title,
                source: optionalString(body.source),
                content: optionalString(body.content),
                platform: optionalString(body.platform),
                status: normalizeStatus(body.status),
            },
        });

        return NextResponse.json({ requirement: created }, { status: 201 });
    } catch (e) {
        console.error('requirements POST error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
