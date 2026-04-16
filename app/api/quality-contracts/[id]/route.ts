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
        if (body.relatedDefects !== undefined) {
            data.relatedDefects = body.relatedDefects ? String(body.relatedDefects) : null;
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
        await prisma.qualityContract.delete({ where: { id } });
        return NextResponse.json({ success: true });
    } catch (e) {
        console.error('quality-contracts DELETE error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
