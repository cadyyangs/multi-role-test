/**
 * 扫描 Skill 文件工具
 * 
 * 支持：
 * 1. .skill 文件（zip 格式，包含 SKILL.md）
 * 2. 目录下的 SKILL.md 文件
 */

import fs from 'fs';
import path from 'path';

export interface SkillEntry {
  id: string;
  name: string;
  description: string;
  filePath: string;
  project: string;
  type: 'file' | 'directory';
}

/** 不再纳入 quality-hub「我的 skill」：原 ~/.openclaw/workspace/gd-dy-ui-test */
const EXCLUDED_WORKSPACE_SKILL_NAMES = new Set(['gd-dy-ui-test']);

/**
 * 从 SKILL.md 内容解析 frontmatter
 */
function parseSkillFrontmatter(content: string): { name?: string; description?: string } {
  const match = content.match(/^---\s*\n([\s\S]*?)\n---\s*\n/);
  if (!match) return {};
  
  const frontmatter = match[1];
  const nameMatch = frontmatter.match(/name:\s*(.+)/);
  const descMatch = frontmatter.match(/description:\s*(.+)/);
  
  return {
    name: nameMatch ? nameMatch[1].trim().replace(/["']/g, '') : undefined,
    description: descMatch ? descMatch[1].trim().replace(/["']/g, '') : undefined,
  };
}

/**
 * 扫描目录下的 skill 文件
 */
function scanDirectory(dir: string, project: string): SkillEntry[] {
  const skills: SkillEntry[] = [];
  
  if (!fs.existsSync(dir)) {
    return skills;
  }
  
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    
    for (const entry of entries) {
      if (project === 'workspace') {
        const base =
          entry.isDirectory() || !entry.name.endsWith('.skill')
            ? entry.name
            : entry.name.replace(/\.skill$/i, '');
        if (EXCLUDED_WORKSPACE_SKILL_NAMES.has(base)) {
          continue;
        }
      }

      const fullPath = path.join(dir, entry.name);
      
      // 扫描 .skill 文件
      if (entry.isFile() && entry.name.endsWith('.skill')) {
        try {
          // .skill 文件是 zip 格式，需要解压读取 SKILL.md
          const { execSync } = require('child_process');
          const tempDir = path.join('/tmp', `skill-${Date.now()}`);
          fs.mkdirSync(tempDir, { recursive: true });
          
          execSync(`unzip -q "${fullPath}" -d "${tempDir}"`, { stdio: 'pipe' });
          
          const skillMdPath = path.join(tempDir, 'SKILL.md');
          if (fs.existsSync(skillMdPath)) {
            const content = fs.readFileSync(skillMdPath, 'utf-8');
            const { name, description } = parseSkillFrontmatter(content);
            
            skills.push({
              id: entry.name.replace('.skill', ''),
              name: name || entry.name.replace('.skill', ''),
              description: description || '暂无描述',
              filePath: fullPath,
              project,
              type: 'file',
            });
          }
          
          fs.rmSync(tempDir, { recursive: true, force: true });
        } catch (e) {
          // 忽略解压失败的 skill 文件
        }
      }
      
      // 扫描目录下的 SKILL.md
      if (entry.isDirectory()) {
        const skillMdPath = path.join(fullPath, 'SKILL.md');
        if (fs.existsSync(skillMdPath)) {
          const content = fs.readFileSync(skillMdPath, 'utf-8');
          const { name, description } = parseSkillFrontmatter(content);
          
          skills.push({
            id: entry.name,
            name: name || entry.name,
            description: description || '暂无描述',
            filePath: skillMdPath,
            project,
            type: 'directory',
          });
        }
      }
    }
  } catch (e) {
    console.error(`Error scanning ${dir}:`, e);
  }
  
  return skills;
}

/**
 * 分组扫描所有 skill (不扫描 OpenClaw 自带的 skill)
 */
export async function listSkillsGrouped(): Promise<{
  workspace: SkillEntry[];
  cursor: SkillEntry[];
}> {
  const homeDir = process.env.HOME || '';
  
  // 工作区 skills
  const workspaceDir = path.join(homeDir, '.openclaw/workspace');
  const workspace = scanDirectory(workspaceDir, 'workspace');
  
  // Cursor skills (扫描 skills 和 skills-cursor 两个目录)
  const cursorSkillsDir = path.join(homeDir, '.cursor/skills');
  const cursorSkillsCtorDir = path.join(homeDir, '.cursor/skills-cursor');
  const cursor = [
    ...scanDirectory(cursorSkillsDir, 'cursor'),
    ...scanDirectory(cursorSkillsCtorDir, 'cursor'),
  ];
  
  return { workspace, cursor };
}

/**
 * 与「我的 skill」页一致：工作区 + Cursor skills 目录下的条目总数
 */
export async function countSkills(): Promise<number> {
  const { workspace, cursor } = await listSkillsGrouped();
  return workspace.length + cursor.length;
}

/**
 * 格式化文件路径显示
 */
export function formatSkillPath(filePath: string): string {
  const homeDir = process.env.HOME || '';
  if (filePath.startsWith(homeDir)) {
    return filePath.replace(homeDir, '~');
  }
  return filePath;
}
