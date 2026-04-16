import { NextRequest, NextResponse } from 'next/server';
import { syncPingCodeDefectStatuses } from '@/lib/pingcode-defect-sync';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
    try {
        const body = await request.json().catch(() => ({}));
        const days =
            body && typeof body.days === 'number'
                ? body.days
                : Number(body?.days || 120);
        const defectKeys = Array.isArray(body?.defectKeys)
            ? body.defectKeys
                  .map((item: unknown) => String(item || '').trim())
                  .filter(Boolean)
            : undefined;

        const result = await syncPingCodeDefectStatuses({ days, defectKeys });
        return NextResponse.json(result);
    } catch (error) {
        console.error('sync-pingcode POST error', error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : 'PingCode 同步失败' },
            { status: 500 }
        );
    }
}
