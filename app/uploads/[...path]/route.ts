// app/uploads/[...path]/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { existsSync, readFileSync } from 'fs';
import { resolve, extname, sep } from 'path';

const uploadBaseDir = resolve(process.cwd(), 'public', 'uploads');

const MIME_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

export async function GET(
  request: NextRequest,
  { params }: { params: { path: string[] } }
) {
  try {
    const filePathArray = params.path || [];
    const targetFilePath = resolve(uploadBaseDir, ...filePathArray);

    // Security check: Directory traversal attack se bachne ke liye
    if (!targetFilePath.startsWith(`${uploadBaseDir}${sep}`)) {
      return new NextResponse('Forbidden', { status: 403 });
    }

    if (!existsSync(targetFilePath)) {
      return new NextResponse('File Not Found', { status: 404 });
    }

    const fileBuffer = readFileSync(targetFilePath);
    const ext = extname(targetFilePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  } catch (error: any) {
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
