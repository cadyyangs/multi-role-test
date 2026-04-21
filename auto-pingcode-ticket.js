#!/usr/bin/env python3
# 添加自动 PingCode 提单功能

file_path = '/Users/yanghuangmei/.cursor/quality-hub/lib/dingtalk-guangdada.js'

with open(file_path, 'r', encoding='utf-8') as f:
    content = f.read()

# 1. 添加自动提单识别函数
auto_ticket_function = '''
/** 检查是否需要自动创建 PingCode 缺陷单 */
function shouldAutoCreatePingCodeTicket(text) {
    const t = String(text || '').trim().toLowerCase();
    // 包含"登记问题"或"转需求"时自动提单
    return t.includes('登记问题') || t.includes('转需求');
}

'''

# 在 isPingCodeCapabilityQuestion 函数之前插入
if 'function isPingCodeCapabilityQuestion' in content and 'shouldAutoCreatePingCodeTicket' not in content:
    content = content.replace(
        'function isPingCodeCapabilityQuestion',
        auto_ticket_function + 'function isPingCodeCapabilityQuestion'
    )
    print('✅ 已添加自动提单识别函数')

# 2. 在 processDingTalkRobotMessage 中添加自动提单逻辑
auto_ticket_logic = '''
    // 特殊处理 2：登记问题/转需求 → 自动创建 PingCode 缺陷单
    if (shouldAutoCreatePingCodeTicket(executionRequest.cleanedText)) {
        console.log('[dingtalk-guangdada] 触发自动 PingCode 提单');
        try {
            // 调用 quality-hub 的 PingCode 提单 API
            const ticketResponse = await fetch(`${getQualityHubBaseUrl()}/api/pingcode/auto-ticket`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    text: executionRequest.cleanedText,
                    analysis: analysis,
                }),
            });
            
            if (ticketResponse.ok) {
                const ticketResult = await ticketResponse.json();
                replyText = `✅ 已自动创建 PingCode 缺陷单！
                
**缺陷单信息：**
- 单号：${ticketResult.data?.defectKey || '待同步'}
- 标题：${ticketResult.data?.title || '已创建'}
- 状态：已提交给开发团队跟进

稍后会在 PingCode 中同步处理进度。`;
            } else {
                throw new Error(`HTTP ${ticketResponse.status}`);
            }
        } catch (error) {
            console.error('[dingtalk-guangdada] 自动提单失败:', error.message);
            replyText = `⚠️ 自动提单失败，请稍后手动创建。
            
错误信息：${error.message}

您可以：
1. 访问 PingCode 手动创建缺陷单
2. 回复"创建缺陷单"让我重试`;
        }
        
        const replyResult = await replyBySessionWebhook(message, replyText);
        return {
            handled: true,
            rawText,
            cleanedText: executionRequest.cleanedText,
            executionRequest,
            replyText,
            replyResult,
            autoTicket: true,
        };
    }

'''

# 在 "let replyText;" 之后但在 PingCode 能力查询之后插入
if '// 特殊处理：PingCode 能力查询' in content and '特殊处理 2：登记问题/转需求' not in content:
    # 找到 PingCode 能力查询块的结束位置
    pingcode_capability_end = content.find('const replyResult = await replyBySessionWebhook(message, replyText);')
    if pingcode_capability_end > 0:
        # 找到这个语句的结束位置
        next_line_start = content.find('\n', pingcode_capability_end)
        insert_pos = content.find('\n', next_line_start + 1)
        
        content = content[:insert_pos] + '\n' + auto_ticket_logic + content[insert_pos:]
        print('✅ 已添加自动提单处理逻辑')
    else:
        print('❌ 找不到插入位置')

with open(file_path, 'w', encoding='utf-8') as f:
    f.write(content)

print('\n完成！请重启钉钉机器人以应用更改。')
