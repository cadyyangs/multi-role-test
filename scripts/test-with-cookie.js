#!/usr/bin/env node
/**
 * 使用 RTF 文档中的 Cookie 测试 PingCode API
 */

const https = require('https');

// 从 RTF 文档获取的完整 Cookie
const fullCookie = process.env.PINGCODE_COOKIE || '';

const options = {
  hostname: 'pingcode.intra.gaoding.com',
  path: '/api/agile/projects/643541adddba7cfcfadc01ca/defect/views/652692c1a5244157b8845e2f/content',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Cookie': fullCookie
  }
};

const body = {
  addon_setting_id: '643541adddba7cfcfadc01ce',
  criteria: {
    search: { keywords: '', scopes: ['identifier', 'title'] },
    condition_logic: 1,
    sort_by: 'created_at',
    sort_direction: -1,
    conditions: [],  // 不过滤问题类型
    mode: 1,
    pql: '',
    pql_snapshot: {},
    group_by: '',
    show_type: 2,
    sort_type: -1,
    date_range: {
      begin: Math.floor(new Date('2025-01-01').getTime() / 1000),
      end: Math.floor(new Date('2026-12-31').getTime() / 1000)
    }
  },
  pi: 0,
  ps: 10
};

console.log('🔍 Testing PingCode API with Cookie...\n');

const req = https.request(options, (res) => {
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    console.log('Status:', res.statusCode);
    try {
      const result = JSON.parse(data);
      if (result.data && result.data.value) {
        console.log('✅ Got', result.data.value.length, 'items');
        if (result.data.value.length > 0) {
          console.log('\nFirst 3 items:');
          result.data.value.slice(0, 3).forEach((item, i) => {
            console.log(`  [${i+1}] ${item.title}`);
            console.log(`      State: ${item.state?.name || 'N/A'}`);
            console.log(`      Created: ${new Date(item.created_at * 1000).toISOString()}`);
          });
        }
      } else {
        console.log('Response:', JSON.stringify(result).substring(0, 500));
      }
    } catch (e) {
      console.log('Parse error:', e.message);
      console.log('Data:', data.substring(0, 300));
    }
  });
});

req.on('error', (e) => console.error('Error:', e.message));
req.write(JSON.stringify(body));
req.end();
