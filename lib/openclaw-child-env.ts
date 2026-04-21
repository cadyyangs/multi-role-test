/**
 * OpenClaw CLI（2026+）需要 Node 22.12+。若 Next / dingtalk 进程用 Node 18 启动，
 * 可通过 GUANGDADA_NODE_BIN_DIR 指向本机 Node 22 的 bin，使子进程 `npx openclaw` 使用正确运行时。
 */
export function getOpenClawChildEnv(): NodeJS.ProcessEnv {
    const extra = String(process.env.GUANGDADA_NODE_BIN_DIR || '').trim();
    if (!extra) {
        return process.env;
    }
    const sep = process.platform === 'win32' ? ';' : ':';
    return {
        ...process.env,
        PATH: `${extra}${sep}${String(process.env.PATH || '')}`,
    };
}

function shellQuote(value: string) {
    return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * 某些场景通过 `/bin/zsh -lc` 启动 OpenClaw，登录 shell 可能重写 PATH。
 * 这里额外在命令前显式 export PATH，确保子命令实际落到 Node 22+。
 */
export function getOpenClawShellPreamble() {
    const extra = String(process.env.GUANGDADA_NODE_BIN_DIR || '').trim();
    if (!extra) {
        return '';
    }
    return `export PATH=${shellQuote(extra)}:$PATH && `;
}
