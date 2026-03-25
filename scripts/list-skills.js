#!/usr/bin/env node

/**
 * 扫描并列出所有 Skill 文件
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const homeDir = process.env.HOME || '';

// 扫描 SKILL.md 内容
function scanSkillMd(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    const match = content.match(/^---\s*\n([\s\S]*?)\n---\s*\n/);
    
    let name = path.basename(path.dirname(filePath));
    let description = '暂无描述';
    
    if (match) {
      const frontmatter = match[1];
      const nameMatch = frontmatter.match(/name:\s*(.+)/);
      const descMatch = frontmatter.match(/description:\s*(.+)/);
      
      if (nameMatch) name = nameMatch[1].trim().replace(/["']/g, '');
      if (descMatch) description = descMatch[1].trim().replace(/["']/g, '');
    }
    
    return { name, description };
  } catch (e) {
    return { name: path.basename(path.dirname(filePath)), description: '读取失败' };
  }
}

// 扫描目录
function scanDirectory(dir, project) {
  const skills = [];
  
  if (!fs.existsSync(dir)) return skills;
  
  const entries = execSync(`find "${dir}" -name "*.skill" -o -name "SKILL.md" 2>/dev/null`, { encoding: 'utf-8' });
  const files = entries.trim().split('\n').filter(f => f);
  
  for (const file of files) {
    // 与 lib/skills 一致：不再列出 ~/.openclaw/workspace/gd-dy-ui-test
    if (/[/\\]gd-dy-ui-test[/\\]/.test(file) || /[/\\]gd-dy-ui-test\.skill$/.test(file)) {
      continue;
    }
    if (file.endsWith('.skill')) {
      // .skill 文件
      const skillName = path.basename(file, '.skill');
      try {
        const tempDir = `/tmp/skill-${Date.now()}`;
        execSync(`unzip -q "${file}" -d "${tempDir}"`, { stdio: 'pipe' });
        const skillMdPath = path.join(tempDir, 'SKILL.md');
        
        if (fs.existsSync(skillMdPath)) {
          const { name, description } = scanSkillMd(skillMdPath);
          skills.push({
            project,
            name,
            description,
            filePath: file.replace(homeDir, '~'),
          });
        }
        
        execSync(`rm -rf "${tempDir}"`);
      } catch (e) {
        skills.push({
          project,
          name: skillName,
          description: '解压失败',
          filePath: file.replace(homeDir, '~'),
        });
      }
    } else if (file.endsWith('SKILL.md')) {
      // SKILL.md 文件
      const { name, description } = scanSkillMd(file);
      skills.push({
        project,
        name,
        description,
        filePath: file.replace(homeDir, '~'),
      });
    }
  }
  
  return skills;
}

// 主函数
function main() {
  console.log('='.repeat(100));
  console.log('📦 Skill 文件扫描报告');
  console.log('='.repeat(100));
  console.log();
  
  // 扫描各个目录 (不扫描 OpenClaw 自带的 skill)
  const allSkills = [];
  
  // 工作区
  const workspaceDir = path.join(homeDir, '.openclaw/workspace');
  const workspaceSkills = scanDirectory(workspaceDir, 'workspace');
  allSkills.push(...workspaceSkills);
  
  // Cursor (扫描 skills 和 skills-cursor 两个目录)
  const cursorSkillsDir = path.join(homeDir, '.cursor/skills');
  const cursorSkillsCtorDir = path.join(homeDir, '.cursor/skills-cursor');
  const cursorSkills = [
    ...scanDirectory(cursorSkillsDir, 'cursor'),
    ...scanDirectory(cursorSkillsCtorDir, 'cursor'),
  ];
  allSkills.push(...cursorSkills);
  
  // 按项目分组
  const grouped = {};
  for (const skill of allSkills) {
    if (!grouped[skill.project]) grouped[skill.project] = [];
    grouped[skill.project].push(skill);
  }
  
  // 输出
  console.log('## 总览\n');
  console.log(`总计：${allSkills.length} 个 skill\n`);
  
  for (const [project, skills] of Object.entries(grouped)) {
    console.log(`\n### ${project} (${skills.length}个)\n`);
    console.log('| 项目名称 | Skill 名称 | 简介 | 文件地址 |');
    console.log('|---------|-----------|------|---------|');
    
    for (const skill of skills) {
      const desc = skill.description.length > 50 ? skill.description.substring(0, 50) + '...' : skill.description;
      console.log(`| ${skill.project} | ${skill.name} | ${desc} | ${skill.filePath} |`);
    }
  }
  
  console.log('\n' + '='.repeat(100));
  console.log(`扫描完成！共 ${allSkills.length} 个 skill`);
  console.log('='.repeat(100));
}

main();
