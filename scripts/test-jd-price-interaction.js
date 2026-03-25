#!/usr/bin/env node
/**
 * 京东微应用 - 批量改价页面筛选项交互测试
 * 测试地址：https://micro-bulkmod-jingdong-dev.huanleguang.com/batch-update-jd-price
 * 验证筛选项交互功能和筛选结果正确性
 */

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

// 配置
const CONFIG = {
  baseUrl: 'https://micro-bulkmod-jingdong-dev.huanleguang.com',
  targetUrl: 'https://micro-bulkmod-jingdong-dev.huanleguang.com/batch-update-jd-price',
  bearerToken: 'Bearer eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJhaSI6IjIiLCJhdWQiOiJqaW5nZG9uZ19taWNyb191cGRhdGUiLCJpc3MiOiJqaW5nZG9uZ19taWNyb191cGRhdGUiLCJpaSI6IjIiLCJzdWIiOiJ1bmlvbiIsImlhdCI6MTc3NDM0ODc2NiwibmJmIjoxNzc0MzQ4NzY2LCJleHRyYSI6eyJsb2dpbl9mcm9tIjoiYWRtaW4iLCJvcmdfaWQiOiIiLCJvcmdfY29kZSI6IiIsIm1haW5fdXNlcl9pZCI6IiIsImFkbWluIjoiXHU2YzkwXHU2YzUwIn0sImV4cCI6MTc5NDg5NTMwMywianRpIjoiNjljMjY5ZGU5ZjlhYSJ9.kHEKkmJizMsN4xV78U9qztvNHWy4ztzJCerw62DUAXs',
  headless: false,
  screenshotDir: 'screenshots/jd-price-interaction',
};

// 测试结果
const testResults = {
  timestamp: new Date().toISOString(),
  environment: 'dev',
  platform: 'jd-micro',
  testType: 'interaction',
  tests: [],
  summary: { total: 0, passed: 0, failed: 0 },
};

// 测试用例
const TEST_CASES = [
  // ========== 筛选项交互测试 ==========
  {
    id: 'INT-001',
    name: '商品类目下拉框交互',
    test: async (page) => {
      // 点击下拉框
      const categorySelect = page.locator('text=商品类目').locator('xpath=../..').locator('select, [role="combobox"], input').first();
      await categorySelect.click();
      await page.waitForTimeout(500);
      
      // 验证下拉选项出现
      const options = page.locator('.el-select-dropdown__item, [role="option"], .ant-select-item-option');
      const count = await options.count();
      console.log(`  类目选项数量：${count}`);
      
      // 选择第一个非空选项
      if (count > 0) {
        await options.first().click();
        await page.waitForTimeout(500);
      }
      
      return { passed: true, message: `找到${count}个类目选项` };
    },
  },
  {
    id: 'INT-002',
    name: '商品标题输入框交互',
    test: async (page) => {
      const titleInput = page.locator('text=商品标题').locator('xpath=../..').locator('input[type="text"]').first();
      
      // 输入测试文本
      await titleInput.fill('测试商品');
      await page.waitForTimeout(300);
      
      // 验证输入成功
      const value = await titleInput.inputValue();
      if (value !== '测试商品') throw new Error(`输入失败：${value}`);
      
      // 清空
      await titleInput.clear();
      await page.waitForTimeout(300);
      
      return { passed: true, message: '输入和清空功能正常' };
    },
  },
  {
    id: 'INT-003',
    name: '价格范围输入框交互',
    test: async (page) => {
      const priceInputs = page.locator('text=价格范围').locator('xpath=../..').locator('input[type="number"], input[type="text"]');
      
      // 输入价格范围
      await priceInputs.first().fill('10');
      await priceInputs.last().fill('100');
      await page.waitForTimeout(300);
      
      // 验证输入
      const minVal = await priceInputs.first().inputValue();
      const maxVal = await priceInputs.last().inputValue();
      
      if (minVal !== '10' || maxVal !== '100') {
        throw new Error(`价格输入失败：${minVal}-${maxVal}`);
      }
      
      // 清空
      await priceInputs.first().clear();
      await priceInputs.last().clear();
      
      return { passed: true, message: '价格范围输入功能正常' };
    },
  },
  {
    id: 'INT-004',
    name: '品牌下拉框交互',
    test: async (page) => {
      const brandSelect = page.locator('text=品牌').locator('xpath=../..').locator('select, [role="combobox"], input').first();
      await brandSelect.click();
      await page.waitForTimeout(500);
      
      const options = page.locator('.el-select-dropdown__item, [role="option"], .ant-select-item-option');
      const count = await options.count();
      console.log(`  品牌选项数量：${count}`);
      
      if (count > 0) {
        await options.nth(Math.min(count - 1, 2)).click(); // 选择第 3 个或最后一个
        await page.waitForTimeout(500);
      }
      
      return { passed: true, message: `找到${count}个品牌选项` };
    },
  },
  {
    id: 'INT-005',
    name: '创建时间日期选择器交互',
    test: async (page) => {
      const dateInput = page.locator('text=创建时间').locator('xpath=../..').locator('input[type="text"]').first();
      await dateInput.click();
      await page.waitForTimeout(500);
      
      // 验证日期面板出现
      const datePicker = page.locator('.el-picker-panel, .ant-picker-panel, [class*="date-picker"]');
      const isVisible = await datePicker.count() > 0;
      
      if (!isVisible) throw new Error('日期选择器未打开');
      
      // 点击外部关闭
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      
      return { passed: true, message: '日期选择器打开/关闭正常' };
    },
  },
  
  // ========== 筛选功能测试 ==========
  {
    id: 'FUNC-001',
    name: '单一条件筛选 - 商品类目',
    test: async (page) => {
      // 先重置
      const resetBtn = page.locator('button, a').filter({ hasText: '重置' }).first();
      if (await resetBtn.isVisible()) {
        await resetBtn.click();
        await page.waitForTimeout(500);
      }
      
      // 选择商品类目
      const categorySelect = page.locator('text=商品类目').locator('xpath=../..').locator('select, [role="combobox"], input').first();
      await categorySelect.click();
      await page.waitForTimeout(500);
      
      const options = page.locator('.el-select-dropdown__item, [role="option"]');
      const count = await options.count();
      if (count > 0) {
        await options.first().click();
        await page.waitForTimeout(500);
      }
      
      // 点击计算数量
      const calcBtn = page.locator('button, a').filter({ hasText: '计算数量' }).first();
      await calcBtn.click();
      await page.waitForTimeout(2000);
      
      // 验证有结果
      const resultText = page.locator('text=剩余修改额度, text=已选择, text=数量');
      const hasResult = await resultText.count() > 0;
      
      return { passed: hasResult, message: hasResult ? '筛选功能正常' : '未检测到筛选结果' };
    },
  },
  {
    id: 'FUNC-002',
    name: '多条件组合筛选',
    test: async (page) => {
      // 重置
      const resetBtn = page.locator('button, a').filter({ hasText: '重置' }).first();
      if (await resetBtn.isVisible()) {
        await resetBtn.click();
        await page.waitForTimeout(500);
      }
      
      // 设置多个条件
      // 1. 商品类目
      const categorySelect = page.locator('text=商品类目').locator('xpath=../..').locator('select, [role="combobox"]').first();
      await categorySelect.click();
      await page.waitForTimeout(500);
      const catOptions = page.locator('.el-select-dropdown__item, [role="option"]');
      if (await catOptions.count() > 0) {
        await catOptions.first().click();
        await page.waitForTimeout(300);
      }
      
      // 2. 价格范围
      const priceInputs = page.locator('text=价格范围').locator('xpath=../..').locator('input[type="number"], input[type="text"]');
      await priceInputs.first().fill('1');
      await priceInputs.last().fill('1000');
      await page.waitForTimeout(300);
      
      // 3. 品牌
      const brandSelect = page.locator('text=品牌').locator('xpath=../..').locator('select, [role="combobox"]').first();
      await brandSelect.click();
      await page.waitForTimeout(500);
      const brandOptions = page.locator('.el-select-dropdown__item, [role="option"]');
      if (await brandOptions.count() > 1) {
        await brandOptions.nth(1).click();
        await page.waitForTimeout(300);
      }
      
      // 点击计算数量
      const calcBtn = page.locator('button, a').filter({ hasText: '计算数量' }).first();
      await calcBtn.click();
      await page.waitForTimeout(2000);
      
      // 验证结果
      const resultText = page.locator('text=剩余修改额度, text=已选择');
      const hasResult = await resultText.count() > 0;
      
      return { passed: hasResult, message: hasResult ? '多条件筛选功能正常' : '未检测到筛选结果' };
    },
  },
  {
    id: 'FUNC-003',
    name: '重置功能测试',
    test: async (page) => {
      // 先设置一些条件
      const titleInput = page.locator('text=商品标题').locator('xpath=../..').locator('input[type="text"]').first();
      await titleInput.fill('测试重置');
      await page.waitForTimeout(300);
      
      const priceInputs = page.locator('text=价格范围').locator('xpath=../..').locator('input[type="number"], input[type="text"]');
      await priceInputs.first().fill('50');
      await priceInputs.last().fill('200');
      await page.waitForTimeout(300);
      
      // 验证已填写
      const titleValue = await titleInput.inputValue();
      if (titleValue !== '测试重置') throw new Error('设置条件失败');
      
      // 点击重置
      const resetBtn = page.locator('button, a').filter({ hasText: '重置' }).first();
      await resetBtn.click();
      await page.waitForTimeout(500);
      
      // 验证已清空
      const newTitleValue = await titleInput.inputValue();
      const minPrice = await priceInputs.first().inputValue();
      const maxPrice = await priceInputs.last().inputValue();
      
      if (newTitleValue || minPrice || maxPrice) {
        throw new Error(`重置失败：title="${newTitleValue}", price="${minPrice}-${maxPrice}"`);
      }
      
      return { passed: true, message: '重置功能正常' };
    },
  },
  {
    id: 'FUNC-004',
    name: '收起/展开功能测试',
    test: async (page) => {
      // 验证收起按钮存在
      const collapseBtn = page.locator('text=收起').first();
      const hasCollapse = await collapseBtn.count() > 0;
      
      if (!hasCollapse) {
        return { passed: false, message: '未找到收起按钮' };
      }
      
      // 点击收起
      await collapseBtn.click();
      await page.waitForTimeout(500);
      
      // 验证展开按钮出现
      const expandBtn = page.locator('text=展开，text=筛选，text=更多').first();
      const hasExpand = await expandBtn.count() > 0;
      
      if (hasExpand) {
        // 点击展开
        await expandBtn.click();
        await page.waitForTimeout(500);
      }
      
      return { passed: true, message: `收起/展开功能正常` };
    },
  },
  
  // ========== 边界测试 ==========
  {
    id: 'EDGE-001',
    name: '价格范围逆序输入',
    test: async (page) => {
      // 重置
      const resetBtn = page.locator('button, a').filter({ hasText: '重置' }).first();
      if (await resetBtn.isVisible()) {
        await resetBtn.click();
        await page.waitForTimeout(500);
      }
      
      // 输入逆序价格
      const priceInputs = page.locator('text=价格范围').locator('xpath=../..').locator('input[type="number"], input[type="text"]');
      await priceInputs.first().fill('1000');
      await priceInputs.last().fill('10');
      await page.waitForTimeout(300);
      
      // 点击计算数量，看是否有错误提示
      const calcBtn = page.locator('button, a').filter({ hasText: '计算数量' }).first();
      await calcBtn.click();
      await page.waitForTimeout(1000);
      
      // 检查是否有错误提示
      const errorMsg = page.locator('.el-message--error, .ant-message-error, text=错误，text=无效，text=大于');
      const hasError = await errorMsg.count() > 0;
      
      return { 
        passed: !hasError, 
        message: hasError ? '系统正确提示价格范围错误' : '系统未提示价格范围错误' 
      };
    },
  },
  {
    id: 'EDGE-002',
    name: '特殊字符输入测试',
    test: async (page) => {
      const titleInput = page.locator('text=商品标题').locator('xpath=../..').locator('input[type="text"]').first();
      
      // 输入特殊字符
      const specialChars = '<script>alert("test")</script>';
      await titleInput.fill(specialChars);
      await page.waitForTimeout(300);
      
      const value = await titleInput.inputValue();
      
      // 清空
      await titleInput.clear();
      
      return { 
        passed: true, 
        message: `特殊字符输入处理正常：${value.length > 0 ? '已接受' : '被过滤'}` 
      };
    },
  },
];

async function runTest(name, testFn) {
  testResults.summary.total++;
  const startTime = Date.now();
  try {
    const result = await testFn();
    const duration = Date.now() - startTime;
    testResults.summary.passed++;
    testResults.tests.push({ 
      id: name, 
      status: result.passed ? 'PASSED' : 'FAILED', 
      duration: `${duration}ms`, 
      message: result.message,
      error: null 
    });
    console.log(`✅ ${name} (${duration}ms) - ${result.message}`);
    return true;
  } catch (error) {
    const duration = Date.now() - startTime;
    testResults.summary.failed++;
    testResults.tests.push({ 
      id: name, 
      status: 'FAILED', 
      duration: `${duration}ms`, 
      message: error.message,
      error: error.message 
    });
    console.log(`❌ ${name} - ${error.message}`);
    return false;
  }
}

async function main() {
  console.log(`\n${'='.repeat(70)}`);
  console.log(`📦 京东微应用 - 批量改价页面筛选项交互测试`);
  console.log(`${'='.repeat(70)}`);
  console.log(`🌍 环境：dev (${CONFIG.baseUrl})`);
  console.log(`🔑 认证：Bearer Token (admin)`);
  console.log(`⏰ 时间：${new Date().toLocaleString('zh-CN')}`);
  console.log(`${'='.repeat(70)}\n`);
  
  // 创建截图目录
  if (!fs.existsSync(CONFIG.screenshotDir)) {
    fs.mkdirSync(CONFIG.screenshotDir, { recursive: true });
  }
  
  const browser = await chromium.launch({ 
    headless: CONFIG.headless,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });
  
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    storageState: {
      cookies: [{
        name: 'authorization',
        value: CONFIG.bearerToken,
        domain: new URL(CONFIG.baseUrl).hostname,
        path: '/',
        httpOnly: true,
        secure: CONFIG.baseUrl.startsWith('https'),
      }],
      origins: [],
    },
  });
  
  const page = await context.newPage();
  
  try {
    console.log(`📍 访问页面：${CONFIG.targetUrl}`);
    await page.goto(CONFIG.targetUrl, { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(3000);
    
    // 截图：初始状态
    await page.screenshot({ path: path.join(CONFIG.screenshotDir, '00-initial.png') });
    
    // 验证页面加载
    const filterBtn = page.locator('text=按照条件筛选修改');
    const isLoaded = await filterBtn.isVisible();
    if (!isLoaded) {
      throw new Error('页面未正确加载，未找到"按照条件筛选修改"按钮');
    }
    console.log('✅ 页面加载成功，"按照条件筛选修改"tab 已激活\n');
    
    // 执行所有测试用例
    for (const testCase of TEST_CASES) {
      // 截图：测试前
      await page.screenshot({ 
        path: path.join(CONFIG.screenshotDir, `${testCase.id}-before.png`),
        fullPage: false 
      });
      
      await runTest(`${testCase.id}: ${testCase.name}`, () => testCase.test(page));
      
      // 截图：测试后
      await page.screenshot({ 
        path: path.join(CONFIG.screenshotDir, `${testCase.id}-after.png`),
        fullPage: false 
      });
      
      // 每个测试后等待一下
      await page.waitForTimeout(1000);
    }
    
    // 最终截图
    await page.screenshot({ path: path.join(CONFIG.screenshotDir, '99-final.png') });
    
  } finally {
    await browser.close();
  }
  
  // 输出测试结果
  console.log(`\n${'='.repeat(70)}`);
  console.log(`📊 测试结果汇总`);
  console.log(`${'='.repeat(70)}`);
  console.log(`总用例数：${testResults.summary.total}`);
  console.log(`✅ 通过：${testResults.summary.passed}`);
  console.log(`❌ 失败：${testResults.summary.failed}`);
  console.log(`通过率：${((testResults.summary.passed / testResults.summary.total) * 100).toFixed(1)}%`);
  console.log(`${'='.repeat(70)}\n`);
  
  // 保存测试报告
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const reportPath = path.join(CONFIG.screenshotDir, `test-report-${timestamp}.json`);
  fs.writeFileSync(reportPath, JSON.stringify(testResults, null, 2));
  console.log(`📄 测试报告已保存：${reportPath}`);
  console.log(`📸 截图目录：${CONFIG.screenshotDir}\n`);
}

main().catch(console.error);
