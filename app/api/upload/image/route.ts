/**
 * 图片上传：保存到 public/uploads，返回短链接
 */
import { NextRequest, NextResponse } from 'next/server';
import { writeFile, mkdir } from 'fs/promises';
import path from 'path';

const UPLOAD_DIR = path.join(process.cwd(), 'public', 'uploads');
const MAX_SIZE = 5 * 1024 * 1024; // 5MB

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
            return NextResponse.json({ error: '请选择图片文件' }, { status: 400 });
        }
        const f = file as { type: string; name: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> };
        if (!f.type.startsWith('image/')) {
            return NextResponse.json({ error: '仅支持图片格式' }, { status: 400 });
        }
        if (f.size > MAX_SIZE) {
            return NextResponse.json({ error: '图片大小不能超过 5MB' }, { status: 400 });
        }

        await mkdir(UPLOAD_DIR, { recursive: true });
        const ext = path.extname(f.name) || '.png';
        const basename = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}${ext}`;
        const filepath = path.join(UPLOAD_DIR, basename);
        const buffer = Buffer.from(await f.arrayBuffer());
        await writeFile(filepath, buffer);

        const url = `/uploads/${basename}`;
        return NextResponse.json({ url });
    } catch (e) {
        console.error('upload error', e);
        return NextResponse.json({ error: String(e) }, { status: 500 });
    }
}
