import { NextResponse } from 'next/server';
import {
    analyzeGuangdadaText,
    type GuangdadaPlatform,
    type GuangdadaFunctionScenario,
    type GuangdadaIssueCategory,
} from '@/lib/guangdada';

export async function POST(request: Request) {
    try {
        const body = (await request.json()) as {
            text?: string;
            manualOwner?: { name?: string; userId?: string };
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
            manualOwner: body.manualOwner ?? { name: '沐汐', userId: 'muxi_staff_id' },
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
