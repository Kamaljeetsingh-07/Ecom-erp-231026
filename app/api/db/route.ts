import { NextResponse } from 'next/server';
import { ensureSchema } from '@/lib/mysql';
import { apiError, requireSession } from '@/lib/server-auth';
import { executeDatabaseRequest } from '@/lib/db-access';

export async function POST(request: Request) {
  let table: string | undefined;
  try {
    const user = await requireSession(request);
    await ensureSchema();
    const body = await request.json();
    table = body.table;
    const data = await executeDatabaseRequest(user, body);
    return NextResponse.json({ data, error: null }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: any) {
    if (error?.code === 'ER_DUP_ENTRY') return NextResponse.json({ data: null, error: table === 'purchase_items' ? 'This material code and color already exist in this company. Choose a different color or edit the existing material.' : 'This record already exists.' }, { status: 409 });
    if (error?.code === 'ER_ROW_IS_REFERENCED_2') return NextResponse.json({ data: null, error: 'This record is used by another document and cannot be deleted.' }, { status: 409 });
    return apiError(error);
  }
}
export async function GET() { return NextResponse.json({ ok: true }); }
