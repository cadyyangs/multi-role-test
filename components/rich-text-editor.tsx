'use client';

/**
 * 图文混合编辑器
 * 支持文本输入 + 图片粘贴/拖拽/上传，适用于功能描述等场景
 * 通过 contentEditable div 实现，轻量无依赖
 */
import { useRef, useCallback, useEffect, forwardRef, useImperativeHandle } from 'react';

export interface RichTextEditorHandle {
    /** 获取纯文本内容 */
    getText: () => string;
    /** 获取所有内嵌图片的 base64 data URL */
    getImages: () => string[];
    /** 清空编辑器 */
    clear: () => void;
}

interface RichTextEditorProps {
    placeholder?: string;
    minHeight?: number;
}

/**
 * 将 File 转为 base64 data URL
 */
function fileToDataURL(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

/**
 * 在光标位置插入图片节点；若无光标则追加到末尾
 */
function insertImageAtCursor(container: HTMLDivElement, dataUrl: string) {
    const img = document.createElement('img');
    img.src = dataUrl;
    img.style.maxWidth = '100%';
    img.style.maxHeight = '320px';
    img.style.borderRadius = '6px';
    img.style.margin = '6px 0';
    img.style.display = 'block';

    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && container.contains(sel.anchorNode)) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        range.insertNode(img);
        range.collapse(false);
    } else {
        container.appendChild(img);
    }

    // 图片后追加一个空行方便继续输入
    const br = document.createElement('br');
    img.after(br);
}

const RichTextEditor = forwardRef<RichTextEditorHandle, RichTextEditorProps>(
    ({ placeholder = '输入文字，粘贴或拖拽图片...', minHeight = 160 }, ref) => {
        const editorRef = useRef<HTMLDivElement>(null);
        const fileInputRef = useRef<HTMLInputElement>(null);

        useImperativeHandle(ref, () => ({
            getText() {
                return editorRef.current?.innerText?.trim() ?? '';
            },
            getImages() {
                if (!editorRef.current) return [];
                const imgs = editorRef.current.querySelectorAll('img');
                return Array.from(imgs).map((img) => img.src).filter((s) => s.startsWith('data:'));
            },
            clear() {
                if (editorRef.current) editorRef.current.innerHTML = '';
            },
        }));

        const handlePaste = useCallback(async (e: React.ClipboardEvent<HTMLDivElement>) => {
            const items = e.clipboardData?.items;
            if (!items) return;

            const imageItems: DataTransferItem[] = [];
            for (let i = 0; i < items.length; i++) {
                if (items[i].type.startsWith('image/')) {
                    imageItems.push(items[i]);
                }
            }

            if (imageItems.length === 0) return;
            e.preventDefault();

            for (const item of imageItems) {
                const file = item.getAsFile();
                if (!file) continue;
                const dataUrl = await fileToDataURL(file);
                if (editorRef.current) {
                    insertImageAtCursor(editorRef.current, dataUrl);
                }
            }
        }, []);

        const handleDrop = useCallback(async (e: React.DragEvent<HTMLDivElement>) => {
            const files = e.dataTransfer?.files;
            if (!files?.length) return;

            const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
            if (imageFiles.length === 0) return;
            e.preventDefault();

            for (const file of imageFiles) {
                const dataUrl = await fileToDataURL(file);
                if (editorRef.current) {
                    insertImageAtCursor(editorRef.current, dataUrl);
                }
            }
        }, []);

        const handleDragOver = useCallback((e: React.DragEvent) => {
            e.preventDefault();
        }, []);

        const handleFileUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
            const files = e.target.files;
            if (!files?.length) return;

            for (let i = 0; i < files.length; i++) {
                const file = files[i];
                if (!file.type.startsWith('image/')) continue;
                const dataUrl = await fileToDataURL(file);
                if (editorRef.current) {
                    insertImageAtCursor(editorRef.current, dataUrl);
                }
            }
            e.target.value = '';
        }, []);

        // placeholder 通过 CSS :empty 伪类实现
        useEffect(() => {
            const el = editorRef.current;
            if (!el) return;
            el.dataset.placeholder = placeholder;
        }, [placeholder]);

        return (
            <div className="relative">
                <style>{`
                    [data-placeholder]:empty::before {
                        content: attr(data-placeholder);
                        color: #94a3b8;
                        pointer-events: none;
                    }
                `}</style>
                <div
                    ref={editorRef}
                    contentEditable
                    suppressContentEditableWarning
                    onPaste={handlePaste}
                    onDrop={handleDrop}
                    onDragOver={handleDragOver}
                    className="input-base overflow-y-auto text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-primary-500"
                    style={{ minHeight, maxHeight: 400, padding: '10px 12px' }}
                />
                <div className="mt-1.5 flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600 shadow-sm transition-colors hover:bg-slate-50"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                        </svg>
                        插入图片
                    </button>
                    <span className="text-xs text-slate-400">支持粘贴 / 拖拽图片</span>
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handleFileUpload}
                        className="hidden"
                    />
                </div>
            </div>
        );
    }
);

RichTextEditor.displayName = 'RichTextEditor';

export default RichTextEditor;
