'use client';

/**
 * 图文混合编辑器
 * 支持文本输入 + 图片粘贴/拖拽/上传，适用于功能描述等场景
 * 通过 contentEditable div 实现，轻量无依赖
 */
import { useRef, useCallback, useEffect, forwardRef, useImperativeHandle } from 'react';

export interface RichTextEditorContent {
    text: string;
    images: string[];
}

export interface RichTextEditorHandle {
    /** 获取纯文本内容 */
    getText: () => string;
    /** 获取所有内嵌图片地址（支持 data URL / http URL） */
    getImages: () => string[];
    /** 获取当前图文内容 */
    getContent: () => RichTextEditorContent;
    /** 清空编辑器 */
    clear: () => void;
    /** 回填图文内容 */
    setContent: (content: Partial<RichTextEditorContent>) => void;
}

interface RichTextEditorProps {
    placeholder?: string;
    minHeight?: number;
    initialText?: string;
    initialImages?: string[];
    onContentChange?: (content: RichTextEditorContent) => void;
    showImageUploadButton?: boolean;
    helperText?: string;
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

function createImageNode(src: string) {
    const img = document.createElement('img');
    img.src = src;
    img.style.maxWidth = '100%';
    img.style.maxHeight = '320px';
    img.style.borderRadius = '6px';
    img.style.margin = '6px 0';
    img.style.display = 'block';
    img.draggable = false;
    return img;
}

function insertNodeAtCursor(container: HTMLDivElement, node: Node) {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && container.contains(sel.anchorNode)) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        range.insertNode(node);
        range.collapse(false);
        return;
    }

    container.appendChild(node);
}

function insertImageAtCursor(container: HTMLDivElement, src: string) {
    const fragment = document.createDocumentFragment();
    fragment.appendChild(createImageNode(src));
    fragment.appendChild(document.createElement('br'));
    insertNodeAtCursor(container, fragment);
}

function insertTextAtCursor(container: HTMLDivElement, text: string) {
    const fragment = document.createDocumentFragment();
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

    lines.forEach((line, index) => {
        if (line) {
            fragment.appendChild(document.createTextNode(line));
        }
        if (index < lines.length - 1) {
            fragment.appendChild(document.createElement('br'));
        }
    });

    insertNodeAtCursor(container, fragment);
}

function extractImageSourcesFromHtml(html: string) {
    if (typeof window === 'undefined' || !html.trim()) {
        return [] as string[];
    }

    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    return Array.from(doc.querySelectorAll('img'))
        .map((image) => image.getAttribute('src')?.trim() || '')
        .filter(Boolean);
}

function extractTextFromHtml(html: string) {
    if (typeof window === 'undefined' || !html.trim()) {
        return '';
    }

    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    return (doc.body.innerText || '')
        .replace(/\u00a0/g, ' ')
        .replace(/\u200b/g, '')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .split('\n')
        .map((line) => line.trimEnd())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function readEditorContent(container: HTMLDivElement | null): RichTextEditorContent {
    if (!container) {
        return { text: '', images: [] };
    }

    const images = Array.from(container.querySelectorAll('img'))
        .map((img) => img.src.trim())
        .filter(Boolean);

    return {
        text: container.innerText?.trim() ?? '',
        images,
    };
}

function setEditorContent(
    container: HTMLDivElement | null,
    content: Partial<RichTextEditorContent>,
) {
    if (!container) {
        return;
    }

    container.innerHTML = '';
    const text = (content.text || '').trim();
    const images = (content.images || []).map((item) => item.trim()).filter(Boolean);

    if (text) {
        const lines = text.split('\n');
        lines.forEach((line, index) => {
            if (line) {
                container.appendChild(document.createTextNode(line));
            }
            if (index < lines.length - 1 || images.length > 0) {
                container.appendChild(document.createElement('br'));
            }
        });
    }

    images.forEach((src, index) => {
        container.appendChild(createImageNode(src));
        if (index < images.length - 1) {
            container.appendChild(document.createElement('br'));
        }
    });
}

const RichTextEditor = forwardRef<RichTextEditorHandle, RichTextEditorProps>(
    (
        {
            placeholder = '输入文字，粘贴或拖拽图片...',
            minHeight = 160,
            initialText = '',
            initialImages = [],
            onContentChange,
            showImageUploadButton = true,
            helperText = '支持粘贴 / 拖拽图片',
        },
        ref,
    ) => {
        const editorRef = useRef<HTMLDivElement>(null);
        const fileInputRef = useRef<HTMLInputElement>(null);
        const initialImagesSignature = initialImages.join('\n');

        const emitContentChange = useCallback(() => {
            if (!onContentChange) {
                return;
            }

            onContentChange(readEditorContent(editorRef.current));
        }, [onContentChange]);

        useImperativeHandle(
            ref,
            () => ({
                getText() {
                    return readEditorContent(editorRef.current).text;
                },
                getImages() {
                    return readEditorContent(editorRef.current).images;
                },
                getContent() {
                    return readEditorContent(editorRef.current);
                },
                clear() {
                    setEditorContent(editorRef.current, { text: '', images: [] });
                    emitContentChange();
                },
                setContent(content) {
                    setEditorContent(editorRef.current, content);
                    emitContentChange();
                },
            }),
            [emitContentChange],
        );

        const handlePaste = useCallback(
            async (e: React.ClipboardEvent<HTMLDivElement>) => {
                const items = e.clipboardData?.items;
                if (!items) {
                    return;
                }

                const html = e.clipboardData.getData('text/html');
                const plainText = e.clipboardData.getData('text/plain');
                const imageItems = Array.from(items).filter((item) => item.type.startsWith('image/'));

                if (!html.trim() && !plainText.trim() && imageItems.length === 0) {
                    return;
                }

                e.preventDefault();

                if (editorRef.current) {
                    const htmlText = extractTextFromHtml(html);
                    const htmlImages = extractImageSourcesFromHtml(html);

                    if (html.trim()) {
                        if (htmlText) {
                            insertTextAtCursor(editorRef.current, htmlText);
                        }
                        htmlImages.forEach((src) => insertImageAtCursor(editorRef.current as HTMLDivElement, src));
                    } else if (plainText.trim()) {
                        insertTextAtCursor(editorRef.current, plainText);
                    }

                    if (!html.trim()) {
                        for (const item of imageItems) {
                            const file = item.getAsFile();
                            if (!file) {
                                continue;
                            }

                            const dataUrl = await fileToDataURL(file);
                            insertImageAtCursor(editorRef.current, dataUrl);
                        }
                    }
                }

                emitContentChange();
            },
            [emitContentChange],
        );

        const handleDrop = useCallback(
            async (e: React.DragEvent<HTMLDivElement>) => {
                const files = e.dataTransfer?.files;
                if (!files?.length) {
                    return;
                }

                const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
                if (imageFiles.length === 0) {
                    return;
                }

                e.preventDefault();

                for (const file of imageFiles) {
                    const dataUrl = await fileToDataURL(file);
                    if (editorRef.current) {
                        insertImageAtCursor(editorRef.current, dataUrl);
                    }
                }

                emitContentChange();
            },
            [emitContentChange],
        );

        const handleDragOver = useCallback((e: React.DragEvent) => {
            e.preventDefault();
        }, []);

        const handleFileUpload = useCallback(
            async (e: React.ChangeEvent<HTMLInputElement>) => {
                const files = e.target.files;
                if (!files?.length) {
                    return;
                }

                for (let i = 0; i < files.length; i++) {
                    const file = files[i];
                    if (!file.type.startsWith('image/')) {
                        continue;
                    }

                    const dataUrl = await fileToDataURL(file);
                    if (editorRef.current) {
                        insertImageAtCursor(editorRef.current, dataUrl);
                    }
                }

                e.target.value = '';
                emitContentChange();
            },
            [emitContentChange],
        );

        useEffect(() => {
            const el = editorRef.current;
            if (!el) {
                return;
            }
            el.dataset.placeholder = placeholder;
        }, [placeholder]);

        useEffect(() => {
            setEditorContent(editorRef.current, {
                text: initialText,
                images: initialImages,
            });
        }, [initialText, initialImagesSignature]);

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
                    onInput={emitContentChange}
                    className="input-base overflow-y-auto text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-primary-500 [&_img]:my-2 [&_img]:max-w-full [&_img]:rounded-lg [&_img]:border [&_img]:border-slate-200"
                    style={{ minHeight, maxHeight: 400, padding: '10px 12px' }}
                />
                {(showImageUploadButton || helperText) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        {showImageUploadButton && (
                            <>
                                <button
                                    type="button"
                                    onClick={() => fileInputRef.current?.click()}
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600 shadow-sm transition-colors hover:bg-slate-50"
                                >
                                    <svg
                                        xmlns="http://www.w3.org/2000/svg"
                                        className="h-3.5 w-3.5"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                        strokeWidth={2}
                                    >
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                                        />
                                    </svg>
                                    插入图片
                                </button>
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept="image/*"
                                    multiple
                                    onChange={handleFileUpload}
                                    className="hidden"
                                />
                            </>
                        )}
                        {helperText ? <span className="text-xs text-slate-400">{helperText}</span> : null}
                    </div>
                )}
            </div>
        );
    },
);

RichTextEditor.displayName = 'RichTextEditor';

export default RichTextEditor;
