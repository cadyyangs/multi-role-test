import { NextRequest, NextResponse } from 'next/server';
import {
    dispatchQualityAgentTask,
    type QualityAgentActionId,
    type QualityAgentId,
} from '@/lib/quality-agents';

export const dynamic = 'force-dynamic';

function optionalString(input: unknown): string | undefined {
    return typeof input === 'string' && input.trim() ? input.trim() : undefined;
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json().catch(() => ({}));
        const result = await dispatchQualityAgentTask({
            agentId: optionalString(body.agentId) as QualityAgentId | undefined,
            action: optionalString(body.action) as QualityAgentActionId | undefined,
            goal: optionalString(body.goal),
            payload:
                body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
                    ? body.payload
                    : {},
        });

        return NextResponse.json({
            success: true,
            ...result,
        });
    } catch (error) {
        console.error('agents dispatch error', error);
        return NextResponse.json(
            { success: false, error: error instanceof Error ? error.message : String(error) },
            { status: 400 }
        );
    }
}
