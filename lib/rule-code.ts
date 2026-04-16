/**
 * 规则编号生成工具
 * 负责从已有知识库编号中找出最新的纯数字编号，
 * 并生成下一个五位数编号，供新增规则时自动递增使用。
 */
import type { PrismaClient } from '../generated/prisma';

export async function getNextRuleCode(prisma: PrismaClient): Promise<string> {
    const rules = await prisma.rule.findMany({
        select: { code: true },
    });

    const maxCode = rules.reduce((maxValue, item) => {
        const trimmedCode = item.code.trim();
        if (!/^\d+$/.test(trimmedCode)) {
            return maxValue;
        }

        return Math.max(maxValue, Number(trimmedCode));
    }, 0);

    return String(maxCode + 1).padStart(5, '0');
}
