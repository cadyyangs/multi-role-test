const { PrismaClient } = require("./generated/prisma");
const prisma = new PrismaClient();

async function search() {
  const rules = await prisma.rule.findMany({
    where: {
      OR: [
        { failureMessage: { contains: "修改成功" } },
        { failureMessage: { contains: "价格" } },
        { content: { contains: "修改成功" } },
        { content: { contains: "价格没有改" } },
        { title: { contains: "价格" } },
      ]
    },
    take: 10,
    orderBy: { updatedAt: "desc" }
  });
  
  for (const rule of rules) {
    console.log("---");
    console.log("标题:", rule.title);
    console.log("报错信息:", rule.failureMessage);
    console.log("原因:", rule.failureReason || rule.cause);
    console.log("解决方案:", rule.solution);
  }
  
  if (rules.length === 0) {
    console.log("未找到匹配规则");
  }
}

search().finally(() => prisma.$disconnect());
