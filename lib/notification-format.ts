const escape = (value:string) => value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
export function notificationHtml(company:string,sender:string,subject:string,message:string) {
  return `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#f1f5f9;font-family:Arial,sans-serif;color:#172033"><table role="presentation" width="100%"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="640" cellpadding="0" cellspacing="0" style="width:100%;max-width:640px;background:#ffffff;border:1px solid #e2e8f0"><tr><td style="padding:24px;background:#0f2747;color:white"><div style="font-size:12px;color:#93c5fd">TEAM NOTIFICATION</div><h1 style="font-size:22px;margin:10px 0 0">${escape(company)}</h1></td></tr><tr><td style="padding:24px;overflow-wrap:anywhere"><h2 style="font-size:20px;margin:0 0 18px">${escape(subject)}</h2><div style="font-size:15px;line-height:1.7">${escape(message).replace(/\r?\n/g,'<br>')}</div></td></tr><tr><td style="padding:16px 24px;background:#f8fafc;font-size:12px;color:#64748b">Sent by ${escape(sender)} · ERP Notification</td></tr></table></td></tr></table></body></html>`;
}
export function validateNotification(body:any) {
  const {requestId,subject,message,recipientIds}=body;
  if(typeof requestId!=='string'||!/^[a-f0-9-]{36}$/i.test(requestId)) throw new Error('Invalid message request.');
  if(typeof subject!=='string'||!subject.trim()||subject.length>200||/[\r\n]/.test(subject)) throw new Error('Enter a subject of 1–200 characters.');
  if(typeof message!=='string'||!message.trim()||message.length>10000)throw new Error('Enter a message of 1–10,000 characters.');
  if(!Array.isArray(recipientIds)||!recipientIds.length||recipientIds.length>500||recipientIds.some(id=>typeof id!=='string'||!id||id.length>36))throw new Error('Select 1–500 recipients.');
  return {requestId,subject:subject.trim(),message:message.trim(),recipientIds:[...new Set<string>(recipientIds)].sort()};
}
