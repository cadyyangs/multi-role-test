import { NextResponse } from 'next/server';
import { createGuangdadaPingCodeTicket } from '@/lib/guangdada-pingcode';

export async function POST(request: Request) {
    try {
        const body = (await request.json()) as {
            mode?: 'issue' | 'requirement';
            title?: string;
            description?: string;
            create?: boolean;
        };

        if (!body.mode || !body.title || !body.description) {
            return NextResponse.json(
                { success: false, error: '缺少必填字段：mode, title, description' },
                { status: 400 },
            );
        }

        const result = await createGuangdadaPingCodeTicket({
            mode: body.mode,
            title: body.title,
            description: body.description,
            create: Boolean(body.create),
        });

        return NextResponse.json({
            success: result.status !== 'failed',
            data: result,
        });
    } catch (error) {
        console.error('guangdada pingcode error', error);
        return NextResponse.json(
            { success: false, error: String(error) },
            { status: 500 },
        );
    }
}
