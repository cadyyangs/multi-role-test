// 测试抖音类目错误案例
const fs = require('fs');
const path = require('path');

// 手动加载 .env.local
const envPath = path.join(__dirname, '.env.local');
const envContent = fs.readFileSync(envPath, 'utf-8');
envContent.split('\n').forEach(line => {
    const [key, ...valueParts] = line.split('=');
    if (key && valueParts.length > 0) {
        process.env[key.trim()] = valueParts.join('=').trim();
    }
});

const { analyzeGuangdadaText } = require('./lib/guangdada');

console.log('环境变量检查:');
console.log('- OPENAI_API_KEY:', process.env.OPENAI_API_KEY ? '已设置 (' + process.env.OPENAI_API_KEY.slice(0, 10) + '...)' : '未设置');
console.log('- OPENAI_API_BASE:', process.env.OPENAI_API_BASE);
console.log('- OPENAI_MODEL:', process.env.OPENAI_MODEL);
console.log('');

async function testDouyinCase() {
    const input = {
        text: `@逛逛助手 抖音
ID：小抖即时速达
从小时达授权复制商品到抖音，提示：获取商品信息失败:未知错误:110210112:商品类目不符合平台规则，请重新选择商品类目 @沐汐`,
        manualOwner: {
            name: '沐汐',
            userId: 'ou_22fa924c78170153cf25af5d18ae1387'
        },
        screenshotRefs: []
    };

    console.log('=== 测试案例：抖音类目错误 ===\n');
    console.log('输入：');
    console.log(input.text);
    console.log('\n');

    try {
        const result = await analyzeGuangdadaText(input);

        console.log('=== 分析结果 ===\n');
        console.log('平台判断:', result.platformHint);
        console.log('功能场景:', result.functionScenario);
        console.log('问题分类:', result.issueCategory);
        console.log('必要输入状态:', result.requiredInputStatus);
        console.log('缺失输入:', result.missingRequiredInputs);
        console.log('是否命中知识库:', result.matched);
        console.log('是否需要人工:', result.needsHuman);
        console.log('\n');

        console.log('=== 问题分析结果 ===\n');
        console.log(result.troubleshootingResult);
        console.log('\n');

        console.log('=== 商家回复话术 ===\n');
        console.log(result.merchantServiceScript);
        console.log('\n');

        if (result.matchedKnowledge) {
            console.log('=== 命中的知识库 ===\n');
            console.log('标题:', result.matchedKnowledge.title);
            console.log('原因:', result.matchedKnowledge.reason);
            console.log('解决方式:', result.matchedKnowledge.solution);
            console.log('\n');
        }

        if (result.matchedScenarios && result.matchedScenarios.length > 0) {
            console.log('=== 匹配的场景（前 3 个）===\n');
            result.matchedScenarios.slice(0, 3).forEach((item, idx) => {
                console.log(`${idx + 1}. ${item.title} (置信度：${item.confidence})`);
                console.log(`   平台：${item.platform}`);
                console.log(`   功能：${item.functionName}`);
                console.log(`   错误：${item.failureMessage}`);
                console.log('');
            });
        }

        console.log('=== 结构化回复 ===\n');
        console.log(result.structuredReply);

    } catch (error) {
        console.error('测试失败:', error);
    }
}

testDouyinCase();
