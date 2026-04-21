import { NextResponse } from 'next/server';
import { createGuangdadaPingCodeTicket } from '@/lib/guangdada-pingcode';
import { buildGuangdadaPingCodeDraftFromRawText } from '@/lib/guangdada';

type GuangdadaPingCodeMode = 'issue' | 'requirement';

export async function POST(request: Request) {
    try {
        const body = (await request.json()) as {
            text?: string;
            mode?: GuangdadaPingCodeMode;
            submitterId?: string;
            create?: boolean;
            analysis?: {
                pingcodeDrafts?: {
                    issue?: {
                        title?: string;
                        description?: string;
                    };
                    requirement?: {
                        title?: string;
                        description?: string;
                    };
                };
            };
        };

        const mode = body.mode || detectRegisterMode(body.text || '');
        if (!mode) {
            return NextResponse.json(
                { success: false, error: '缺少 mode，或 text 中未识别到“登记问题 / 转需求”动作' },
                { status: 400 },
            );
        }

        const draft =
            body.analysis?.pingcodeDrafts?.[mode] ||
            (body.text ? buildGuangdadaPingCodeDraftFromRawText(body.text, mode) : null);

        if (!draft?.title || !draft.description) {
            return NextResponse.json(
                {
                    success: false,
                    error: '缺少可用的 PingCode 草稿，请先完成逛答答分析或提供原始反馈内容后再调用自动提单接口',
                },
                { status: 400 },
            );
        }

        const result = await createGuangdadaPingCodeTicket({
            mode,
            title: draft.title,
            description: draft.description,
            submitterId: body.submitterId,
            create: body.create !== false,
        });

        return NextResponse.json({
            success: result.status !== 'failed',
            data: result,
        });
    } catch (error) {
        console.error('auto-ticket error', error);
        return NextResponse.json(
            { success: false, error: String(error) },
            { status: 500 },
        );
    }
}

function detectRegisterMode(text: string): GuangdadaPingCodeMode | null {
    const normalized = String(text || '').replace(/\s+/g, '');
    if (normalized.includes('转需求') || normalized.includes('转为需求')) {
        return 'requirement';
    }
    if (normalized.includes('登记问题') || normalized.includes('提问题')) {
        return 'issue';
    }
    return null;
}
