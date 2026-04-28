const cookie = process.env.DINGTALK_DOC_COOKIE || '';
if (!cookie) {
  console.error('⚠️ 错误: 缺少环境变量 DINGTALK_DOC_COOKIE。请配置 .env.local');
  process.exit(1);
}

async function importRules() {
  const response = await fetch('http://localhost:3000/api/rules/import-dingtalk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: process.env.DINGTALK_DOC_IMPORT_URL || 'https://alidocs.dingtalk.com/i/nodes/ROGpvEna5YQWmzQ2340YV4ykmK3zoB27?cid=3690968%3A176735081',
      cookie,
      direction: 'import'
    })
  });
  
  const result = await response.json();
  console.log(JSON.stringify(result, null, 2));
}

importRules();
