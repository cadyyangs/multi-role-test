/**
 * 读取 Cursor 自定义 Subagent（~/.cursor/agents 与项目 .cursor/agents）
 * 用于 quality-hub「我的agent」页面展示名称、描述与提示词摘要
 */
import fs from 'fs/promises';
import path from 'path';
import os from 'os';

export type CursorAgentScope = 'user' | 'project';

export type CursorAgentEntry = {
    /** 文件名去掉 .md */
    id: string;
    name: string;
    description: string;
    scope: CursorAgentScope;
    fileName: string;
    absolutePath: string;
    /** 目录说明，便于用户理解来源 */
    directoryLabel: string;
    bodyPreview: string;
};

const PREVIEW_LEN = 320;

function resolveAllowedAgentRoots(): { user: string; project: string } {
    const home = os.homedir();
    const user = path.join(home, '.cursor', 'agents');
    const project = path.join(process.cwd(), '.cursor', 'agents');
    return { user, project };
}

/**
 * 解析 Cursor subagent 的 YAML frontmatter（单行 key: value）与正文
 */
export function parseAgentMarkdown(raw: string): { meta: Record<string, string>; body: string } {
    const t = raw.replace(/^\uFEFF/, '').trim();
    if (!t.startsWith('---')) {
        return { meta: {}, body: t };
    }
    const lines = t.split(/\r?\n/);
    if (lines[0].trim() !== '---') {
        return { meta: {}, body: t };
    }
    let i = 1;
    const meta: Record<string, string> = {};
    while (i < lines.length) {
        const line = lines[i];
        if (line.trim() === '---') {
            i += 1;
            break;
        }
        const m = /^([\w-]+):\s*(.*)$/.exec(line);
        if (m) {
            let val = m[2].trim();
            if (
                (val.startsWith('"') && val.endsWith('"')) ||
                (val.startsWith("'") && val.endsWith("'"))
            ) {
                val = val.slice(1, -1);
            }
            meta[m[1]] = val;
        }
        i += 1;
    }
    const body = lines.slice(i).join('\n').trim();
    return { meta, body };
}

function previewBody(body: string): string {
    const oneLine = body.replace(/\s+/g, ' ').trim();
    if (oneLine.length <= PREVIEW_LEN) {
        return oneLine;
    }
    return `${oneLine.slice(0, PREVIEW_LEN)}…`;
}

async function readAgentsFromRoot(
    root: string,
    scope: CursorAgentScope,
    directoryLabel: string,
): Promise<CursorAgentEntry[]> {
    const { user, project } = resolveAllowedAgentRoots();
    const allowed = scope === 'user' ? user : project;
    if (path.resolve(root) !== path.resolve(allowed)) {
        return [];
    }

    let names: string[];
    try {
        names = await fs.readdir(root);
    } catch {
        return [];
    }

    const out: CursorAgentEntry[] = [];
    for (const name of names) {
        if (!name.endsWith('.md')) {
            continue;
        }
        const abs = path.join(root, name);
        try {
            const st = await fs.stat(abs);
            if (!st.isFile()) {
                continue;
            }
        } catch {
            continue;
        }
        let raw: string;
        try {
            raw = await fs.readFile(abs, 'utf8');
        } catch {
            continue;
        }
        const { meta, body } = parseAgentMarkdown(raw);
        const base = name.replace(/\.md$/i, '');
        const agentName = (meta.name || base).trim() || base;
        const description = (meta.description || '').trim() || '（未填写 description）';
        out.push({
            id: base,
            name: agentName,
            description,
            scope,
            fileName: name,
            absolutePath: abs,
            directoryLabel,
            bodyPreview: previewBody(body),
        });
    }
    out.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
    return out;
}

/**
 * 读取本机与当前项目目录下的全部 agent 定义（分组合并，同名可并存便于对照）
 */
export async function listCursorAgentsGrouped(): Promise<{
    project: CursorAgentEntry[];
    user: CursorAgentEntry[];
}> {
    const { user, project } = resolveAllowedAgentRoots();
    const homeLabel = path.join(os.homedir(), '.cursor', 'agents');
    const [userAgents, projectAgents] = await Promise.all([
        readAgentsFromRoot(user, 'user', `本机 (${homeLabel})`),
        readAgentsFromRoot(project, 'project', `当前项目 (${project})`),
    ]);
    return { project: projectAgents, user: userAgents };
}

export async function listCursorAgents(): Promise<CursorAgentEntry[]> {
    const { project, user } = await listCursorAgentsGrouped();
    return [...project, ...user].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
}

export async function countCursorAgents(): Promise<number> {
    const { project, user } = await listCursorAgentsGrouped();
    return project.length + user.length;
}
