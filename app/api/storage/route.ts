import { NextResponse } from 'next/server';
import { existsSync, mkdirSync, writeFileSync, unlinkSync } from 'fs';
import { resolve, sep } from 'path';
import { apiError, HttpError, requireCompany, requireSession } from '@/lib/server-auth';
import { extname } from 'path';
import { query } from '@/lib/mysql';

const uploadDir = resolve(process.cwd(), 'public', 'uploads');

function normalizeStoragePath(path: string) {
  const parts = path
    .replace(/\\/g, '/')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean);

  if (!parts.length || parts.some((part) => part === '.' || part === '..')) {
    throw new Error('Invalid storage path');
  }

  const fullPath = resolve(uploadDir, ...parts);
  const allowedPrefix = uploadDir.endsWith(sep) ? uploadDir : `${uploadDir}${sep}`;
  if (fullPath !== uploadDir && !fullPath.startsWith(allowedPrefix)) {
    throw new Error('Invalid storage path');
  }

  return {
    storagePath: parts.join('/'),
    fullPath,
    directoryPath: resolve(uploadDir, ...parts.slice(0, -1)),
  };
}

export async function POST(request: Request) {
  try {
    const actor = await requireSession(request);
    if (!existsSync(uploadDir)) {
      mkdirSync(uploadDir, { recursive: true });
    }

    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    const path = formData.get('path') as string | null;

    if (!file || !path) {
      return NextResponse.json({ error: 'Missing file or path' }, { status: 400 });
    }

    const { storagePath, fullPath, directoryPath } = normalizeStoragePath(path);
    requireCompany(actor, storagePath.split('/')[0], 'images', true);
    if (!['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(extname(storagePath).toLowerCase()) || file.size > 15 * 1024 * 1024) {
      throw new HttpError(400, 'Upload a JPG, PNG, WebP or GIF image up to 15 MB.');
    }
    if (!existsSync(directoryPath)) {
      mkdirSync(directoryPath, { recursive: true });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    // An existing approval must never silently apply to different file bytes.
    const [references] = await query('SELECT id FROM images WHERE storage_path = ? LIMIT 1', [storagePath]);
    if (references.length) throw new HttpError(409, 'This image path is already in use. Upload with a new filename.');
    try { writeFileSync(fullPath, buffer, { flag: 'wx' }); }
    catch (error: any) {
      if (error?.code === 'EEXIST') throw new HttpError(409, 'This file already exists. Upload with a new filename.');
      throw error;
    }

    return NextResponse.json({ data: { path: storagePath } });
  } catch (error: any) {
    if (error?.status) return apiError(error);
    return NextResponse.json({ error: error.message || 'Storage error' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const actor = await requireSession(request);
    const body = await request.json();
    const paths = body.paths || [];
    if (!Array.isArray(paths) || paths.length > 1000) throw new HttpError(400, 'Invalid paths.');
    const targets = paths.map((p) => {
      const target = normalizeStoragePath(p);
      requireCompany(actor, target.storagePath.split('/')[0], 'images', 'delete');
      return target;
    });
    for (const { fullPath } of targets) {
      if (existsSync(fullPath)) unlinkSync(fullPath);
    }
    return NextResponse.json({ data: { deleted: paths.length } });
  } catch (error: any) {
    if (error?.status) return apiError(error);
    return NextResponse.json({ error: error.message || 'Storage error' }, { status: 500 });
  }
}
