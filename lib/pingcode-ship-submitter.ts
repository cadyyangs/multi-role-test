/**
 * Ship 提单 submitter 需为 PingCode 用户 uid（24/32 位 hex）。
 * 钉钉 Stream 里多为 staffId 等，通过环境变量映射到 uid；若已是 uid 则原样使用。
 */

type SubmitterMapJson = {
    /** 钉钉 senderStaffId / senderId / staffId → PingCode uid */
    byStaffId?: Record<string, string>;
    /** 钉钉昵称（如 沐汐）→ PingCode uid */
    byNick?: Record<string, string>;
};

function parseSubmitterMapJson(): SubmitterMapJson {
    const raw = process.env.PINGCODE_GUANGDADA_DINGTALK_SUBMITTER_MAP_JSON?.trim();
    if (!raw) {
        return {};
    }
    try {
        const parsed = JSON.parse(raw) as SubmitterMapJson;
        return {
            byStaffId:
                parsed.byStaffId && typeof parsed.byStaffId === 'object'
                    ? Object.fromEntries(
                          Object.entries(parsed.byStaffId).map(([k, v]) => [
                              String(k).trim(),
                              String(v || '').trim(),
                          ]),
                      )
                    : {},
            byNick:
                parsed.byNick && typeof parsed.byNick === 'object'
                    ? Object.fromEntries(
                          Object.entries(parsed.byNick).map(([k, v]) => [
                              String(k).trim(),
                              String(v || '').trim(),
                          ]),
                      )
                    : {},
        };
    } catch {
        return {};
    }
}

function isLikelyPingCodeUserUid(value: string) {
    const t = String(value || '').trim();
    return /^[a-f0-9]{24}$/i.test(t) || /^[a-f0-9]{32}$/i.test(t);
}

/**
 * @param dingTalkIds 钉钉消息上的 senderStaffId、senderId 等（可先合并为列表去重）
 * @param senderNick 如 沐汐，用于 byNick 映射
 * @param fallbackUid 未命中映射时的兜底（一般为 PINGCODE_GUANGDADA_SUBMITTER_ID）
 * @param allowedNickForByNickMap 若非空，仅当 senderNick 在该集合内时才使用 byNick 映射（欢乐逛 Ship 创建页成员展示名）
 */
export function resolvePingCodeSubmitterUid(input: {
    dingTalkIds: string[];
    senderNick?: string;
    fallbackUid: string;
    allowedNickForByNickMap?: Set<string> | null;
}): string {
    const map = parseSubmitterMapJson();

    for (const id of input.dingTalkIds) {
        const t = String(id || '').trim();
        if (!t) {
            continue;
        }
        if (map.byStaffId?.[t]) {
            return map.byStaffId[t];
        }
        if (isLikelyPingCodeUserUid(t)) {
            return t;
        }
    }

    const nick = String(input.senderNick || '').trim();
    if (nick && map.byNick?.[nick]) {
        const allowed = input.allowedNickForByNickMap;
        if (allowed && allowed.size > 0 && !allowed.has(nick)) {
            // 花名不在欢乐逛 Ship 模板成员列表中时不使用 byNick，避免外部花名误映射
        } else {
            return map.byNick[nick];
        }
    }

    return String(input.fallbackUid || '').trim();
}
