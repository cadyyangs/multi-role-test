// 测试百炼 LLM API 调用
const fs = require('fs');
const path = require('path');

// 手动读取 .env.local
const envPath = path.join(__dirname, '.env.local');
const envContent = fs.readFileSync(envPath, 'utf-8');
const envVars = {};
envContent.split('\n').forEach(line => {
    const [key, ...valueParts] = line.split('=');
    if (key && valueParts.length > 0) {
        envVars[key.trim()] = valueParts.join('=').trim();
    }
});

const OPENAI_API_KEY = envVars.OPENAI_API_KEY;
const OPENAI_API_BASE = process.env.OPENAI_API_BASE || 'https://dashscope.aliyuncs.com/compatible-mode/v1';

console.log('环境变量检查:');
console.log('- OPENAI_API_KEY:', OPENAI_API_KEY ? '已设置 (' + OPENAI_API_KEY.slice(0, 10) + '...)' : '未设置');
console.log('- OPENAI_API_BASE:', OPENAI_API_BASE);

async function testLLM() {
    const url = OPENAI_API_BASE.replace(/\/$/, '') + '/chat/completions';
    
    console.log('\n请求 URL:', url);
    
    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${OPENAI_API_KEY}`,
            },
            body: JSON.stringify({
                model: 'qwen-turbo',
                messages: [
                    { role: 'user', content: '你好，请用一句话介绍你自己' }
                ],
                max_tokens: 50,
            }),
        });
        
        console.log('响应状态:', res.status);
        
        const data = await res.json();
        
        if (!res.ok || data.error) {
            console.error('API 错误:', data.error || res.statusText);
            return;
        }
        
        const content = data.choices?.[0]?.message?.content;
        console.log('LLM 回复:', content);
        console.log('\n✅ API 调用成功！');
    } catch (e) {
        console.error('❌ 异常:', e.message);
    }
}

testLLM();
