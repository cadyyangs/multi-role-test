import type { Metadata } from 'next';
import './globals.css';
import Link from 'next/link';

export const metadata: Metadata = {
    title: '智能测试管理',
    description: '智能测试管理',
};

const navItems = [
    { href: '/', label: '首页' },
    {
        href: 'https://doc.huanleguang.com/pages/viewpage.action?pageId=113776761',
        label: '测试资产',
        external: true,
    },
    { href: '/rules', label: '平台知识库' },
    { href: '/test-cases', label: '智能生成测试用例' },
    { href: '/problem-scenarios', label: '问题 SOP' },
    { href: '/my-agents', label: '我的agent' },
    { href: '/service-agent', label: '智能排查' },
    { href: '/defect-analysis', label: '缺陷分析' },
    { href: '/test-runs', label: '测试执行' },
    { href: '/test-trends', label: '趋势分析' },
    { href: '/troubleshoot-tools', label: '排查工具' },
];

export default function RootLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <html lang="zh-CN">
            <body className="min-h-screen">
                <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/80">
                    <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
                        <Link
                            href="/"
                            className="flex items-center gap-2 font-semibold text-slate-900 transition-colors hover:text-primary-600"
                        >
                            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-100 text-primary-600">
                                <svg
                                    className="h-5 w-5"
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
                            智能测试管理
                        </Link>
                        <nav className="flex items-center gap-1">
                            {navItems.map((item) => {
                                const className =
                                    'rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900';
                                return (item as { external?: boolean }).external ? (
                                    <a
                                        key={item.href}
                                        href={item.href}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className={className}
                                    >
                                        {item.label}
                                    </a>
                                ) : (
                                    <Link key={item.href} href={item.href} className={className}>
                                        {item.label}
                                    </Link>
                                );
                            })}
                        </nav>
                    </div>
                </header>
                <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">{children}</main>
            </body>
        </html>
    );
}
