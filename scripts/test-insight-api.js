#!/usr/bin/env node
/**
 * 测试 PingCode Insight 仪表盘 API
 */

const https = require('https');

// 从 RTF 文档获取的完整 Cookie
const fullCookie = process.env.PINGCODE_COOKIE || '';

const options = {
  hostname: 'pingcode.intra.gaoding.com',
  path: '/api/insight/views/HLG/dashboards/0rclt9EX',
  method: 'GET',
  headers: {
    'Accept': 'application/json, text/plain, */*',
    'Cookie': fullCookie
  }
};

console.log('🔍 Testing PingCode Insight Dashboard API...\n');

const req = https.request(options, (res) => {
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    console.log('Status:', res.statusCode);
    try {
      const result = JSON.parse(data);
      console.log('Response keys:', Object.keys(result));
      console.log('\nData structure:');
      console.log(JSON.stringify(result, null, 2).substring(0, 2000));
    } catch (e) {
      console.log('Parse error:', e.message);
      console.log('Data:', data.substring(0, 1000));
    }
  });
});

req.on('error', (e) => console.error('Error:', e.message));
req.end();
