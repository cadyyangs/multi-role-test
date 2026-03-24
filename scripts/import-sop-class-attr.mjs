/**
 * 导入 类目属性材质 问题 SOP（直连数据库，无需启动服务）
 * 运行：node scripts/import-sop-class-attr.mjs
 */
import { PrismaClient } from '../generated/prisma/index.js';

const prisma = new PrismaClient();

const SOP = {
    code: '',
    title: '业务处理失败:属性值不存在 propertyId:3127 (isv.business-failed:110215105)',
    platform: '多平台',
    module: '商品编辑',
    sopContent: `## 问题描述
业务处理失败：属性值不存在，propertyId:3127（错误码 isv.business-failed:110215105）
类目属性「材质」相关。

## 排查方法

### 1. 找到商品对应的类目
例如：厨房/烹饪用具 > 烹饪用具 > 锅具/煲/烧水壶 > 炒锅

### 2. 定位接口请求
找到商品编辑弹窗或批量改类目属性，切换到该类目，打开浏览器开发者工具 Network 面板，查看接口请求。

### 3. 类目属性请求接口
\`\`\`
https://doudian-stage.huanleguang.com/api/items/categories/props?cid=36525
\`\`\`
（cid 为类目 ID，根据实际类目会变化）

### 4. 查找属性详情
在接口响应中找到属性 id 3127，查看对应 \`property_name\`（如「材质」），以及 \`property_value_list\` 中的可选值 id 与 value（如 id:284, value:「涤纶」）。

确认商品填写的属性值 ID 是否在该类目允许的 \`property_value_list\` 范围内，若不存在则需修正为合法值。`,
    commands: null,
    links: 'https://doudian-stage.huanleguang.com/api/items/categories/props',
    inAgent: true,
};

async function nextCode() {
    const max = await prisma.problemScenario.findFirst({
        orderBy: { code: 'desc' },
        select: { code: true },
    });
    if (!max) return '001';
    const n = parseInt(max.code, 10);
    return String(Math.min((isNaN(n) ? 0 : n) + 1, 999)).padStart(3, '0');
}

async function main() {
    SOP.code = await nextCode();
    const created = await prisma.problemScenario.create({ data: SOP });
    console.log('导入成功:', created.code, created.title);
}

main()
    .catch((e) => {
        console.error(e);
        process.exit(1);
    })
    .finally(() => prisma.$disconnect());
