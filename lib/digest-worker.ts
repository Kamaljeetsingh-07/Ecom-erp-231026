import nodemailer from 'nodemailer';
import { randomUUID } from 'crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { getPool } from './mysql';
import { DigestEvent, formatDigest, formatDigestHtml, nextCutoff, sqlDate, utcDate, visibleEvents } from './digest-format';
import { resolveLegacyReference } from './activity-reference';
import { sendNotifications } from './notification-worker';

export function gmailConfigured() { return !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD); }
export async function runDigestTick() {
  const pool = getPool();
  await pool.execute('INSERT INTO digest_worker_status (id,last_seen) VALUES (1,UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE last_seen=UTC_TIMESTAMP()');
  if (!gmailConfigured()) return;
  const transport = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true,
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, '') },
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 45000,
    disableFileAccess: true, disableUrlAccess: true });
  const [settings] = await pool.query<RowDataPacket[]>('SELECT company_id FROM digest_settings WHERE enabled=1 AND next_due <= UTC_TIMESTAMP(3)');
  for (const setting of settings) {
    const connection = await pool.getConnection();
    const lock = `digest:${setting.company_id}`;
    let held = false;
    try {
      const [locks] = await connection.query<RowDataPacket[]>('SELECT GET_LOCK(?,0) AS acquired', [lock]);
      held = locks[0].acquired === 1;
      if (!held) continue;
      const [rows] = await connection.query<RowDataPacket[]>(`SELECT s.*, c.name FROM digest_settings s JOIN companies c ON c.id=s.company_id
        WHERE s.company_id=? AND s.enabled=1 AND s.next_due <= UTC_TIMESTAMP(3)`, [setting.company_id]);
      const config = rows[0];
      if (!config) continue;
      const companyId = config.company_id;
      const end = config.next_due;
      // A previous process may have stopped after Gmail accepted the message.
      // Never automatically resend an uncertain delivery.
      await connection.execute(`UPDATE digest_deliveries SET status='uncertain', error_code='WORKER_INTERRUPTED', updated_at=UTC_TIMESTAMP()
        WHERE company_id=? AND status='sending'`, [companyId]);
      const [users] = await connection.query<RowDataPacket[]>(`SELECT DISTINCT u.id FROM app_users u
        JOIN user_company_access a ON a.user_id=u.id JOIN digest_recipients r ON r.company_id=a.company_id AND r.user_id=u.id WHERE a.company_id=? AND u.is_active=1`, [companyId]);
      const [events] = await connection.query<RowDataPacket[]>(`SELECT * FROM activity_events WHERE company_id=? AND occurred_at >= ? AND occurred_at < ? ORDER BY occurred_at,id`, [companyId, config.window_start, end]);
      const references = new Map<string,string>();
      for (const event of events) {
        if (!references.has(event.reference)) references.set(event.reference, await resolveLegacyReference(connection, companyId, event.reference));
        event.reference = references.get(event.reference)!;
      }
      let retryPending = false;
      for (const user of users) {
        // Recheck current membership/role immediately before preparing each private email.
        const [access] = await connection.query<RowDataPacket[]>(`SELECT u.email,u.id,a.role FROM app_users u JOIN user_company_access a ON a.user_id=u.id
          JOIN digest_recipients r ON r.company_id=a.company_id AND r.user_id=u.id WHERE u.id=? AND a.company_id=? AND u.is_active=1`, [user.id, companyId]);
        if (!access.length) continue;
        const recipient = access[0].email;
        const admin = access.some(a => String(a.role).split(',').map(r => r.trim()).includes('admin'));
        await connection.execute(`INSERT IGNORE INTO digest_deliveries (id,company_id,user_id,window_start,window_end,recipient,status,updated_at)
          VALUES (?,?,?,?,?,?,'pending',UTC_TIMESTAMP())`, [randomUUID(), companyId, user.id, config.window_start, end, recipient]);
        const [deliveries] = await connection.query<RowDataPacket[]>('SELECT * FROM digest_deliveries WHERE company_id=? AND user_id=? AND window_end=?', [companyId,user.id,end]);
        const delivery = deliveries[0];
        if (!['pending','failed'].includes(delivery.status) || delivery.attempts >= 3) continue;
        const text = formatDigest(config.name, config.window_start, end, visibleEvents(events as DigestEvent[], user.id, admin), admin);
        const html = formatDigestHtml(config.name, config.window_start, end, visibleEvents(events as DigestEvent[], user.id, admin), admin);
        await connection.execute(`UPDATE digest_deliveries SET status='sending', recipient=?, attempts=attempts+1, updated_at=UTC_TIMESTAMP() WHERE id=?`, [recipient,delivery.id]);
        let accepted = false;
        try {
          await transport.sendMail({ from: { name: 'ERP Activity', address: process.env.GMAIL_USER! }, to: { address: recipient, name: '' },
            subject: `${config.name} | ${admin ? 'Team' : 'Your'} activity | ${utcDate(end).toLocaleDateString('en-IN', {timeZone:'Asia/Kolkata'})}`,
            text, html, messageId: `<${delivery.id}@erp-digest.local>` });
          accepted = true;
          await connection.execute(`UPDATE digest_deliveries SET status='sent', error_code=NULL, updated_at=UTC_TIMESTAMP() WHERE id=?`, [delivery.id]);
        } catch (error: any) {
          const definitelyRejected = !accepted && (Number(error.responseCode) >= 400 || ['EAUTH','ECONNECTION','EDNS'].includes(error.code));
          const status = definitelyRejected ? 'failed' : 'uncertain';
          const safeCode = accepted ? 'STATUS_WRITE_FAILED' : String(error.code || 'DELIVERY_UNKNOWN').replace(/[^A-Z0-9_]/gi,'').slice(0,80);
          await connection.execute('UPDATE digest_deliveries SET status=?,error_code=?,updated_at=UTC_TIMESTAMP() WHERE id=?', [status,safeCode,delivery.id]);
          if (definitelyRejected && delivery.attempts + 1 < 3) retryPending = true;
        }
        await connection.execute('UPDATE digest_worker_status SET last_seen=UTC_TIMESTAMP() WHERE id=1');
      }
      if (!retryPending) await connection.execute('UPDATE digest_settings SET window_start=?,next_due=? WHERE company_id=?',
        [end, sqlDate(nextCutoff(config.send_time, utcDate(end))), companyId]);
    } finally {
      if (held) await connection.query('SELECT RELEASE_LOCK(?)', [lock]);
      connection.release();
    }
  }
  await sendNotifications(transport);
  transport.close();
}
