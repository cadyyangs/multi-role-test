#!/usr/bin/env node
/**
 * 使用 .env.local 或交互式输入运行 confluence-cli
 * 用法: node scripts/confluence.js read PAGE_ID [--format markdown]
 *       node scripts/confluence.js export PAGE_ID [--dest ./output]
 *       node scripts/confluence.js -i read PAGE_ID   # 交互式输入密码（不落盘）
 */
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawnSync } = require('child_process');

function loadEnv(filePath) {
    if (!fs.existsSync(filePath)) return;
    fs.readFileSync(filePath, 'utf8').split('\n').forEach((line) => {
        const m = line.match(/^([^#=]+)=(.*)$/);
        if (m) {
            const key = m[1].trim();
            const val = m[2].trim();
            if (key) process.env[key] = val;
        }
    });
}

function prompt(question, silent = false) {
    return new Promise((resolve) => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        if (silent && process.stdin.isTTY) {
            process.stdin.setRawMode?.(true);
            process.stdout.write(question);
            let buf = '';
            const onData = (b) => {
                const c = b.toString();
                if (c === '\n' || c === '\r' || c === '\u0004') {
                    process.stdin.removeListener('data', onData);
                    process.stdin.setRawMode?.(false);
                    process.stdout.write('\n');
                    rl.close();
                    resolve(buf.trim());
                } else {
                    buf += c;
                }
            };
            process.stdin.on('data', onData);
        } else {
            rl.question(question, (answer) => {
                rl.close();
                resolve(answer.trim());
            });
        }
    });
}

async function runInteractive(args) {
    loadEnv(path.resolve(__dirname, '../.env.local'));
    if (!process.env.CONFLUENCE_USERNAME) {
        process.env.CONFLUENCE_USERNAME = await prompt('Confluence 用户名: ');
    }
    if (!process.env.CONFLUENCE_PASSWORD && !process.env.CONFLUENCE_API_TOKEN) {
        process.env.CONFLUENCE_PASSWORD = await prompt('Confluence 密码（不会保存）: ', true);
    }
    if (!process.env.CONFLUENCE_DOMAIN) {
        process.env.CONFLUENCE_DOMAIN = await prompt('Confluence 域名（默认 doc.huanleguang.com）: ') || 'doc.huanleguang.com';
    }
    if (!process.env.CONFLUENCE_API_PATH) {
        process.env.CONFLUENCE_API_PATH = '/rest/api';
    }
    runConfluence(args);
}

function runConfluence(args) {
    const result = spawnSync('npx', ['confluence-cli', ...args], {
        stdio: 'inherit',
        env: process.env,
        cwd: path.resolve(__dirname, '..'),
    });
    process.exit(result.status ?? 1);
}

let args = process.argv.slice(2);
const interactive = args[0] === '-i' || args[0] === '--interactive';
if (interactive) args = args.slice(1);

if (!interactive) {
    loadEnv(path.resolve(__dirname, '../.env.local'));
}

if (args.length === 0) {
    console.log('用法: node scripts/confluence.js <命令> [参数]');
    console.log('       node scripts/confluence.js -i <命令> [参数]  # 交互式输入密码（不落盘）');
    console.log('示例: node scripts/confluence.js read 498440014 --format markdown');
    console.log('      node scripts/confluence.js -i read 498440014');
    process.exit(1);
}

if (interactive) {
    runInteractive(args);
} else {
    runConfluence(args);
}
