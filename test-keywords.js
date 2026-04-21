// 测试关键词匹配逻辑
const TROUBLESHOOTING_KEYWORDS = [
    '错误', '失败', '报错', '问题', '异常', '提示', '怎么办', '为什么',
    '无法', '不能', '不行', '失败', '崩溃', '卡住', '没反应',
    '怎么弄', '如何解决', '咋办', '为啥', '怎么回事',
    '商品', '类目', '复制', '导入', '上货', '搬家', '裂变', '克隆',
    '抖音', '淘宝', '天猫', '京东', '拼多多', '小红书', '微信',
    'ID', 'id', '宝贝', '订单', '活动', 'sku', '库存', '价格',
];

function isTroubleshootingQuestion(text) {
    const normalized = text.toLowerCase();
    return TROUBLESHOOTING_KEYWORDS.some((keyword) =>
        normalized.includes(keyword.toLowerCase()),
    );
}

// 测试用例
const testCases = [
    // 应该走问题分析链路
    { text: '抖音复制商品失败，提示类目不符合', expected: true },
    { text: '导入上货报错：商品 ID 不存在', expected: true },
    { text: '商品克隆后库存不对，怎么办？', expected: true },
    { text: '1688 搬家到抖音，价格显示异常', expected: true },
    { text: '裂变商品失败，错误码 110210112', expected: true },
    { text: '为什么无法同步库存？', expected: true },
    { text: '淘宝天猫京东拼多多都不行', expected: true },
    
    // 应该走通用聊天链路
    { text: '你好', expected: false },
    { text: '今天天气怎么样', expected: false },
    { text: '帮我写个函数', expected: false },
    { text: '讲讲你的爱好', expected: false },
    { text: '你是谁', expected: false },
    { text: '早上好', expected: false },
];

console.log('关键词匹配测试:\n');
let passed = 0;
let failed = 0;

testCases.forEach((testCase, index) => {
    const result = isTroubleshootingQuestion(testCase.text);
    const success = result === testCase.expected;
    
    if (success) {
        passed++;
        console.log(`✅ 测试${index + 1}: "${testCase.text}" → ${result ? '问题分析' : '通用聊天'}`);
    } else {
        failed++;
        console.log(`❌ 测试${index + 1}: "${testCase.text}" → 期望${testCase.expected ? '问题分析' : '通用聊天'}, 实际${result ? '问题分析' : '通用聊天'}`);
    }
});

console.log(`\n总计：${passed} 通过，${failed} 失败`);
