#!/usr/bin/env node
/**
 * PingCode API 详细诊断
 */

const https = require('https');

const CONFIG = {
  hostname: 'pingcode.intra.gaoding.com',
  projectId: '643541adddba7cfcfadc01ca',
  viewId: '652692c1a5244157b8845e2f',
  addonSettingId: '643541adddba7cfcfadc01ce',
  // 从 RTF 文档中获取的 token
  token: 'eyJhY2Nlc3NfdG9rZW4iOiJleUowZVhBaU9pSnFkM1FpTENKaGJHY2lPaUpJVXpJMU5pSjkuZXlKcGMzTWlPaUoxYlhNaUxDSnpkV0lpT2pReU5EWTJNVGc0T1N3aVlYVmtJam9pWjJGdlpHbHVaM2dpTENKbGVIQWlPakUzTnpRd056UTVNalFzSW5WamFXUWlPaUk1TURFek1ETXdORGMxTXpReU1qZzFPVEF6SWl3aWFuUnBJam9pTVhGMmNuZHZaMnRxTnlJc0ltaGlYMmxrSWpvaU5Ua3dPREl4TlRReEluMC5GVXl1Q2tzOFZDUHhQOXNVLXB1Slo3UzlxdUJHSlgzSmRhOGxzNkg5aUZRIiwiYWNjZXNzX3Rva2VuX2V4cGlyZXNfYXQiOiIyMDI2LTAzLTIxVDA2OjM1OjI0LjAwMFoiLCJhY2Nlc3NfdG9rZW5fbGlmZV90aW1lIjo4NjQwMCwicmVmcmVzaF90b2tlbiI6ImFQMFFIMk5UQmlfSWdIalVnd2dxSFEiLCJyZWZyZXNoX3Rva2VuX2V4cGlyZXNfYXQiOiIyMDI2LTA0LTE5VDA2OjM1OjI0LjczOFoiLCJyZWZyZXNoX3Rva2VuX2xpZmVfdGltZSI6MjU5MjAwMCwibWVyZ2VkIjp0cnVlLCJ0aW1lc3RhbXAiOjE3NzM5ODg1MjQ5NzV9'
};

function makeRequest(path, body) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: CONFIG.hostname,
      path: path,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${CONFIG.token}`,
        'Accept': 'application/json, text/plain, */*'
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(data) });
        } catch {
          resolve({ status: res.statusCode, data: data.substring(0, 500) });
        }
      });
    });

    req.on('error', reject);
    req.write(JSON.stringify(body));
    req.end();
  });
}

async function diagnose() {
  console.log('🔍 PingCode API 详细诊断\n');
  console.log('='.repeat(70));

  // 测试 1: 不带日期范围
  console.log('\n1️⃣  测试：不带日期范围查询');
  const criteria1 = {
    search: { keywords: '', scopes: ['identifier', 'title'] },
    condition_logic: 1,
    sort_by: 'created_at',
    sort_direction: -1,
    conditions: [],
    mode: 1,
    pql: '',
    pql_snapshot: {},
    group_by: '',
    show_type: 2,
    sort_type: -1
  };

  const result1 = await makeRequest(`/api/agile/projects/${CONFIG.projectId}/defect/views/${CONFIG.viewId}/content`, {
    addon_setting_id: CONFIG.addonSettingId,
    criteria: criteria1,
    pi: 0,
    ps: 10
  });

  console.log(`   状态码：${result1.status}`);
  if (result1.status === 200 && result1.data.data) {
    const count = result1.data.data.value?.length || 0;
    console.log(`   ✅ 获取到 ${count} 条数据`);
    if (count > 0) {
      console.log('   示例:', result1.data.data.value[0].title);
    }
  } else {
    console.log('   ❌ 失败:', JSON.stringify(result1.data).substring(0, 200));
  }

  // 测试 2: 带日期范围 (2025 年)
  console.log('\n2️⃣  测试：带 2025 年日期范围');
  const criteria2 = {
    ...criteria1,
    date_range: {
      begin: Math.floor(new Date('2025-01-01').getTime() / 1000),
      end: Math.floor(new Date('2025-12-31').getTime() / 1000)
    }
  };

  const result2 = await makeRequest(`/api/agile/projects/${CONFIG.projectId}/defect/views/${CONFIG.viewId}/content`, {
    addon_setting_id: CONFIG.addonSettingId,
    criteria: criteria2,
    pi: 0,
    ps: 10
  });

  console.log(`   状态码：${result2.status}`);
  if (result2.status === 200 && result2.data.data) {
    const count = result2.data.data.value?.length || 0;
    console.log(`   ✅ 获取到 ${count} 条数据`);
    if (count > 0) {
      console.log('   示例:', result2.data.data.value[0].title);
    }
  } else {
    console.log('   ❌ 失败:', JSON.stringify(result2.data).substring(0, 200));
  }

  // 测试 3: 带日期范围 (2026 年)
  console.log('\n3️⃣  测试：带 2026 年日期范围');
  const criteria3 = {
    ...criteria1,
    date_range: {
      begin: Math.floor(new Date('2026-01-01').getTime() / 1000),
      end: Math.floor(new Date('2026-12-31').getTime() / 1000)
    }
  };

  const result3 = await makeRequest(`/api/agile/projects/${CONFIG.projectId}/defect/views/${CONFIG.viewId}/content`, {
    addon_setting_id: CONFIG.addonSettingId,
    criteria: criteria3,
    pi: 0,
    ps: 10
  });

  console.log(`   状态码：${result3.status}`);
  if (result3.status === 200 && result3.data.data) {
    const count = result3.data.data.value?.length || 0;
    console.log(`   ✅ 获取到 ${count} 条数据`);
    if (count > 0) {
      console.log('   示例:', result3.data.data.value[0].title);
    }
  } else {
    console.log('   ❌ 失败:', JSON.stringify(result3.data).substring(0, 200));
  }

  console.log('\n' + '='.repeat(70));
}

diagnose().catch(console.error);
