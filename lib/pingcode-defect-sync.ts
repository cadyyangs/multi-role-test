import { prisma } from '@/lib/db';
import { fetchPingCodeItemsForRange } from '@/lib/pingcode-workitems';

export type SyncedDefectStatus = 'open' | 'in_progress' | 'fixed' | 'closed' | 'rejected';

function mapPingCodeState(stateName?: string): SyncedDefectStatus {
    const state = (stateName || '').trim();

    if (/拒绝|驳回|不解决|作废|取消/i.test(state)) {
        return 'rejected';
    }
    if (/关闭|归档|closed/i.test(state)) {
        return 'closed';
    }
    if (/已修复|已解决|已完成|已验证|已发布|已上线|resolved|done/i.test(state)) {
        return 'fixed';
    }
    if (/处理中|修复中|开发中|待验证|验证中|处理中|进行中|in progress/i.test(state)) {
        return 'in_progress';
    }
    return 'open';
}

export async function syncPingCodeDefectStatuses(options?: {
    days?: number;
    defectKeys?: string[];
}) {
    const days = Number.isFinite(options?.days) ? Math.max(7, Math.min(365, Number(options?.days))) : 120;
    const end = new Date();
    const start = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const where =
        options?.defectKeys && options.defectKeys.length > 0
            ? {
                  externalDefectKey: {
                      in: options.defectKeys,
                  },
              }
            : {
                  externalDefectKey: {
                      not: null as null,
                  },
              };

    const executions = await prisma.qualityContractExecution.findMany({
        where,
        select: {
            id: true,
            externalDefectKey: true,
            defectStatus: true,
        },
    });

    const defectKeys = executions
        .map((item) => item.externalDefectKey?.trim())
        .filter((item): item is string => Boolean(item));

    if (defectKeys.length === 0) {
        return {
            success: true,
            matched: 0,
            updated: 0,
            unmatched: [],
            items: [],
        };
    }

    const pingCodeItems = await fetchPingCodeItemsForRange(start, end);
    const byKey = new Map(
        pingCodeItems.map((item) => [
            item.id.trim().toUpperCase(),
            item,
        ])
    );

    const now = new Date();
    const results: Array<{
        executionId: string;
        externalDefectKey: string;
        stateName?: string;
        defectStatus?: SyncedDefectStatus;
        updated: boolean;
        matched: boolean;
    }> = [];

    for (const execution of executions) {
        const key = execution.externalDefectKey?.trim();
        if (!key) continue;
        const hit = byKey.get(key.toUpperCase());
        if (!hit) {
            results.push({
                executionId: execution.id,
                externalDefectKey: key,
                updated: false,
                matched: false,
            });
            continue;
        }

        const defectStatus = mapPingCodeState(hit.stateName);
        const defectStatusNote = `PingCode 同步：${hit.stateName || '未知状态'}`;
        const shouldUpdate = execution.defectStatus !== defectStatus;

        if (shouldUpdate) {
            await prisma.qualityContractExecution.update({
                where: { id: execution.id },
                data: {
                    defectStatus,
                    defectStatusNote,
                    defectStatusUpdatedAt: now,
                },
            });
        }

        results.push({
            executionId: execution.id,
            externalDefectKey: key,
            stateName: hit.stateName,
            defectStatus,
            updated: shouldUpdate,
            matched: true,
        });
    }

    return {
        success: true,
        matched: results.filter((item) => item.matched).length,
        updated: results.filter((item) => item.updated).length,
        unmatched: results.filter((item) => !item.matched).map((item) => item.externalDefectKey),
        items: results,
    };
}
