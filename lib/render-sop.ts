/**
 * 将 SOP 中的 Markdown 图片转为可渲染的 HTML
 * 支持 data URL 和 /uploads/ 短链接
 */
export function renderSopContent(content: string): string {
    const escaped = content
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    return escaped
        .replace(
            /!\[([^\]]*)\]\(([^)]+)\)/g,
            (_, alt, src) => {
                const safeAlt = (alt || '图片').replace(/"/g, '&quot;');
                const safeSrc =
                    src.startsWith('data:image/') || (src.startsWith('/uploads/') && !src.includes('..'))
                        ? src
                        : '';
                return safeSrc
                    ? `<img src="${safeSrc}" alt="${safeAlt}" class="my-2 max-w-full rounded border border-slate-200" />`
                    : `[图片: ${alt || '链接'}]`;
            }
        )
        .replace(/\n/g, '<br/>');
}
