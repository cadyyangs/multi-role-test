#!/usr/bin/env node
/**
 * 获取 Insight 报表详细数据
 */

const https = require('https');

const fullCookie = process.env.PINGCODE_COOKIE || '';

const options = {
  hostname: 'pingcode.intra.gaoding.com',
  path: '/api/insight/views/64ae2492205ec4b3a221dac4/reports?t=' + Date.now(),
  method: 'GET',
  headers: {
    'Accept': 'application/json, text/plain, */*',
    'Cookie': fullCookie
  }
};

console.log('🔍 Fetching Insight Report Data...\n');

const req = https.request(options, (res) => {
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    try {
      const result = JSON.parse(data);
      if (result.data) {
        console.log('✅ Got data');
        console.log('\nData structure:');
        
        // 打印关键指标
        if (result.data.indicators) {
          console.log('\n📊 Indicators:');
          result.data.indicators.forEach(ind => {
            console.log(`  - ${ind.name}: ${ind.value} (${ind.trend || 'N/A'})`);
          });
        }
        
        // 打印数据结构概览
        console.log('\n📁 Top-level keys:', Object.keys(result.data));
        
        // 打印完整数据结构（前 3000 字符）
        console.log('\n📄 Full structure (preview):');
        console.log(JSON.stringify(result.data, null, 2).substring(0, 3000));
      } else {
        console.log('❌ No data field');
        console.log('Response:', JSON.stringify(result).substring(0, 1000));
      }
    } catch (e) {
      console.log('❌ Parse error:', e.message);
      console.log('Data:', data.substring(0, 1000));
    }
  });
});

req.on('error', (e) => console.error('Error:', e.message));
req.end();
