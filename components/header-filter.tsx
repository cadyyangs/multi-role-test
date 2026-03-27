'use client';

/**
 * 表头筛选下拉组件
 * 点击表头文字展开选项列表，选中后即时触发筛选回调
 * 支持静态 options 和动态数据源两种用法
 */
import { useEffect, useState, useRef, useCallback } from 'react';

export interface FilterOption {
    value: string;
    label: string;
}

export function HeaderFilter({
    label,
    options,
    value,
    onChange,
}: {
    label: string;
    options: FilterOption[];
    value: string;
    onChange: (v: string) => void;
}) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);

    const handleClickOutside = useCallback((e: MouseEvent) => {
        if (ref.current && !ref.current.contains(e.target as Node)) {
            setOpen(false);
        }
    }, []);

    useEffect(() => {
        if (open) {
            document.addEventListener('mousedown', handleClickOutside);
        }
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [open, handleClickOutside]);

    const active = value !== '';
    const selectedLabel = options.find(o => o.value === value)?.label;

    return (
        <div ref={ref} className="relative inline-flex items-center gap-1">
            <button
                type="button"
                onClick={() => setOpen(prev => !prev)}
                className={`inline-flex items-center gap-1 font-medium transition ${
                    active ? 'text-blue-600' : 'text-slate-600'
                } hover:text-blue-600`}
            >
                <span>{label}</span>
                {active && (
                    <span className="text-[10px] bg-blue-100 text-blue-700 px-1 rounded">
                        {selectedLabel}
                    </span>
                )}
                <svg
                    className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`}
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
            </button>

            {open && (
                <div className="absolute top-full left-0 mt-1 z-50 bg-white rounded-lg shadow-lg border border-slate-200 py-1 min-w-[120px] max-h-60 overflow-y-auto">
                    {options.map(opt => (
                        <button
                            key={opt.value}
                            type="button"
                            onClick={() => { onChange(opt.value); setOpen(false); }}
                            className={`block w-full text-left px-3 py-1.5 text-xs transition ${
                                opt.value === value
                                    ? 'bg-blue-50 text-blue-700 font-medium'
                                    : 'text-slate-600 hover:bg-slate-50'
                            }`}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
