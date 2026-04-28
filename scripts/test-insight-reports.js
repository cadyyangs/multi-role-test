#!/usr/bin/env node
/**
 * 测试 PingCode Insight Reports API
 */

const https = require('https');

const fullCookie = process.env.PINGCODE_COOKIE || '';

// 尝试不同的 API 路径
const paths = [
  '/api/insight/views/HLG/reports',
  '/api/insight/views/64ae2492205ec4b3a221dac4/reports',
  '/api/insight/dashboards/0rclt9EX/data',
];

async function testPath(path) {
  return new Promise((resolve) => {
    const options = {
      hostname: 'pingcode.intra.gaoding.com',
      path: path + '?t=' + Date.now(),
      method: 'GET',
      headers: {
        'Accept': 'application/json, text/plain, */*',
        'Cookie': fullCookie
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const result = JSON.parse(data);
          console.log(`\n✅ ${path}`);
          console.log('   Status:', res.statusCode);
          console.log('   Keys:', Object.keys(result).slice(0, 10));
          resolve({ path, success: true, data: result });
        } catch (e) {
          console.log(`\n❌ ${path}`);
          console.log('   Status:', res.statusCode);
          resolve({ path, success: false, error: data.substring(0, 200) });
        }
      });
    });

    req.on('error', (e) => {
      console.log(`\n❌ ${path} - Error:`, e.message);
      resolve({ path, success: false, error: e.message });
    });
    req.end();
  });
}

async function main() {
  console.log('🔍 Testing PingCode Insight API paths...\n');
  for (const path of paths) {
    await testPath(path);
  }
}

main();
