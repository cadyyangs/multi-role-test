// 使用 undici 直接请求钉钉文档
const { fetch } = require('undici');

const cookie = process.env.DINGTALK_DOC_COOKIE || '';
if (!cookie) {
  console.error('⚠️ 错误: 缺少环境变量 DINGTALK_DOC_COOKIE。请配置 .env.local');
  process.exit(1);
}

async function fetchDoc() {
  // 尝试获取钉钉文档内容
  const docUrl = 'https://alidocs.dingtalk.com/i/nodes/ROGpvEna5YQWmzQ2340YV4ykmK3zoB27?cid=3690968%3A176735081';
  
  try {
    const response = await fetch(docUrl, {
      method: 'GET',
      headers: {
        'Cookie': cookie,
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      }
    });
    
    const html = await response.text();
    console.log('Status:', response.status);
    console.log('Content length:', html.length);
    
    // 检查是否需要登录
    if (html.includes('login') || html.includes('登录') || response.status === 302) {
      console.log('\n需要登录或重定向');
      console.log('响应头:', Object.fromEntries(response.headers));
    } else {
      // 尝试提取内容
      console.log('\n前2000字符:');
      console.log(html.substring(0, 2000));
    }
  } catch (e) {
    console.error('Error:', e.message);
  }
}

fetchDoc();
