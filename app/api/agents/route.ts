import { NextResponse } from 'next/server';
import { listQualityAgents } from '@/lib/quality-agents';

export const dynamic = 'force-dynamic';

export async function GET() {
    return NextResponse.json({
        agents: listQualityAgents(),
    });
}
