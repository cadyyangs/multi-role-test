import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getOpenClawChildEnv } from '@/lib/openclaw-child-env';

const execFileAsync = promisify(execFile);

export type OpenClawCliProbe = {
    ok: boolean;
    versionLine: string | null;
    commandUsed: string;
    error?: string;
};

async function runVersion(bin: string, args: string[]): Promise<string | null> {
    try {
        const { stdout = '' } = await execFileAsync(bin, args, {
            encoding: 'utf8',
            timeout: 25000,
            maxBuffer: 512 * 1024,
            env: getOpenClawChildEnv(),
        });
        const line = stdout.trim().split(/\r?\n/)[0]?.trim();
        return line || null;
    } catch {
        return null;
    }
}

/**
 * 检测本机是否可执行 openclaw（与 invoke 时 PATH 一致，不启动 agent）。
 */
export async function probeOpenClawCli(): Promise<OpenClawCliProbe> {
    const viaOpenclaw = await runVersion('openclaw', ['--version']);
    if (viaOpenclaw) {
        return {
            ok: true,
            versionLine: viaOpenclaw,
            commandUsed: 'openclaw --version',
        };
    }

    const viaNpx = await runVersion('npx', ['openclaw', '--version']);
    if (viaNpx) {
        return {
            ok: true,
            versionLine: viaNpx,
            commandUsed: 'npx openclaw --version',
        };
    }

    return {
        ok: false,
        versionLine: null,
        commandUsed: 'openclaw | npx openclaw',
        error: '未检测到 openclaw：请执行 npm i -g openclaw 或确保 npx openclaw --version 可用。',
    };
}
