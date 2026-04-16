/**
 * 本地各平台 Playwright 用 JWT 配置面板
 * 数据存于 localStorage，供启动/重试任务时随请求发往服务端（仅内存使用）
 */
'use client';

import { useCallback, useEffect, useState } from 'react';
import { PLATFORMS } from '@/lib/test-run-options';
import {
    loadLocalPlaywrightTokens,
    parseAuthorizationInput,
    setTokenForPlatform,
    tryInferShopNameFromJwt,
    type PlatformTokenMap,
} from '@/lib/local-playwright-tokens';

/** 与各平台本地 token 对应的 gdsp / 微应用 dev 入口（与业务侧约定一致） */
const EXAMPLE_URLS: Record<string, string> = {
    douyin: 'https://gdsp-dev.huanleguang.com/app-douyin#/',
    xhs: 'https://gdsp-dev.huanleguang.com/app-xhs#/',
    jd: 'https://gdsp-dev.huanleguang.com/app-jingdong#/',
    'jd-micro': 'https://micro-bulkmod-jingdong-dev.huanleguang.com/',
    wechat: 'https://gdsp-dev.huanleguang.com/app-wechat-video#/',
    kuaishou: 'https://gdsp-dev.huanleguang.com/app-kuaishou#/',
    pinduoduo: 'https://gdsp-dev.huanleguang.com/app-pdd#/',
};

/** 全平台 dev 地址一览（含未纳入下方表单的渠道） */
const PLATFORM_DEV_REFERENCE_LIST: { label: string; href: string }[] = [
    { label: '抖音', href: 'https://gdsp-dev.huanleguang.com/app-douyin#/' },
    { label: '小红书', href: 'https://gdsp-dev.huanleguang.com/app-xhs#/' },
    { label: '快手', href: 'https://gdsp-dev.huanleguang.com/app-kuaishou#/' },
    { label: '微信小店', href: 'https://gdsp-dev.huanleguang.com/app-wechat-video#/' },
    { label: '拼多多', href: 'https://gdsp-dev.huanleguang.com/app-pdd#/' },
    { label: '京东微应用', href: 'https://micro-bulkmod-jingdong-dev.huanleguang.com/' },
    { label: '京东', href: 'https://gdsp-dev.huanleguang.com/app-jingdong#/' },
];

function getSavedToken(map: PlatformTokenMap, platform: string): string {
    const e = map[platform];
    if (!e) {
        return '';
    }
    if (typeof e === 'string') {
        return parseAuthorizationInput(e);
    }
    return parseAuthorizationInput(e.token || '');
}

function getSavedShopName(map: PlatformTokenMap, platform: string): string {
    const e = map[platform];
    if (!e || typeof e === 'string') {
        return '';
    }
    return e.shopName?.trim() || '';
}

export function LocalPlaywrightTokenPanel() {
    const [open, setOpen] = useState(false);
    const [tokens, setTokens] = useState<PlatformTokenMap>({});
    const [drafts, setDrafts] = useState<Record<string, string>>({});
    const [draftShops, setDraftShops] = useState<Record<string, string>>({});

    const refresh = useCallback(() => {
        setTokens(loadLocalPlaywrightTokens());
    }, []);

    useEffect(() => {
        refresh();
        const map = loadLocalPlaywrightTokens();
        const m: Record<string, string> = {};
        const shop: Record<string, string> = {};
        PLATFORMS.forEach((p) => {
            m[p.value] = getSavedToken(map, p.value);
            shop[p.value] = getSavedShopName(map, p.value);
        });
        setDrafts(m);
        setDraftShops(shop);
    }, [refresh]);

    const displayShopLabel = (platform: string): string => {
        const shopDraft = draftShops[platform]?.trim() || '';
        if (shopDraft) {
            return shopDraft;
        }
        const tok = parseAuthorizationInput(drafts[platform] || '');
        if (tok) {
            const inferred = tryInferShopNameFromJwt(tok);
            if (inferred) {
                return inferred;
            }
        }
        return getSavedShopName(tokens, platform);
    };

    const handleSave = (platform: string) => {
        setTokenForPlatform(platform, drafts[platform] || '', draftShops[platform] ?? '');
        refresh();
        alert('已保存到本机浏览器缓存');
    };

    const handleClear = (platform: string) => {
        setDrafts((d) => ({ ...d, [platform]: '' }));
        setDraftShops((d) => ({ ...d, [platform]: '' }));
        setTokenForPlatform(platform, '');
        refresh();
    };

    return (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50/80 overflow-hidden">
            <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                className="w-full flex items-center justify-between px-4 py-3 text-left text-sm font-medium text-amber-900 hover:bg-amber-100/60 transition"
            >
                <span>本地 Token（各平台 · 仅存浏览器）</span>
                <span className="text-amber-700">{open ? '▼' : '▶'}</span>
            </button>
            {open && (
                <div className="px-4 pb-4 border-t border-amber-200/80 bg-white/60">
                    <p className="text-xs text-slate-600 mt-3 mb-2 leading-relaxed">
                        在对应稿定商品环境登录后，打开开发者工具 → Application → Local Storage → 选中站点，
                        复制 <code className="bg-slate-100 px-1 rounded">authorization</code> 的值（或整段{' '}
                        <code className="bg-slate-100 px-1 rounded">Bearer …</code>）粘贴到下方。
                        因跨域限制，无法从 localhost 直接读取 gdsp 域名的缓存，需手动粘贴一次。
                        店铺名称可与 token 一并保存；若 JWT 内包含店铺字段会自动尝试解析，也可手动填写覆盖。
                    </p>
                    <div className="text-xs text-slate-600 mb-4 pb-3 border-b border-slate-100">
                        <div className="font-medium text-slate-700 mb-1.5">平台 dev 地址参考</div>
                        <ul className="space-y-1 text-slate-600">
                            {PLATFORM_DEV_REFERENCE_LIST.map((item) => (
                                <li key={item.href} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                    <span className="text-slate-500 shrink-0 w-20">{item.label}</span>
                                    <a
                                        href={item.href}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-blue-600 hover:underline break-all min-w-0 flex-1"
                                    >
                                        {item.href}
                                    </a>
                                </li>
                            ))}
                        </ul>
                    </div>
                    <div className="space-y-4">
                        {PLATFORMS.map((p) => {
                            const hasToken = !!(drafts[p.value]?.trim() || getSavedToken(tokens, p.value));
                            const shopLabel = displayShopLabel(p.value);
                            return (
                                <div key={p.value} className="border border-slate-200 rounded-lg p-3 bg-white">
                                    <div className="flex flex-wrap items-center gap-2 mb-2">
                                        <span className="text-sm font-medium text-slate-800">{p.label}</span>
                                        {EXAMPLE_URLS[p.value] && (
                                            <a
                                                href={EXAMPLE_URLS[p.value]}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="text-xs text-blue-600 hover:underline"
                                            >
                                                打开 dev 示例页
                                            </a>
                                        )}
                                        {tokens[p.value] || drafts[p.value]?.trim() ? (
                                            <span className="text-xs text-green-600">已缓存</span>
                                        ) : (
                                            <span className="text-xs text-slate-400">未配置</span>
                                        )}
                                    </div>
                                    <label className="block text-xs text-slate-500 mb-1">authorization</label>
                                    <textarea
                                        className="w-full text-xs font-mono border border-slate-200 rounded p-2 min-h-[56px] placeholder:text-slate-400"
                                        placeholder="Bearer eyJ... 或仅 JWT"
                                        value={drafts[p.value] ?? ''}
                                        onChange={(e) =>
                                            setDrafts((d) => ({ ...d, [p.value]: e.target.value }))
                                        }
                                        spellCheck={false}
                                    />
                                    <label className="block text-xs text-slate-500 mt-2 mb-1">店铺名称（可选，与上方 token 对应）</label>
                                    <input
                                        type="text"
                                        className="w-full text-sm border border-slate-200 rounded px-2 py-1.5 placeholder:text-slate-400"
                                        placeholder="如：开放平台测试专用店；若 JWT 内可解析会自动带出"
                                        value={draftShops[p.value] ?? ''}
                                        onChange={(e) =>
                                            setDraftShops((d) => ({ ...d, [p.value]: e.target.value }))
                                        }
                                    />
                                    {hasToken && shopLabel && (
                                        <div className="text-xs text-slate-700 mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-baseline gap-1">
                                            <span className="text-slate-500 shrink-0">当前店铺</span>
                                            <span className="font-medium text-slate-900 break-all">{shopLabel}</span>
                                        </div>
                                    )}
                                    <div className="flex gap-2 mt-2">
                                        <button
                                            type="button"
                                            onClick={() => handleSave(p.value)}
                                            className="text-xs px-3 py-1.5 rounded bg-amber-600 text-white hover:bg-amber-700"
                                        >
                                            保存
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleClear(p.value)}
                                            className="text-xs px-3 py-1.5 rounded border border-slate-300 text-slate-600 hover:bg-slate-50"
                                        >
                                            清除
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
}
