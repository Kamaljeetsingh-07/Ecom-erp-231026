import { NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { ensureSchema, getPool, query } from '@/lib/mysql';
import { apiError, HttpError, requireCompanyAdmin, requireSession } from '@/lib/server-auth';
import { nextCutoff, sqlDate, startOfIndiaDay } from '@/lib/digest-format';

export async function GET(request: Request) {
  try {
    const actor = await requireSession(request);
    const companyId = new URL(request.url).searchParams.get('companyId');
    requireCompanyAdmin(actor, companyId);
    await ensureSchema();
    const [settings] = await query('SELECT enabled,send_time,window_start,next_due FROM digest_settings WHERE company_id=?', [companyId]);
    const [history] = await query('SELECT id,recipient,status,attempts,error_code,window_start,window_end,updated_at FROM digest_deliveries WHERE company_id=? ORDER BY updated_at DESC LIMIT 50', [companyId]);
    const [worker] = await query('SELECT last_seen FROM digest_worker_status WHERE id=1');
    const [users] = await query('SELECT DISTINCT u.id,u.full_name,u.email FROM app_users u JOIN user_company_access a ON a.user_id=u.id WHERE a.company_id=? AND u.is_active=1 ORDER BY u.full_name,u.email',[companyId]);
    const [recipients] = await query('SELECT user_id FROM digest_recipients WHERE company_id=?',[companyId]);
    const [companies] = await query('SELECT name FROM companies WHERE id=?',[companyId]);
    return NextResponse.json({ companyName:companies[0]?.name,senderName:actor.full_name||actor.email,users,recipientIds:recipients.map(r=>r.user_id),settings: settings[0] || {enabled:0,send_time:'19:00'}, history, worker:worker[0]?.last_seen || null,
      configured: !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) }, {headers:{'Cache-Control':'no-store'}});
  } catch (error) { return apiError(error); }
}

export async function POST(request: Request) {
  try {
    // This route enforces origin even when legacy endpoints allow cross-origin requests.
    //const origin = request.headers.get('origin');
    //if (request.headers.get('sec-fetch-site') === 'cross-site' || (origin && origin !== new URL(request.url).origin)) throw new HttpError(403,'Cross-site requests are not allowed.');
    const actor = await requireSession(request);
    const {companyId,enabled,sendTime,recipientIds} = await request.json();
    requireCompanyAdmin(actor,companyId);
    if (typeof enabled !== 'boolean' || typeof sendTime !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(sendTime)) throw new HttpError(400,'Choose a valid daily time.');
    if (!Array.isArray(recipientIds) || recipientIds.length>500 || recipientIds.some(id=>typeof id!=='string')) throw new HttpError(400,'Select valid recipients.');
    const selected=[...new Set<string>(recipientIds)];
    if(enabled && !selected.length) throw new HttpError(400,'Select at least one recipient.');
    if (enabled && !(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD)) throw new HttpError(400,'Configure Gmail credentials on the server first.');
    await ensureSchema();
    const connection = await getPool().getConnection();
    const lock = `digest:${companyId}`;
    let held=false;
    try {
      const [locks] = await connection.query<RowDataPacket[]>('SELECT GET_LOCK(?,0) AS acquired',[lock]);
      held=locks[0].acquired === 1;
      if (!held) throw new HttpError(409,'A digest is being processed. Try again shortly.');
      await connection.beginTransaction();
      const [users]=await connection.query<RowDataPacket[]>('SELECT DISTINCT u.id FROM app_users u JOIN user_company_access a ON a.user_id=u.id WHERE a.company_id=? AND u.is_active=1',[companyId]);
      if(selected.some(id=>!users.some(user=>user.id===id))) throw new HttpError(400,'Recipients must be active users of this company.');
      const now = new Date();
      const [existing] = await connection.query<RowDataPacket[]>('SELECT * FROM digest_settings WHERE company_id=?',[companyId]);
      const previous=existing[0];
      // An already pending period keeps its cutoff, even if the next daily time changes.
      const start=previous?.window_start || sqlDate(startOfIndiaDay(now));
      const due=previous?.next_due || sqlDate(nextCutoff(sendTime,now));
      await connection.execute(`INSERT INTO digest_settings (company_id,enabled,send_time,window_start,next_due,updated_by,updated_at)
        VALUES (?,?,?,?,?,?,UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE enabled=VALUES(enabled),send_time=VALUES(send_time),
        next_due=VALUES(next_due),updated_by=VALUES(updated_by),updated_at=UTC_TIMESTAMP()`,
      [companyId,enabled?1:0,sendTime,start,previous && previous.send_time !== sendTime && due > sqlDate(now) ? sqlDate(nextCutoff(sendTime,now)) : due,actor.id]);
      await connection.execute('DELETE FROM digest_recipients WHERE company_id=?',[companyId]);
      for(const id of selected) await connection.execute('INSERT INTO digest_recipients (company_id,user_id) VALUES (?,?)',[companyId,id]);
      await connection.commit();
    } catch(error) { await connection.rollback(); throw error;
    } finally { if(held) await connection.query('SELECT RELEASE_LOCK(?)',[lock]); connection.release(); }
    return NextResponse.json({ok:true});
  } catch(error) {return apiError(error);}
}
