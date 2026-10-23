import { NextResponse } from 'next/server';
import { ensureSchema, getPool, query } from '@/lib/mysql';
import { apiError, HttpError, requireModule, requireSession, roleList } from '@/lib/server-auth';
import { reportWindow } from '@/lib/activity-report';
import { resolveLegacyReference } from '@/lib/activity-reference';
import { canModule } from '@/lib/module-permissions';

export async function GET(request: Request) {
  try {
    const actor = await requireSession(request);
    const params = new URL(request.url).searchParams;
    const companyId = params.get('companyId');
    requireModule(actor, companyId, 'reports');
    let window;
    try { window = reportWindow(params.get('start') || '', params.get('end') || ''); }
    catch (error) { throw new HttpError(400, (error as Error).message); }
    const team = actor.accesses.some(access => access.company_id === companyId && canModule({ roles: roleList(access.role), modulePermissions: access.module_permissions }, 'reports', 'view_all'));
    await ensureSchema();
    const [events] = await query(`SELECT id,actor_id,actor_name,module_name,action,quantity,reference,occurred_at,details
      FROM activity_events WHERE company_id=? AND occurred_at>=? AND occurred_at<?${team ? '' : ' AND actor_id=?'}
      ORDER BY occurred_at DESC,id DESC LIMIT 20001`, [companyId, window.from, window.until, ...team ? [] : [actor.id]]);
    if (events.length > 20000) throw new HttpError(400, 'This period contains over 20,000 events. Select a shorter date range to view and export a complete report.');
    const references = new Map<string, string>();
    for (const event of events) {
      if (!references.has(event.reference)) references.set(event.reference, await resolveLegacyReference(getPool(), companyId!, event.reference));
      event.reference = references.get(event.reference);
    }
    return NextResponse.json({ events, team }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (!(error instanceof HttpError)) {
      // Do not print SQL, parameters, user details or credentials into logs.
      const code = String((error as { code?: string })?.code || 'UNKNOWN').replace(/[^A-Z0-9_]/gi, '').slice(0, 80);
      console.error('[activity-reports] Request failed:', code);
      if (['ER_BAD_FIELD_ERROR', 'ER_NO_SUCH_TABLE'].includes(code)) return apiError(new HttpError(500,
        'Activity report database setup is incomplete. Restart the updated app to run its database upgrade. If it still fails, ask the administrator to check the server log.'));
      if (['ER_TABLEACCESS_DENIED_ERROR', 'ER_DBACCESS_DENIED_ERROR'].includes(code)) return apiError(new HttpError(500,
        'The database account cannot read or upgrade the activity report tables. Ask the database administrator to check its permissions, then restart the app.'));
    }
    return apiError(error);
  }
}
