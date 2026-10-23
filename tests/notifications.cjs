const {test}=require('node:test');
const assert=require('node:assert/strict');
const {loadTs}=require('./helpers.cjs');
const {notificationHtml,validateNotification}=loadTs('lib/notification-format.ts');
const db=loadTs('lib/mysql.ts');
const auth=loadTs('lib/server-auth.ts');
const route=loadTs('app/api/notifications/route.ts');
const {sendNotifications}=loadTs('lib/notification-worker.ts');
const draft={companyId:'a',requestId:'12345678-1234-1234-1234-123456789abc',subject:'Review images',message:'First line\n<script>bad</script>',recipientIds:['one','one']};
test('notification validates limits, deduplicates recipients and escapes message HTML',()=>{
  assert.deepEqual(validateNotification(draft).recipientIds,['one']);
  assert.throws(()=>validateNotification({...draft,subject:'hello\r\nBcc: other'}));
  assert.throws(()=>validateNotification({...draft,message:' '.repeat(20)}));
  assert.throws(()=>validateNotification({...draft,recipientIds:[]}));
  const html=notificationHtml('Company','Admin',draft.subject,draft.message);
  assert.ok(html.includes('First line<br>'));assert.ok(!html.includes('<script>'));assert.ok(html.includes('&lt;script&gt;'));
});
test('queue is admin/company scoped, rejects outsiders and makes same-request retry idempotent',async()=>{
  const oldSession=auth.requireSession,oldSchema=db.ensureSchema,oldTransaction=db.transaction;
  const oldUser=process.env.GMAIL_USER,oldPass=process.env.GMAIL_APP_PASSWORD;
  process.env.GMAIL_USER='fake@example.test';process.env.GMAIL_APP_PASSWORD='fake';
  let role='manager';const jobs=new Map(),recipients=new Set();
  auth.requireSession=async()=>({id:'admin',full_name:'Admin',email:'admin@example.test',globalAdmin:false,accesses:[{company_id:'a',role}]});
  db.ensureSchema=async()=>{};
  db.transaction=async callback=>callback({async query(sql,args){
    if(sql.includes('SELECT DISTINCT u.id')){assert.equal(args[0],'a');return [[{id:'one'}]];}
    return [[jobs.get(args[0])]];
  },async execute(sql,args){
    if(sql.includes('INSERT IGNORE INTO notification_jobs')){if(!jobs.has(args[0]))jobs.set(args[0],{company_id:args[1],actor_id:args[2],payload_hash:args[3]});}
    else recipients.add(args.join(':'));return [{}];
  }});
  const post=body=>route.POST(new Request('http://localhost/api/notifications',{method:'POST',headers:{origin:'http://localhost'},body:JSON.stringify(body)}));
  try{
    assert.equal((await post(draft)).status,403);role='admin';
    assert.equal((await post({...draft,companyId:'b'})).status,403);
    assert.equal((await post({...draft,recipientIds:['outsider']})).status,400);
    assert.equal((await post(draft)).status,200);assert.equal((await post(draft)).status,200);
    assert.equal(jobs.size,1);assert.equal(recipients.size,1);
    assert.equal((await post({...draft,message:'Changed after queued'})).status,409);
  }finally{auth.requireSession=oldSession;db.ensureSchema=oldSchema;db.transaction=oldTransaction;
    if(oldUser===undefined)delete process.env.GMAIL_USER;else process.env.GMAIL_USER=oldUser;
    if(oldPass===undefined)delete process.env.GMAIL_APP_PASSWORD;else process.env.GMAIL_APP_PASSWORD=oldPass;
  }
});
test('notification worker rechecks access, sends privately and never resends accepted/uncertain messages',async()=>{
  const original=db.getPool;let mode='success';const sent=[];
  const jobs=[{job_id:'job',user_id:'one',company_id:'a',actor_id:'admin',sender_name:'Admin',subject:'Hello',message:'Message',company_name:'Company',status:'pending',attempts:0},{job_id:'job',user_id:'removed',company_id:'a',actor_id:'admin',status:'pending',attempts:0}];
  const connection={release(){},async query(sql,args){
    if(sql.includes('GET_LOCK'))return [[{acquired:1}]];
    if(sql.includes('RELEASE_LOCK'))return [[]];
    if(sql.includes('FROM notification_deliveries'))return [jobs.filter(j=>['pending','failed'].includes(j.status)&&j.attempts<3).map(j=>({...j}))];
    if(sql.includes('SELECT a.role'))return [[{role:'admin'}]];
    if(sql.includes('SELECT DISTINCT u.email')){assert.equal(args[0],'a');return [args[1]==='one'?[{email:'one@example.test'}]:[]];}
    throw Error(sql);
  },async execute(sql,args=[]){
    const item=jobs.find(j=>j.user_id===args[args.length-1]);
    if(sql.includes("SET status='sending'")){item.status='sending';item.attempts++;}
    else if(sql.includes("SET status='sent'"))item.status='sent';
    else if(sql.includes("SET status='skipped'"))item.status='skipped';
    else if(sql.includes('SET status=?'))item.status=args[0];
    return [{}];
  }};
  db.getPool=()=>({getConnection:async()=>connection});
  const transport={async sendMail(mail){if(mode==='timeout')throw Object.assign(Error('timeout'),{code:'ETIMEDOUT'});sent.push(mail);}};
  try{
    await sendNotifications(transport);assert.equal(sent.length,1);assert.equal(jobs[1].status,'skipped');
    assert.equal(sent[0].to.address,'one@example.test');assert.equal(sent[0].cc,undefined);assert.ok(sent[0].html.includes('TEAM NOTIFICATION'));
    await sendNotifications(transport);assert.equal(sent.length,1);
    jobs[0].status='pending';mode='timeout';await sendNotifications(transport);assert.equal(jobs[0].status,'uncertain');
    mode='success';await sendNotifications(transport);assert.equal(sent.length,1);
  }finally{db.getPool=original;}
});
