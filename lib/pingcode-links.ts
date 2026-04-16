const DEFAULT_PINGCODE_WEB_BASE = 'https://pingcode.intra.gaoding.com';
const DEFAULT_PINGCODE_DEFECT_BOARD_URL =
    'https://pingcode.intra.gaoding.com/pjm/projects/HLGISV/defect/zEj6THVU';

export function getPingCodeWebBase() {
    return (process.env.NEXT_PUBLIC_PINGCODE_WEB_BASE || DEFAULT_PINGCODE_WEB_BASE).replace(/\/$/, '');
}

export function buildPingCodeItemUrl(defectKey?: string | null) {
    const key = String(defectKey || '').trim();
    if (!key) return null;
    return `${getPingCodeWebBase()}/pjm/items/${encodeURIComponent(key)}`;
}

export function buildPingCodeDefectBoardUrl() {
    return (process.env.NEXT_PUBLIC_PINGCODE_DEFECT_BOARD_URL || DEFAULT_PINGCODE_DEFECT_BOARD_URL).trim();
}
