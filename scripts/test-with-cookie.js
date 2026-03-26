#!/usr/bin/env node
/**
 * 使用 RTF 文档中的 Cookie 测试 PingCode API
 */

const https = require('https');

// 从 RTF 文档获取的完整 Cookie
const fullCookie = 'user_device_id=4c0308bdc5af42c3bddb22a27010827e; mustang-pdd-item-feisu=A0SviXGQ3xthRHBEsfWnuOJluTy9FcXGa03Y5zsS; mustang-channels-wechatshop=di9C7q5XRGeccstRGEnnwpV2jrzG1BVrPnkL4L5Q; mustang-pdd-design=3do5WR0HJxukIuqHy08bqneaPYigTQJNIYuYw245; _ga=GA1.1.688100579.1769586057; fd_id=d0c0e38dd33cf3bd85dd6f572c7d8d4e; fd_id_timestamp=1769586060329; utm_intent_tag=W3sidGFnIjoyOTA0MSwiY29kZSI6IiIsInR5cGUiOjZ9XQ==; gray-user.prod=1; wt_aid=61aaaf11-5624-4e7a-95b8-11901bedf938; s-64268bff92c8483900d9f363=8f8a7ef57fe749d5b4d57068eb9cb020; d-aid=cc12ea52-d1f7-466a-b0bd-529d041ce6c8; _ga_GNS4BGH70N=GS2.1.s1771921080$o4$g0$t1771921080$j60$l0$h0; refresh_token=e2de7b6f9fa48b5beeab6792be1005b2e20d8aca4e230b5b00268c2406898e15ec760fa80417fd8174dba5ad232adc93d4515e94e30142cfa122121d264102e0; utm_data=eyJ0eXBlIjoiYmRxZCIsImVudGVyIjoib3Blbi1wbGF0Zm9ybSIsImZyb20iOiJQUUtHRFg0NTg2MzEifQ==; user_device_id_timestamp=1773988511491; _clck=fsfeh1%5E2%5Eg4i%5E0%5E2219; token.prod=eyJhY2Nlc3NfdG9rZW4iOiJleUowZVhBaU9pSnFkM1FpTENKaGJHY2lPaUpJVXpJMU5pSjkuZXlKcGMzTWlPaUoxYlhNaUxDSnpkV0lpT2pReU5EWTJNVGc0T1N3aVlYVmtJam9pWjJGdlpHbHVaM2dpTENKbGVIQWlPakUzTnpRd056UTVNalFzSW5WamFXUWlPaUk1TURFek1ETXdORGMxTXpReU1qZzFPVEF6SWl3aWFuUnBJam9pTVhGMmNuZHZaMnRxTnlJc0ltaGlYMmxrSWpvaU5Ua3dPREl4TlRReEluMC5GVXl1Q2tzOFZDUHhQOXNVLXB1Slo3UzlxdUJHSlgzSmRhOGxzNkg5aUZRIiwiYWNjZXNzX3Rva2VuX2V4cGlyZXNfYXQiOiIyMDI2LTAzLTIxVDA2OjM1OjI0LjAwMFoiLCJhY2Nlc3NfdG9rZW5fbGlmZV90aW1lIjo4NjQwMCwicmVmcmVzaF90b2tlbiI6ImFQMFFIMk5UQmlfSWdIalVnd2dxSFEiLCJyZWZyZXNoX3Rva2VuX2V4cGlyZXNfYXQiOiIyMDI2LTA0LTE5VDA2OjM1OjI0LjczOFoiLCJyZWZyZXNoX3Rva2VuX2xpZmVfdGltZSI6MjU5MjAwMCwibWVyZ2VkIjp0cnVlLCJ0aW1lc3RhbXAiOjE3NzM5ODg1MjQ5NzV9; token.org_id.prod=8025339727849874493; product_type.prod=INDIVIDUAL_PROFESSIONAL_INDIVIDUAL; x-product-type=INDIVIDUAL_PROFESSIONAL_INDIVIDUAL; ab_test_id=622aa6863e437410a630ac0100577141; has_org.prod=1; _ga_6SBTJTPZ49=GS2.1.s1773988511$o1$g1$t1773988700$j60$l0$h2022053618';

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
