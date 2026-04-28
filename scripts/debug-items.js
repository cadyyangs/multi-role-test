const https = require('https');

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
    conditions: [],
    mode: 1,
    date_range: {
      begin: Math.floor(new Date('2026-01-01').getTime() / 1000),
      end: Math.floor(new Date('2026-12-31').getTime() / 1000)
    }
  },
  pi: 0,
  ps: 5
};

const req = https.request(options, (res) => {
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    try {
      const result = JSON.parse(data);
      if (result.data && result.data.value) {
        console.log('✅ Got', result.data.value.length, 'items\n');
        console.log('First item structure:');
        const item = result.data.value[0];
        console.log(JSON.stringify(item, null, 2).substring(0, 3000));
        
        console.log('\n\n📋 Key fields:');
        console.log('  type:', item.type);
        console.log('  wentileixing:', item.wentileixing);
        console.log('  wentilaiyuan:', item.wentilaiyuan);
        console.log('  priority:', item.priority);
        console.log('  state:', item.state);
        console.log('  state_id:', item.state_id);
        console.log('  tags:', item.tags);
        console.log('  is_new_intro:', item.is_new_intro);
        console.log('  created_at:', item.created_at, '=>', new Date(item.created_at * 1000).toISOString());
      }
    } catch (e) {
      console.log('Error:', e.message);
    }
  });
});

req.on('error', (e) => console.error('Error:', e.message));
req.write(JSON.stringify(body));
req.end();
