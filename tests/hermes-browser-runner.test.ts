/**
 * Hermes 浏览器测试执行器纯函数测试
 * 覆盖页面端 Hermes 的测试范围提取、模式选择与 prompt 构造，避免专项范围退化成冒烟检查。
 */
import assert from 'node:assert/strict';
import {
    buildHermesBrowserTestPrompt,
    resolveHermesBrowserIntent,
} from '../lib/hermes-browser-runner';

function testResolveFocusedScopeFromDescription() {
    const intent = resolveHermesBrowserIntent({
        taskName: '京东微应用改规格图',
        taskDescription: '测试范围：规格图',
        explicitScope: undefined,
        testMode: undefined,
    });

    assert.equal(intent.mode, 'focused');
    assert.equal(intent.scope, '规格图');
    assert.equal(intent.maxIterations, 12);
}

function testEmptyTaskDescriptionDoesNotBecomeNullScope() {
    const intent = resolveHermesBrowserIntent({
        taskName: '京东微应用改规格图',
        taskDescription: 'null\n\n测试范围：规格图',
        explicitScope: undefined,
        testMode: undefined,
    });

    assert.equal(intent.scope, '规格图');
    assert.ok(!intent.scope.includes('null'));
}

function testFocusedPromptUsesScopeSpecificInstructions() {
    const prompt = buildHermesBrowserTestPrompt({
        targetUrl: 'https://example.test/batch-update-spec-img',
        cookie: undefined,
        scope: '规格图',
        testMode: 'focused',
        reportDir: '/tmp/hermes-report',
    });

    assert.match(prompt, /规格图专项验证/);
    assert.match(prompt, /上传/);
    assert.match(prompt, /预览/);
    assert.match(prompt, /删除/);
    assert.match(prompt, /修改记录/);
    assert.doesNotMatch(prompt, /本次为页面端触发的冒烟验证/);
    assert.doesNotMatch(prompt, /冒烟检查\|首页导航/);
}

function testSmokePromptStillBounded() {
    const prompt = buildHermesBrowserTestPrompt({
        targetUrl: 'https://example.test',
        cookie: undefined,
        scope: '全站',
        testMode: 'smoke',
        reportDir: '/tmp/hermes-report',
    });

    assert.match(prompt, /冒烟检查/);
    assert.match(prompt, /最多执行 4 个工具步骤/);
}

const tests = [
    testResolveFocusedScopeFromDescription,
    testEmptyTaskDescriptionDoesNotBecomeNullScope,
    testFocusedPromptUsesScopeSpecificInstructions,
    testSmokePromptStillBounded,
];

for (const test of tests) {
    test();
}

console.log(`hermes-browser-runner tests passed: ${tests.length}`);
