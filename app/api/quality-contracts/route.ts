/**
 * 质量契约 API：列表、创建
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { resolveQualityContractAutomationConfig } from '@/lib/quality-contract-test-cases';

function normalizeMethods(input: unknown): string[] {
    if (!Array.isArray(input)) return [];
    return input
        .map((item) => String(item).trim())
        .filter(Boolean)
        .filter((value, index, arr) => arr.indexOf(value) === index);
}

function optionalString(input: unknown): string | null {
    if (input === undefined || input === null) return null;
    const value = String(input).trim();
    return value ? value : null;
}

async function nextContractCode(): Promise<string> {
    const list = await prisma.qualityContract.findMany({
        select: { code: true },
        orderBy: { code: 'desc' },
        take: 200,
    });
    const max = list.reduce((acc, item) => {
        const match = item.code.match(/(\d+)$/);
        if (!match) return acc;
        return Math.max(acc, Number.parseInt(match[1], 10) || 0);
    }, 0);
    return `QC-${String(max + 1).padStart(3, '0')}`;
}

async function resolveRequirementId(input: {
    requirementId?: unknown;
    requirementKey?: unknown;
}): Promise<string | null> {
    const id = optionalString(input.requirementId);
    if (id) {
        const item = await prisma.requirement.findFirst({
            where: {
                OR: [
                    { id },
                    { key: id },
                ],
            },
            select: { id: true },
        });
        return item?.id ?? null;
    }
    const key = optionalString(input.requirementKey);
    if (!key) return null;
    const item = await prisma.requirement.findUnique({
        where: { key },
        select: { id: true },
    });
    return item?.id ?? null;
}

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        const status = searchParams.get('status');
        const where = status ? { status } : {};

        const list = await prisma.qualityContract.findMany({
            where,
            orderBy: [{ isActive: 'desc' }, { updatedAt: 'desc' }],
            take: 500,
            include: {
                testCases: {
                    orderBy: [{ priority: 'asc' }, { updatedAt: 'desc' }],
                    take: 100,
                    select: {
                        id: true,
                        caseId: true,
                        title: true,
                        priority: true,
                    },
                },
                _count: {
                    select: { testCases: true, executions: true },
                },
                executions: {
                    orderBy: { createdAt: 'desc' },
                    take: 1,
                    select: {
                        conclusion: true,
                        verificationMethod: true,
                        confidence: true,
                        createdAt: true,
                        runId: true,
                    },
                },
                requirement: {
                    select: {
                        id: true,
                        key: true,
                        title: true,
                        source: true,
                    },
                },
            },
        });

        return NextResponse.json(
            list.map((item) => ({
                ...item,
                verificationMethods: JSON.parse(item.verificationMethods || '[]') as string[],
                automationConfig: resolveQualityContractAutomationConfig(item),
            }))
        );
    } catch (e) {
        console.error('quality-contracts GET error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const code =
            body.code && String(body.code).trim() ? String(body.code).trim() : await nextContractCode();
        const title = String(body.title || '').trim();
        const moduleVal = String(body.module || '').trim();
        const rule = String(body.rule || '').trim();
        const methods = normalizeMethods(body.verificationMethods);
        const requirementId = await resolveRequirementId({
            requirementId: body.requirementId,
            requirementKey: body.requirementKey,
        });

        if (!title || !moduleVal || !rule) {
            return NextResponse.json(
                { error: '缺少必填字段：title, module, rule' },
                { status: 400 }
            );
        }

        const created = await prisma.qualityContract.create({
            data: {
                code,
                requirementId,
                title,
                module: moduleVal,
                level: String(body.level || 'P1'),
                rule,
                verificationMethods: JSON.stringify(methods),
                verificationReason: body.verificationReason ? String(body.verificationReason) : null,
                boundaryHints: body.boundaryHints ? String(body.boundaryHints) : null,
                source: body.source ? String(body.source) : null,
                relatedDefects: body.relatedDefects ? String(body.relatedDefects) : null,
                automationUiPath: optionalString(body.automationUiPath),
                automationApiPath: optionalString(body.automationApiPath),
                automationApiMethod: optionalString(body.automationApiMethod),
                automationUiTextIncludes: optionalString(body.automationUiTextIncludes),
                automationUiTextExcludes: optionalString(body.automationUiTextExcludes),
                automationApiExpectStatus: optionalString(body.automationApiExpectStatus),
                automationApiResponseIncludes: optionalString(body.automationApiResponseIncludes),
                automationCodeRoots: optionalString(body.automationCodeRoots),
                status: String(body.status || 'draft'),
                isActive: body.isActive ?? true,
            },
        });

        return NextResponse.json({
            ...created,
            verificationMethods: JSON.parse(created.verificationMethods || '[]') as string[],
        });
    } catch (e) {
        console.error('quality-contracts POST error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
