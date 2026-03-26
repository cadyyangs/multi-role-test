#!/bin/bash
# 测试 PingCode API

# 首先获取 token
echo "1. 获取 Access Token..."
TOKEN_RESPONSE=$(curl -s -X GET "https://pingcode.intra.gaoding.com/open/v1/auth/token?grant_type=client_credentials&client_id=jAtnQDtgFacq&client_secret=TaLzHBVrvSwWQKyTiSTEwSKL")
echo "Token Response: $TOKEN_RESPONSE"

ACCESS_TOKEN=$(echo $TOKEN_RESPONSE | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('access_token',''))" 2>/dev/null)
echo "Access Token: ${ACCESS_TOKEN:0:20}..."

if [ -z "$ACCESS_TOKEN" ]; then
    echo "❌ 获取 Token 失败"
    exit 1
fi

echo ""
echo "2. 测试缺陷列表 API..."

# 测试 API
curl -s -X POST "https://pingcode.intra.gaoding.com/api/agile/projects/643541adddba7cfcfadc01ca/defect/views/652692c1a5244157b8845e2f/content" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -d '{
    "addon_setting_id": "643541adddba7cfcfadc01ce",
    "criteria": {
      "search": {"keywords": "", "scopes": ["identifier", "title"]},
      "condition_logic": 1,
      "sort_by": "created_at",
      "sort_direction": -1,
      "conditions": [],
      "mode": 1,
      "pql": "",
      "pql_snapshot": {},
      "group_by": "",
      "show_type": 2,
      "sort_type": -1,
      "date_range": {
        "begin": 1704067200,
        "end": 1767225600
      }
    },
    "pi": 0,
    "ps": 10
  }' | python3 -c "
import sys, json
try:
    data = json.load(sys.stdin)
    if 'data' in data:
        items = data['data'].get('value', [])
        print(f'✅ 获取到 {len(items)} 条数据')
        if items:
            print('示例数据:')
            for item in items[:3]:
                print(f'  - {item.get(\"title\", \"N/A\")} (状态：{item.get(\"state\", \"N/A\")})')
    else:
        print('❌ 响应格式异常:', data)
except Exception as e:
    print('❌ 解析失败:', e)
    print('Raw:', sys.stdin.read()[:500])
"
