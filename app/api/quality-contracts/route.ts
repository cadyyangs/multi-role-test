/**
 * 质量契约 API：列表、创建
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
            },
        });

        return NextResponse.json(
            list.map((item) => ({
                ...item,
                verificationMethods: JSON.parse(item.verificationMethods || '[]') as string[],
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

        if (!title || !moduleVal || !rule) {
            return NextResponse.json(
                { error: '缺少必填字段：title, module, rule' },
                { status: 400 }
            );
        }

        const created = await prisma.qualityContract.create({
            data: {
                code,
                title,
                module: moduleVal,
                level: String(body.level || 'P1'),
                rule,
                verificationMethods: JSON.stringify(methods),
                verificationReason: body.verificationReason ? String(body.verificationReason) : null,
                boundaryHints: body.boundaryHints ? String(body.boundaryHints) : null,
                source: body.source ? String(body.source) : null,
                relatedDefects: body.relatedDefects ? String(body.relatedDefects) : null,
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
