import { NextRequest, NextResponse } from 'next/server';
import { linkQualityContractTestCases } from '@/lib/quality-contract-test-cases';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
    try {
        const body = await request.json().catch(() => ({}));
        const contractId =
            typeof body.contractId === 'string' && body.contractId.trim()
                ? body.contractId.trim()
                : undefined;
        const dryRun = body.dryRun === true;
        const generateMissing = body.generateMissing === true;
        const maxMatchesPerContract =
            typeof body.maxMatchesPerContract === 'number'
                ? body.maxMatchesPerContract
                : undefined;

        const result = await linkQualityContractTestCases({
            contractId,
            dryRun,
            generateMissing,
            maxMatchesPerContract,
        });

        return NextResponse.json({
            success: true,
            dryRun,
            ...result,
        });
    } catch (error) {
        console.error('quality-contracts link-test-cases error', error);
        return NextResponse.json({ error: String(error) }, { status: 500 });
    }
}
