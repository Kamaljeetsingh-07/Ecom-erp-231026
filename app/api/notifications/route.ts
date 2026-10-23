import { NextResponse } from 'next/server';
import { createHash } from 'crypto';
import { ensureSchema, query, transaction } from '@/lib/mysql';
import {
  apiError,
  HttpError,
  requireSession,
  requireCompanyAdmin,
} from '@/lib/server-auth';
import { validateNotification } from '@/lib/notification-format';
import type { RowDataPacket } from 'mysql2/promise';

export async function GET(request: Request) {
  try {
    const actor = await requireSession(request);
    const companyId = new URL(request.url).searchParams.get('companyId');

    requireCompanyAdmin(actor, companyId);
    await ensureSchema();

    const [history] = await query(
      `SELECT j.id,j.subject,j.created_at,d.status,COUNT(*) AS total
       FROM notification_jobs j
       JOIN notification_deliveries d ON d.job_id=j.id
       WHERE j.company_id=?
       GROUP BY j.id,j.subject,j.created_at,d.status
       ORDER BY j.created_at DESC
       LIMIT 100`,
      [companyId]
    );

    return NextResponse.json(
      { history },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireSession(request);
    const body = await request.json();

    requireCompanyAdmin(actor, body.companyId);

    let draft: ReturnType<typeof validateNotification>;

    try {
      draft = validateNotification(body);
    } catch (error: any) {
      throw new HttpError(400, error.message);
    }

    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
      throw new HttpError(400, 'Configure Gmail first.');
    }

    await ensureSchema();

    const hash = createHash('sha256')
      .update(
        JSON.stringify([
          body.companyId,
          draft.subject,
          draft.message,
          draft.recipientIds,
        ])
      )
      .digest('hex');

    await transaction(async connection => {
      const [users] = await connection.query<RowDataPacket[]>(
        `SELECT DISTINCT u.id
         FROM app_users u
         JOIN user_company_access a ON a.user_id=u.id
         WHERE a.company_id=? AND u.is_active=1`,
        [body.companyId]
      );

      if (
        draft.recipientIds.some(id => !users.some(user => user.id === id))
      ) {
        throw new HttpError(
          400,
          'Recipients must be active users of this company.'
        );
      }

      await connection.execute(
        `INSERT IGNORE INTO notification_jobs
         (id,company_id,actor_id,payload_hash,subject,message,sender_name,created_at)
         VALUES (?,?,?,?,?,?,?,UTC_TIMESTAMP())`,
        [
          draft.requestId,
          body.companyId,
          actor.id,
          hash,
          draft.subject,
          draft.message,
          actor.full_name || actor.email,
        ]
      );

      const [jobs] = await connection.query<RowDataPacket[]>(
        `SELECT actor_id,company_id,payload_hash
         FROM notification_jobs
         WHERE id=?
         FOR UPDATE`,
        [draft.requestId]
      );

      if (
        jobs[0].actor_id !== actor.id ||
        jobs[0].company_id !== body.companyId ||
        jobs[0].payload_hash !== hash
      ) {
        throw new HttpError(
          409,
          'This request was already used for a different message. Start a new message.'
        );
      }

      for (const id of draft.recipientIds) {
        await connection.execute(
          `INSERT IGNORE INTO notification_deliveries
           (job_id,user_id,updated_at)
           VALUES (?,?,UTC_TIMESTAMP())`,
          [draft.requestId, id]
        );
      }
    });

    return NextResponse.json({
      queued: true,
      id: draft.requestId,
    });
  } catch (error) {
    return apiError(error);
  }
}