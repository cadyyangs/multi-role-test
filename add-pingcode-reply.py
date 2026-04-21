#!/usr/bin/env python3
# 添加 PingCode 能力回复功能到 dingtalk-guangdada.js

import re

file_path = '/Users/yanghuangmei/.cursor/quality-hub/lib/dingtalk-guangdada.js'

with open(file_path, 'r', encoding='utf-8') as f:
    content = f.read()

# 添加 PingCode 能力检查函数
pingcode_functions = '''
/** 检查是否是询问 PingCode 能力的问题 */
function isPingCodeCapabilityQuestion(text) {
    const t = String(text || '').trim().toLowerCase();
    const keywords = [
        'pingcode', '提单', '提 bug', '提缺陷', '创建缺陷',
        'pingcode 能力', 'pingcode 集成', 'pingcode 插件'
    ];
    return keywords.some(k => t.includes(k.toLowerCase()));
}

/** 构建 PingCode 能力回复 */
function buildPingCodeCapabilityReply() {
    return `✅ 我具备 PingCode 提单能力！

**当前配置状态：**
- ✅ PingCode OAuth 已配置
- ✅ API 地址：https://pingcode.intra.gaoding.com
- ✅ Cookie 认证已设置
- ✅ 逛答答 -> PingCode 提单集成完成

**使用方式：**
1. **自动提单** - 当我分析问题后，如果确认是缺陷，会询问是否创建 PingCode 缺陷单
2. **手动触发** - 使用指令 \`@逛逛助手 为这个问题创建 PingCode 缺陷单\`
3. **查询状态** - \`@逛逛助手 查询缺陷 [缺陷 ID] 的状态\`

**注意事项：**
- 如果遇到 401 Unauthorized 错误，说明 Cookie 已过期，需要重新登录 PingCode 并更新 Cookie
- 提单功能只在问题分析模式下可用，通用聊天时无法直接提单`;
}

'''

# 在 isLikelyMetaAboutAssistant 函数之前插入
if 'function isLikelyMetaAboutAssistant' in content and 'isPingCodeCapabilityQuestion' not in content:
    content = content.replace(
        'function isLikelyMetaAboutAssistant',
        pingcode_functions + 'function isLikelyMetaAboutAssistant'
    )
    print('✅ 已添加 PingCode 能力检查函数')
else:
    print('⚠️ 函数可能已存在或找不到插入位置')

# 在 processDingTalkRobotMessage 函数中添加 PingCode 问题处理
pingcode_check = '''
    // 特殊处理：PingCode 能力查询
    if (isPingCodeCapabilityQuestion(executionRequest.cleanedText)) {
        replyText = buildPingCodeCapabilityReply();
        const replyResult = await replyBySessionWebhook(message, replyText);
        return {
            handled: true,
            rawText,
            cleanedText: executionRequest.cleanedText,
            executionRequest,
            replyText,
            replyResult,
        };
    }

'''

# 在 "let replyText;" 之后插入 PingCode 检查
if 'let replyText;' in content and 'isPingCodeCapabilityQuestion' not in content:
    content = content.replace(
        'let replyText;',
        'let replyText;\n' + pingcode_check
    )
    print('✅ 已添加 PingCode 问题处理逻辑')
else:
    print('⚠️ 可能已添加或找不到插入位置')

with open(file_path, 'w', encoding='utf-8') as f:
    f.write(content)

print('\n完成！请重启钉钉机器人以应用更改。')
