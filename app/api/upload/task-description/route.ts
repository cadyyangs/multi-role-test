/**
 * 任务描述附件上传：图片或通用文件，保存至 public/uploads/task-description/
 */
import { NextRequest, NextResponse } from 'next/server';
import { writeFile, mkdir } from 'fs/promises';
import path from 'path';
import { randomUUID } from 'crypto';

const UPLOAD_SUB = 'task-description';
const MAX_SIZE = 15 * 1024 * 1024; // 15MB

function sanitizeBasename(name: string): string {
    const base = path.basename(name).replace(/[/\\]/g, '').replace(/^\.+/, '') || 'file';
    return base.slice(0, 180);
}

export async function POST(request: NextRequest) {
    try {
        const formData = await request.formData();
        const file = formData.get('file');
        const isFileLike =
            file &&
            typeof file === 'object' &&
            'arrayBuffer' in file &&
            typeof (file as { arrayBuffer: unknown }).arrayBuffer === 'function';
        if (!isFileLike) {
            return NextResponse.json({ error: '请选择文件' }, { status: 400 });
        }
        const f = file as {
            type: string;
            name: string;
            size: number;
            arrayBuffer: () => Promise<ArrayBuffer>;
        };
        if (f.size > MAX_SIZE) {
            return NextResponse.json({ error: '单文件不能超过 15MB' }, { status: 400 });
        }
        if (f.size === 0) {
            return NextResponse.json({ error: '空文件' }, { status: 400 });
        }

        const ext = path.extname(sanitizeBasename(f.name)).toLowerCase();
        if (['.exe', '.bat', '.cmd', '.msi', '.scr'].includes(ext)) {
            return NextResponse.json({ error: '不支持该类型文件' }, { status: 400 });
        }

        const dir = path.join(process.cwd(), 'public', 'uploads', UPLOAD_SUB);
        await mkdir(dir, { recursive: true });
        const storedName = `${randomUUID()}${ext || '.bin'}`;
        const filepath = path.join(dir, storedName);
        const buffer = Buffer.from(await f.arrayBuffer());
        await writeFile(filepath, buffer);

        const url = `/uploads/${UPLOAD_SUB}/${storedName}`;
        const kind = f.type.startsWith('image/') ? 'image' : 'file';
        return NextResponse.json({ url, name: f.name, kind });
    } catch (e) {
        console.error('task-description upload error', e);
        return NextResponse.json({ error: '上传失败' }, { status: 500 });
    }
}
