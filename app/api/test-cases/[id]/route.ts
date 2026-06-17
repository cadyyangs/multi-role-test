/**
 * 测试用例 API：单条更新、删除
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

export async function PUT(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const body = await request.json();

        const data: Record<string, unknown> = {};
        const fields = [
            'caseId',
            'module',
            'title',
            'priority',
            'caseType',
            'precondition',
            'testData',
            'expectedResult',
            'platformNote',
            'qualityContractId',
        ];
        for (const f of fields) {
            if (body[f] !== undefined) data[f] = body[f];
        }
        if (body.steps !== undefined) {
            data.steps = typeof body.steps === 'object' ? JSON.stringify(body.steps) : body.steps;
        }
        if (body.qualityContractCode !== undefined) {
            const code = String(body.qualityContractCode || '').trim();
            if (!code) {
                data.qualityContractId = null;
            } else {
                const contract = await prisma.qualityContract.findUnique({
                    where: { code },
                    select: { id: true },
                });
                data.qualityContractId = contract?.id ?? null;
            }
        }
        if (body.qualityContractId === '') {
            data.qualityContractId = null;
        }

        const updated = await prisma.testCase.update({
            where: { id },
            data,
            include: {
                qualityContract: {
                    select: {
                        id: true,
                        code: true,
                        title: true,
                        module: true,
                        level: true,
                    },
                },
            },
        });
        return NextResponse.json(updated);
    } catch (e) {
        console.error('test-cases PUT error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}

export async function DELETE(
    _request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        await prisma.testCase.delete({ where: { id } });
        return NextResponse.json({ success: true });
    } catch (e) {
        console.error('test-cases DELETE error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
