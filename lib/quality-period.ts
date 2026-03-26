/**
 * 质量报告周期：季度 / 半年 / 年度，及同比区间
 */
import type { QualityPeriod } from './quality-report-types';

export function parsePeriodParam(s: string | null): QualityPeriod {
    if (!s) {
        const y = new Date().getFullYear();
        return { kind: 'year', year: y };
    }
    const m = /^(\d{4})-Q([1-4])$/.exec(s);
    if (m) {
        return { kind: 'quarter', year: Number(m[1]), quarter: Number(m[2]) as 1 | 2 | 3 | 4 };
    }
    const h = /^(\d{4})-H([12])$/.exec(s);
    if (h) {
        return { kind: 'half', year: Number(h[1]), half: Number(h[2]) as 1 | 2 };
    }
    const y = /^(\d{4})$/.exec(s);
    if (y) {
        return { kind: 'year', year: Number(y[1]) };
    }
    return { kind: 'year', year: new Date().getFullYear() };
}

export function periodToRange(p: QualityPeriod): { start: Date; end: Date; label: string } {
    if (p.kind === 'year') {
        const start = new Date(p.year, 0, 1, 0, 0, 0, 0);
        const end = new Date(p.year, 11, 31, 23, 59, 59, 999);
        return { start, end, label: `${p.year}年` };
    }
    if (p.kind === 'half') {
        const startMonth = p.half === 1 ? 0 : 6;
        const endMonth = p.half === 1 ? 5 : 11;
        const endDay = p.half === 1 ? 30 : 31;
        const start = new Date(p.year, startMonth, 1, 0, 0, 0, 0);
        const end = new Date(p.year, endMonth, endDay, 23, 59, 59, 999);
        return { start, end, label: `${p.year}年H${p.half}` };
    }
    const qStartMonth = (p.quarter - 1) * 3;
    const endMonth = qStartMonth + 2;
    const lastDay = new Date(p.year, endMonth + 1, 0).getDate();
    const start = new Date(p.year, qStartMonth, 1, 0, 0, 0, 0);
    const end = new Date(p.year, endMonth, lastDay, 23, 59, 59, 999);
    return { start, end, label: `${p.year}年Q${p.quarter}` };
}

/** 同比：上一完整周期 */
export function previousPeriodRange(p: QualityPeriod): { start: Date; end: Date; label: string } {
    if (p.kind === 'year') {
        return periodToRange({ kind: 'year', year: p.year - 1 });
    }
    if (p.kind === 'half') {
        if (p.half === 1) {
            return periodToRange({ kind: 'half', year: p.year - 1, half: 2 });
        }
        return periodToRange({ kind: 'half', year: p.year, half: 1 });
    }
    if (p.quarter === 1) {
        return periodToRange({ kind: 'quarter', year: p.year - 1, quarter: 4 });
    }
    return periodToRange({
        kind: 'quarter',
        year: p.year,
        quarter: (p.quarter - 1) as 1 | 2 | 3 | 4,
    });
}

export function periodToQueryString(p: QualityPeriod): string {
    if (p.kind === 'year') {
        return `${p.year}`;
    }
    if (p.kind === 'half') {
        return `${p.year}-H${p.half}`;
    }
    return `${p.year}-Q${p.quarter}`;
}

/**
 * 统计周期内自然月键列表（MM），用于月趋势图与所选季度/半年/年对齐
 */
export function monthKeysInRange(start: Date, end: Date): string[] {
    const out: string[] = [];
    const d = new Date(start.getFullYear(), start.getMonth(), 1);
    const endT = end.getTime();
    while (d.getTime() <= endT) {
        out.push(String(d.getMonth() + 1).padStart(2, '0'));
        d.setMonth(d.getMonth() + 1);
    }
    return out;
}
