#!/usr/bin/env node
/**
 * 获取 Insight 指标数据
 */

const https = require('https');

const fullCookie = process.env.PINGCODE_COOKIE || '';

// 获取报表配置
const options = {
  hostname: 'pingcode.intra.gaoding.com',
  path: '/api/insight/views/64ae2492205ec4b3a221dac4/reports?t=' + Date.now(),
  method: 'GET',
  headers: {
    'Accept': 'application/json, text/plain, */*',
    'Cookie': fullCookie
  }
};

console.log('📊 Fetching Insight Metrics Configuration...\n');

const req = https.request(options, (res) => {
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    try {
      const result = JSON.parse(data);
      if (result.data && result.data.value) {
        const charts = result.data.value;
        
        console.log(`Found ${charts.length} charts\n`);
        
        // 筛选关键指标图表
        const keyMetrics = charts.filter(c => {
          const name = c.name || '';
          return name.includes('有效反馈') || 
                 name.includes('线上问题') || 
                 name.includes('修复率') ||
                 name.includes('代码缺陷') ||
                 name.includes('新引入') ||
                 name.includes('P1') ||
                 name.includes('回滚') ||
                 name.includes('资损');
        });
        
        console.log('🎯 Key Metrics Charts:');
        keyMetrics.forEach((chart, i) => {
          console.log(`\n${i+1}. ${chart.name}`);
          console.log(`   ID: ${chart._id}`);
          console.log(`   Type: ${chart.chart_type}`);
          console.log(`   Dataset: ${chart.dataset}`);
          
          if (chart.origin_data_filter) {
            console.log(`   Filters: ${chart.origin_data_filter.length} conditions`);
            chart.origin_data_filter.forEach(f => {
              console.log(`     - ${f.key}: operation=${f.operation}, value=${JSON.stringify(f.value)}`);
            });
          }
        });
        
        console.log('\n\n📋 All Chart Names:');
        charts.forEach((c, i) => {
          console.log(`${i+1}. ${c.name} (type: ${c.chart_type})`);
        });
      }
    } catch (e) {
      console.log('Error:', e.message);
    }
  });
});

req.on('error', (e) => console.error('Request error:', e.message));
req.end();
