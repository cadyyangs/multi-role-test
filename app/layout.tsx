import type { Metadata } from 'next';
import './globals.css';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'QA 工作室',
  description: 'QA 工作室',
};

const navItems = [
  { href: '/', label: '首页' },
  { href: '/my-agents', label: '我的 skill' },
  { href: '/agents', label: '多 Agent' },
  { href: '/requirements', label: '需求工作台' },
  { href: '/quality-contracts', label: '质量契约' },
  { href: '/contract-reports', label: '验证报告' },
  { href: '/release-decisions', label: '发版决策' },
  { href: '/test-cases', label: 'AI 用例' },
  { href: '/test-runs', label: 'AI-test' },
  { href: '/test-trends', label: '趋势分析' },
  { href: '/quality-analysis', label: '质量分析' },
  { href: '/rules', label: '知识库' },
  { href: '/guangdada', label: '逛答答' },
];

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen bg-slate-50">
        <header className="sticky top-0 z-50 border-b border-slate-200 bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/80">
          <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
            <Link
              href="/"
              className="flex items-center gap-2 font-semibold text-slate-900 transition-colors hover:text-primary-600"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary-100 text-primary-600">
                <svg
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
                  />
                </svg>
              </span>
              <span className="text-sm font-semibold">QA 工作室</span>
            </Link>
            <nav className="hidden items-baseline gap-1 md:flex md:overflow-x-auto">
              {navItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex-shrink-0 rounded-md px-3 py-1.5 text-left text-sm font-semibold leading-snug text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            {/* 移动端菜单提示 */}
            <div className="md:hidden text-xs text-slate-500">
              ← 滑动查看菜单
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </body>
    </html>
  );
}
