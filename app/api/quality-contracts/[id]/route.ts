/**
 * 质量契约 API：单条更新、删除
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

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

async function resolveRequirementId(input: unknown): Promise<string | null> {
    const value = optionalString(input);
    if (!value) return null;
    const item = await prisma.requirement.findFirst({
        where: {
            OR: [
                { id: value },
                { key: value },
            ],
        },
        select: { id: true },
    });
    return item?.id ?? null;
}

export async function PUT(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const body = await request.json();

        const data: Record<string, unknown> = {};
        if (body.code !== undefined) data.code = String(body.code).trim();
        if (body.title !== undefined) data.title = String(body.title).trim();
        if (body.module !== undefined) data.module = String(body.module).trim();
        if (body.level !== undefined) data.level = String(body.level);
        if (body.rule !== undefined) data.rule = String(body.rule).trim();
        if (body.verificationMethods !== undefined) {
            data.verificationMethods = JSON.stringify(normalizeMethods(body.verificationMethods));
        }
        if (body.verificationReason !== undefined) {
            data.verificationReason = body.verificationReason ? String(body.verificationReason) : null;
        }
        if (body.boundaryHints !== undefined) {
            data.boundaryHints = body.boundaryHints ? String(body.boundaryHints) : null;
        }
        if (body.source !== undefined) {
            data.source = body.source ? String(body.source) : null;
        }
        if (body.requirementId !== undefined) {
            data.requirementId = await resolveRequirementId(body.requirementId);
        }
        if (body.requirementKey !== undefined) {
            data.requirementId = await resolveRequirementId(body.requirementKey);
        }
        if (body.relatedDefects !== undefined) {
            data.relatedDefects = body.relatedDefects ? String(body.relatedDefects) : null;
        }
        if (body.automationUiPath !== undefined) {
            data.automationUiPath = optionalString(body.automationUiPath);
        }
        if (body.automationApiPath !== undefined) {
            data.automationApiPath = optionalString(body.automationApiPath);
        }
        if (body.automationApiMethod !== undefined) {
            data.automationApiMethod = optionalString(body.automationApiMethod);
        }
        if (body.automationUiTextIncludes !== undefined) {
            data.automationUiTextIncludes = optionalString(body.automationUiTextIncludes);
        }
        if (body.automationUiTextExcludes !== undefined) {
            data.automationUiTextExcludes = optionalString(body.automationUiTextExcludes);
        }
        if (body.automationApiExpectStatus !== undefined) {
            data.automationApiExpectStatus = optionalString(body.automationApiExpectStatus);
        }
        if (body.automationApiResponseIncludes !== undefined) {
            data.automationApiResponseIncludes = optionalString(body.automationApiResponseIncludes);
        }
        if (body.automationCodeRoots !== undefined) {
            data.automationCodeRoots = optionalString(body.automationCodeRoots);
        }
        if (body.status !== undefined) data.status = String(body.status);
        if (body.isActive !== undefined) data.isActive = Boolean(body.isActive);

        const updated = await prisma.qualityContract.update({
            where: { id },
            data,
        });

        return NextResponse.json({
            ...updated,
            verificationMethods: JSON.parse(updated.verificationMethods || '[]') as string[],
        });
    } catch (e) {
        console.error('quality-contracts PUT error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}

export async function DELETE(
    _request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const existing = await prisma.qualityContract.findUnique({
            where: { id },
            select: {
                id: true,
                code: true,
                title: true,
                _count: {
                    select: {
                        testCases: true,
                        executions: true,
                    },
                },
            },
        });

        if (!existing) {
            return NextResponse.json({ error: '质量契约不存在或已删除' }, { status: 404 });
        }

        const result = await prisma.$transaction(async (tx) => {
            const unlinkedTestCases = await tx.testCase.updateMany({
                where: { qualityContractId: id },
                data: { qualityContractId: null },
            });
            const deletedExecutions = await tx.qualityContractExecution.deleteMany({
                where: { contractId: id },
            });
            await tx.qualityContract.delete({ where: { id } });

            return {
                unlinkedTestCases: unlinkedTestCases.count,
                deletedExecutions: deletedExecutions.count,
            };
        });

        return NextResponse.json({
            success: true,
            deletedContract: {
                id: existing.id,
                code: existing.code,
                title: existing.title,
            },
            ...result,
        });
    } catch (e) {
        console.error('quality-contracts DELETE error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
