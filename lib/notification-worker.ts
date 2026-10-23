import type { Transporter } from 'nodemailer';
import type { RowDataPacket } from 'mysql2/promise';
import { getPool } from './mysql';
import { notificationHtml } from './notification-format';

export async function sendNotifications(transport:Transporter) {
  const connection=await getPool().getConnection();let held=false;
  try {
    const [locks]=await connection.query<RowDataPacket[]>('SELECT GET_LOCK(?,0) AS acquired',['erp-notification-worker']);
    held=locks[0].acquired===1;if(!held)return;
    await connection.execute("UPDATE notification_deliveries SET status='uncertain',error_code='WORKER_INTERRUPTED',updated_at=UTC_TIMESTAMP() WHERE status='sending'");
    const [pending]=await connection.query<RowDataPacket[]>(`SELECT d.*,j.company_id,j.actor_id,j.sender_name,j.subject,j.message,c.name AS company_name FROM notification_deliveries d
      JOIN notification_jobs j ON j.id=d.job_id JOIN companies c ON c.id=j.company_id
      WHERE d.status IN ('pending','failed') AND d.attempts<3 ORDER BY j.created_at LIMIT 100`);
    for(const job of pending) {
      const [senderAccess]=await connection.query<RowDataPacket[]>('SELECT a.role FROM user_company_access a JOIN app_users u ON u.id=a.user_id WHERE a.company_id=? AND a.user_id=? AND u.is_active=1',[job.company_id,job.actor_id]);
      const [recipients]=await connection.query<RowDataPacket[]>('SELECT DISTINCT u.email FROM app_users u JOIN user_company_access a ON a.user_id=u.id WHERE a.company_id=? AND u.id=? AND u.is_active=1',[job.company_id,job.user_id]);
      if(!recipients.length||!senderAccess.some(row=>String(row.role).split(',').map(r=>r.trim()).includes('admin'))) {
        await connection.execute("UPDATE notification_deliveries SET status='skipped',error_code='ACCESS_REMOVED',updated_at=UTC_TIMESTAMP() WHERE job_id=? AND user_id=?",[job.job_id,job.user_id]);continue;
      }
      await connection.execute("UPDATE notification_deliveries SET status='sending',attempts=attempts+1,updated_at=UTC_TIMESTAMP() WHERE job_id=? AND user_id=?",[job.job_id,job.user_id]);
      let accepted=false;
      try {
        await transport.sendMail({from:{name:'ERP Notification',address:process.env.GMAIL_USER!},to:{name:'',address:recipients[0].email},subject:job.subject,
          text:`${job.company_name}\n\n${job.subject}\n\n${job.message}\n\nSent by ${job.sender_name}`,html:notificationHtml(job.company_name,job.sender_name,job.subject,job.message),messageId:`<${job.job_id}.${job.user_id}@erp-notify.local>`});
        accepted=true;
        await connection.execute("UPDATE notification_deliveries SET status='sent',error_code=NULL,updated_at=UTC_TIMESTAMP() WHERE job_id=? AND user_id=?",[job.job_id,job.user_id]);
      }catch(error:any){
        const rejected=!accepted&&(Number(error.responseCode)>=400||['EAUTH','ECONNECTION','EDNS'].includes(error.code));
        await connection.execute('UPDATE notification_deliveries SET status=?,error_code=?,updated_at=UTC_TIMESTAMP() WHERE job_id=? AND user_id=?',[rejected?'failed':'uncertain',accepted?'STATUS_WRITE_FAILED':String(error.code||'DELIVERY_UNKNOWN').replace(/[^A-Z0-9_]/gi,'').slice(0,80),job.job_id,job.user_id]);
      }
      await connection.execute('UPDATE digest_worker_status SET last_seen=UTC_TIMESTAMP() WHERE id=1');
    }
  }finally{try{if(held)await connection.query('SELECT RELEASE_LOCK(?)',['erp-notification-worker']);}finally{connection.release();}}
}
