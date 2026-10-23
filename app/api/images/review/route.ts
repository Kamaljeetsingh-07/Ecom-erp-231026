import { NextResponse } from 'next/server';
import { ensureSchema } from '@/lib/mysql';
import { apiError, requireSession } from '@/lib/server-auth';
import { reviewImage } from '@/lib/image-approval';

export async function POST(request: Request) {
  try {
    const actor = await requireSession(request);
    await ensureSchema();
    const data = await reviewImage(actor, await request.json());
    return NextResponse.json({ data, error: null }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return apiError(error); }
}
