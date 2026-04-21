import { NextResponse } from 'next/server';
import { createGuangdadaPingCodeTicket } from '@/lib/guangdada-pingcode';
import { buildGuangdadaPingCodeDraftFromRawText, parseIssueReport } from '@/lib/guangdada';

export async function POST(request: Request) {
    try {
        const body = (await request.json()) as {
            mode?: 'issue' | 'requirement';
            title?: string;
            description?: string;
            rawText?: string;
            screenshotRefs?: string[];
            submitterId?: string;
            /** 钉钉多条 id，便于映射到 PingCode uid */
            dingTalkSenderStaffIds?: string[];
            senderNick?: string;
            create?: boolean;
        };

        if (!body.mode) {
            return NextResponse.json(
                { success: false, error: '缺少必填字段：mode' },
                { status: 400 },
            );
        }

        const draft =
            body.title && body.description
                ? { title: body.title, description: body.description }
                : body.rawText
                  ? buildGuangdadaPingCodeDraftFromRawText(
                        body.rawText,
                        body.mode,
                        Array.isArray(body.screenshotRefs) ? body.screenshotRefs : [],
                    )
                  : null;

        if (!draft?.title || !draft.description) {
            return NextResponse.json(
                { success: false, error: '缺少必填字段：title, description，或提供 rawText 由服务端生成草稿' },
                { status: 400 },
            );
        }

        const report = body.rawText ? parseIssueReport(body.rawText) : null;

        const result = await createGuangdadaPingCodeTicket({
            mode: body.mode,
            title: draft.title,
            description: draft.description,
            submitterId: body.submitterId,
            dingTalkSenderStaffIds: Array.isArray(body.dingTalkSenderStaffIds)
                ? body.dingTalkSenderStaffIds
                : undefined,
            senderNick: body.senderNick,
            platformApplication: report?.platformApplication,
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
