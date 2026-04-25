// 使用 undici 直接请求钉钉文档
const { fetch } = require('undici');

const cookie = `deviceid=4c2b3dcfad1c417787726c07f2ca4cf1; pub_uid=vLJc9PG5cBAL3%2F7aAIb7Mw%3D%3D; cna=GTYgIaZIS2oCAXUZtFr5zKFe; user_device_id=01195d83294d454aaa033ea176be1747; user_device_id_timestamp=1767578775219; pub_org_id=KGhcRgsOWBEoyw3lvgeRmw%3D%3D; dd_l=zh_CN; XSRF-TOKEN=14f82f81-cbaa-41f0-bbd9-ab9f39f30026; portal_side_collapsed=true; account=oauth_k1%3AtHoTX%2BV%2B0NUwDzjPNnjfw6Y0E1DeRsNFvcb0C4d9PqnjqdkP2qfSrco1%2BH3tyvlJttvOpncNS7T7dIMVTiX2kAMHwWP9tD3C6Yx8KjDhpAA%3D; doc_atoken=MTc2NzM1MDgxmyANlNZAYQOirHhiMPoyXKEtdkJuizAl; xlly_s=1; tfstk=gOctjCXqaeQ9HsAB21vniagZhjThLpVZ7un1isV0jpiLAmFmSnPgDoZKVV2msoVvkcZnsl0g1jdxv0ZsInkglNlK2sfMbdufMSVXq3AkZV7agStlm9Zs-Gz8zOO0c-ZQ_r4V6BDvZVuNRNIXrvOkMdIbArZjcRwBOPrCCrNjcJ1Quk1_l1afAeU4AS111P_IRzUP5Najc2TLukZbGSibOeU4AoNbGfXwpoW_qsHCyjhTGdArdYhLWRESJp5PZezdqzu_vs6UXC2gVhZdGsGL7qLHbRf6wkMihfVI1HszO4knfyFJMZUKe2N_WmRP_5gSRxwtMKbz0v3IEJHFSFzK64hYyJsBWoliXjeZN3fUfvhEM5DHX_q4hvcaUfxC67MrS5DjAE1bDvaf4hcowVgCquUcBeLd3ty_8FTrbk9GohS4JuY3StW4ppzLqeC53ty_8yEk-UBV3JpF.; isg=BMfH89j3YrcG_OdLwf1wdFThVn2RzJuucDHJZZm2kdZrCPTKpp6I_6KArsBW4HMm; RECENT_OPEN_DOC_KEYS=5VLqXLbgXAxG3qX1%2Ce54Lq3zg4K7gn7Ed; user_preferences_setting={%22appearance%22:%22light%22}; ding_doc_unified_login=false; portal_corp_id=ding83dadd079c89205535c2f4657eb6378f`;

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
