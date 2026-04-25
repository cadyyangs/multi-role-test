import { NextResponse } from 'next/server';
import { createGuangdadaPingCodeTicket } from '@/lib/guangdada-pingcode';
import { buildGuangdadaPingCodeDraftFromRawText } from '@/lib/guangdada';
import { extractPlatformFromChatName } from '@/lib/huanleguang-pingcode-properties';

type GuangdadaPingCodeMode = 'issue' | 'requirement';

export async function POST(request: Request) {
    try {
        const body = (await request.json()) as {
            text?: string;
            mode?: GuangdadaPingCodeMode;
            submitterId?: string;
            create?: boolean;
            /** 图片 URL 列表，会追加到描述中 */
            images?: string[];
            /** 钉钉花名，用于「提交人」和「欢乐逛用户支持人员」字段 */
            senderNick?: string;
            /** 钉钉群名，用于提取平台标识，映射「欢乐逛产品模块」 */
            chatName?: string;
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

        // 将图片 URL 追加到描述中（toHtmlDescription 会自动识别并生成 <img> 标签）
        const images = Array.isArray(body.images) ? body.images.filter(Boolean) : [];
        const descriptionWithImages = images.length > 0
            ? `${draft.description}\n\n${images.join('\n')}`
            : draft.description;

        // 从群名提取平台标识（问题工单专用）
        const platformFromChatName = extractPlatformFromChatName(body.chatName || '', mode);

        const result = await createGuangdadaPingCodeTicket({
            mode,
            title: draft.title,
            description: descriptionWithImages,
            submitterId: body.submitterId,
            senderNick: body.senderNick,
            platformApplication: platformFromChatName,
            create: body.create !== false,
        });

        // 构建简化响应
        const resultData = result.data as any;
        const ticketData = resultData?.data?.value;
        const isCreated = result.status === 'success' && ticketData;

        return NextResponse.json({
            success: isCreated,
            message: isCreated
                ? `PingCode 创建成功\nhttps://pingcode.intra.gaoding.com/ship/tickets/${ticketData.short_id}\n#${ticketData.whole_identifier}  ${ticketData.title}`
                : `PingCode 创建失败: ${result.error || '未知错误'}`,
            data: isCreated
                ? {
                      short_id: ticketData.short_id,
                      whole_identifier: ticketData.whole_identifier,
                      title: ticketData.title,
                      url: `https://pingcode.intra.gaoding.com/ship/tickets/${ticketData.short_id}`,
                  }
                : result,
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
