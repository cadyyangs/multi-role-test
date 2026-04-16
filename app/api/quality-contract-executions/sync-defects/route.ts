import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

type SyncItem = {
    externalDefectKey: string;
    defectStatus: string;
    defectStatusNote?: string | null;
};

function normalizeItems(input: unknown): SyncItem[] {
    if (!Array.isArray(input)) return [];
    const result: SyncItem[] = [];

    for (const item of input) {
        if (!item || typeof item !== 'object') continue;
        const record = item as Record<string, unknown>;
        const externalDefectKey = String(record.externalDefectKey || '').trim();
        const defectStatus = String(record.defectStatus || '').trim();
        const defectStatusNote =
            record.defectStatusNote === undefined || record.defectStatusNote === null
                ? null
                : String(record.defectStatusNote).trim() || null;

        if (!externalDefectKey || !defectStatus) continue;
        if (!['open', 'in_progress', 'fixed', 'closed', 'rejected'].includes(defectStatus)) {
            continue;
        }

        result.push({ externalDefectKey, defectStatus, defectStatusNote });
    }

    return result;
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const items = normalizeItems(body.items);

        if (items.length === 0) {
            return NextResponse.json(
                { error: '缺少有效数据，请传入 items[{ externalDefectKey, defectStatus, defectStatusNote }]' },
                { status: 400 }
            );
        }

        const now = new Date();
        const results = await Promise.all(
            items.map(async (item) => {
                const updateManyResult = await prisma.qualityContractExecution.updateMany({
                    where: { externalDefectKey: item.externalDefectKey },
                    data: {
                        defectStatus: item.defectStatus,
                        defectStatusNote: item.defectStatusNote ?? null,
                        defectStatusUpdatedAt: now,
                    },
                });

                return {
                    externalDefectKey: item.externalDefectKey,
                    defectStatus: item.defectStatus,
                    updatedCount: updateManyResult.count,
                };
            })
        );

        const updatedCount = results.reduce((sum, item) => sum + item.updatedCount, 0);
        const unmatched = results.filter((item) => item.updatedCount === 0).map((item) => item.externalDefectKey);

        return NextResponse.json({
            success: true,
            updatedCount,
            items: results,
            unmatched,
        });
    } catch (error) {
        console.error('sync-defects POST error', error);
        return NextResponse.json({ error: String(error) }, { status: 500 });
    }
}
