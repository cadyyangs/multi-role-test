import { NextResponse } from 'next/server';
import {
    analyzeGuangdadaText,
    type GuangdadaExecutionMode,
    type GuangdadaPlatform,
    type GuangdadaFunctionScenario,
    type GuangdadaIssueCategory,
} from '@/lib/guangdada';

function resolveManualOwner() {
    const name = String(process.env.GUANGDADA_MANUAL_OWNER_NAME || '沐汐').trim();
    const userId = String(process.env.GUANGDADA_MANUAL_OWNER_USER_ID || '').trim();
    return { name, userId };
}

export async function POST(request: Request) {
    try {
        const body = (await request.json()) as {
            text?: string;
            screenshotRefs?: string[];
            manualOwner?: { name?: string; userId?: string };
            mode?: GuangdadaExecutionMode;
            taxonomyOverrides?: {
                platformHint?: GuangdadaPlatform;
                functionScenario?: GuangdadaFunctionScenario;
                issueCategory?: GuangdadaIssueCategory;
            };
        };

        if (!body.text || typeof body.text !== 'string') {
            return NextResponse.json(
                { success: false, error: '请提供 text 字段（钉钉问题原文）' },
                { status: 400 },
            );
        }

        const data = await analyzeGuangdadaText({
            text: body.text,
            screenshotRefs: Array.isArray(body.screenshotRefs) ? body.screenshotRefs : [],
            manualOwner: body.manualOwner ?? resolveManualOwner(),
            executionMode: body.mode === 'openclaw' ? 'openclaw' : 'knowledge',
            taxonomyOverrides: body.taxonomyOverrides,
        });

        return NextResponse.json({
            success: true,
            data,
        });
    } catch (error) {
        console.error('guangdada analyze error', error);
        return NextResponse.json(
            { success: false, error: String(error) },
            { status: 500 },
        );
    }
}
