const {test}=require('node:test');
const assert=require('node:assert/strict');
const {loadTs}=require('./helpers.cjs');
const {nextCutoff,sqlDate,formatDigest,formatDigestHtml,visibleEvents,summarizeDigest,startOfIndiaDay}=loadTs('lib/digest-format.ts');
const {activityReference,resolveLegacyReference}=loadTs('lib/activity-reference.ts');
const {logActivity}=loadTs('lib/activity-log.ts');
const db=loadTs('lib/mysql.ts');
const mail=require('nodemailer').default;
const {runDigestTick}=loadTs('lib/digest-worker.ts');

test('email settings reject non-admins, other companies, cross-site changes and invalid times',async()=>{
  const auth=loadTs('lib/server-auth.ts');
  const route=loadTs('app/api/digest-settings/route.ts');
  const original=auth.requireSession;
  let role='manager';
  auth.requireSession=async()=>({id:'one',email:'one@example.test',full_name:'One',globalAdmin:false,accesses:[{company_id:'company',role}]});
  try {
    assert.equal((await route.GET(new Request('http://localhost/api/digest-settings?companyId=company'))).status,403);
    role='admin';
    assert.equal((await route.GET(new Request('http://localhost/api/digest-settings?companyId=other'))).status,403);
    const post=(body,origin='http://localhost')=>route.POST(new Request('http://localhost/api/digest-settings',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(body)}));
    assert.equal((await post({companyId:'company',enabled:false,sendTime:'19:00'},'https://attacker.test')).status,403);
    assert.equal((await post({companyId:'company',enabled:false,sendTime:'24:30'})).status,400);
    assert.equal((await post({companyId:'other',enabled:false,sendTime:'19:00'})).status,403);
  }finally{auth.requireSession=original;}
});

test('IST cutoffs handle midnight, exact cutoff and year rollover without overlap',()=>{
  assert.equal(sqlDate(startOfIndiaDay(new Date('2026-09-23T17:03:32Z'))),'2026-09-22 18:30:00.000');
  assert.equal(sqlDate(nextCutoff('19:00',new Date('2026-12-31T13:29:59Z'))),'2026-12-31 13:30:00.000');
  assert.equal(sqlDate(nextCutoff('19:00',new Date('2026-12-31T13:30:00Z'))),'2027-01-01 13:30:00.000');
  assert.equal(sqlDate(nextCutoff('00:00',new Date('2026-12-31T19:00:00Z'))),'2027-01-01 18:30:00.000');
  assert.throws(()=>nextCutoff('24:00',new Date()));
});
const events=[
  {actor_id:'one',actor_name:'User One',module_name:'images',action:'create',quantity:2,reference:'SKU SKU-ONE',occurred_at:'2026-09-23 10:00:00.000'},
  {actor_id:'two',actor_name:'User Two',module_name:'skus',action:'import',quantity:8,reference:'SKU PRIVATE-TWO',occurred_at:'2026-09-23 11:00:00.000'},
];
test('summary combines all image and content activity per SKU without a 100-event cutoff',()=>{
  const input=Array.from({length:105},(_,index)=>({...events[0],quantity:1,reference:`SKU ABC · Amazon · image-${index}.jpg`,action:'approved'}));
  input.push({...events[0],module_name:'cms_content',action:'update',quantity:1,reference:'SKU ABC · Amazon · Description'});
  const groups=summarizeDigest(input);
  assert.equal(groups[0].items.size,1);
  const item=groups[0].items.get('SKU ABC');
  assert.equal(item.total,106);assert.equal(item.actions.get('Image Management — Approved'),105);
  assert.equal(item.actions.get('Content Management — Updated'),1);
  const text=formatDigest('Company','2026-09-22 13:30:00.000','2026-09-23 13:30:00.000',input,true);
  assert.ok(text.includes('SKU ABC (106)'));assert.ok(!text.includes('.jpg'));
});
test('email uses frontend labels, escapes HTML and hides unresolved internal IDs',()=>{
  const html=formatDigestHtml('<Company>','2026-09-22 13:30:00.000','2026-09-23 13:30:00.000',[
    {...events[0],actor_name:'<script>alert(1)</script>',reference:'SKU ABC · Amazon · front.jpg · <script>alert(1)</script>'},
    {...events[1],module_name:'cms_content',reference:'d73cc3a4-7a31-460f-b43b-dfa8d7471662'},
  ],true);
  assert.ok(html.includes('Content Management'));assert.ok(html.includes('SKU ABC'));
  assert.ok(!html.includes('cms_content'));assert.ok(!html.includes('d73cc3a4'));
  assert.ok(!html.includes('<script>'));assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('&lt;Company&gt;'));
});
test('SKU lookup is company-scoped and image snapshots retain platform and filename',async()=>{
  const connection={execute:async(sql,args)=>{assert.deepEqual(args,['sku-id','company']);return [[{sku_code:'ABC-12',description:'Mixer tap'}]];}};
  assert.equal(await activityReference(connection,'company',{sku_id:'sku-id',platform:'amazon',file_name:'front.jpg'}),'SKU ABC-12 · Amazon · front.jpg · Mixer tap');
  assert.equal(await resolveLegacyReference({execute:async()=>[[]]},'company','d73cc3a4-7a31-460f-b43b-dfa8d7471662'),'Record details unavailable');
});
test('private digest isolates immutable user IDs and includes only own references',()=>{
  const own=visibleEvents(events,'one',false);
  assert.equal(own.length,1);
  const text=formatDigest('Company','2026-09-22 13:30:00.000','2026-09-23 13:30:00.000',own,false);
  assert.ok(text.includes('SKU-ONE'));assert.ok(!text.includes('PRIVATE-TWO'));assert.ok(!text.includes('User Two'));
  assert.equal(visibleEvents(events,'admin',true).length,2);
});
test('activity stores authenticated ID/name using the supplied transaction, and propagates failure',async()=>{
  let saved;
  await logActivity({execute:async(sql,args)=>{saved=args;}},{id:'one',full_name:'User One',email:'one@test'},'company','images','approved','sku');
  assert.deepEqual(saved.slice(1),['company','one','User One','images','approved','sku',1]);
  await assert.rejects(logActivity({execute:async()=>{throw Error('rollback');}},{id:'one',full_name:null,email:'one@test'},'company','images','approved','sku'),/rollback/);
});

test('worker scopes recipients, records acceptance, deduplicates, retries rejection and quarantines uncertainty',async()=>{
  const oldPool=db.getPool,oldTransport=mail.createTransport;
  const oldUser=process.env.GMAIL_USER,oldPassword=process.env.GMAIL_APP_PASSWORD;
  process.env.GMAIL_USER='sender@example.test';process.env.GMAIL_APP_PASSWORD='fake';
  let lock=1,mode='success',advanced=0;
  const sent=[],deliveries=new Map();
  const config={company_id:'company',name:'Company',window_start:'2026-09-22 13:30:00.000',next_due:'2026-09-23 13:30:00.000',send_time:'19:00'};
  const connection={release(){},async query(sql,args){
    if(sql.includes('FROM notification_deliveries'))return [[]];
    if(sql.includes('GET_LOCK'))return [[{acquired:lock}]];
    if(sql.includes('RELEASE_LOCK'))return [[{released:1}]];
    if(sql.includes('JOIN companies'))return [[config]];
    if(sql.includes('SELECT DISTINCT u.id')){assert.ok(sql.includes('JOIN digest_recipients'));return [[{id:'one'},{id:'admin'}]];}
    if(sql.includes('FROM activity_events')){assert.deepEqual(args,['company',config.window_start,config.next_due]);return [events];}
    if(sql.includes('SELECT u.email')){assert.ok(sql.includes('JOIN digest_recipients'));return [[{id:args[0],email:args[0]+'@example.test',role:args[0]==='admin'?'manager,admin':'image_executive'}]];}
    if(sql.includes('SELECT * FROM digest_deliveries'))return [[{...deliveries.get(args[1])}]];
    throw Error('Unexpected SQL '+sql);
  },async execute(sql,args=[]){
    if(sql.includes('INSERT IGNORE INTO digest_deliveries')){if(!deliveries.has(args[2]))deliveries.set(args[2],{id:args[0],user:args[2],status:'pending',attempts:0});}
    else if(sql.includes("SET status='uncertain'")){for(const d of deliveries.values())if(d.status==='sending')d.status='uncertain';}
    else if(sql.includes("SET status='sending'")){const d=[...deliveries.values()].find(d=>d.id===args[1]);d.status='sending';d.attempts++;}
    else if(sql.includes("SET status='sent'")){[...deliveries.values()].find(d=>d.id===args[0]).status='sent';}
    else if(sql.includes('SET status=?')){[...deliveries.values()].find(d=>d.id===args[2]).status=args[0];}
    else if(sql.includes('UPDATE digest_settings'))advanced++;
    return [{}];
  }};
  db.getPool=()=>({getConnection:async()=>connection,execute:async()=>[{}],query:async()=>[[{company_id:'company'}]]});
  mail.createTransport=()=>({close(){},async sendMail(message){
    if(mode==='reject')throw Object.assign(Error('secret server text'),{code:'EAUTH',responseCode:535});
    if(mode==='unknown')throw Object.assign(Error('timeout'),{code:'ETIMEDOUT'});
    sent.push(message);
  }});
  try{
    await runDigestTick();assert.equal(sent.length,2);
    assert.ok(!sent[0].text.includes('PRIVATE-TWO'));assert.ok(sent[1].text.includes('PRIVATE-TWO'));
    assert.equal(sent[0].to.address,'one@example.test');assert.equal(sent[0].cc,undefined);
    await runDigestTick();assert.equal(sent.length,2);
    deliveries.clear();mode='reject';advanced=0;
    await runDigestTick();assert.equal(advanced,0);
    await runDigestTick();await runDigestTick();assert.equal(advanced,1);
    assert.equal(deliveries.get('one').attempts,3);
    deliveries.clear();mode='unknown';await runDigestTick();assert.equal(deliveries.get('one').status,'uncertain');
    mode='success';await runDigestTick();assert.equal(sent.length,2);
    deliveries.clear();lock=0;await runDigestTick();assert.equal(deliveries.size,0);
  }finally{db.getPool=oldPool;mail.createTransport=oldTransport;
    if(oldUser===undefined)delete process.env.GMAIL_USER;else process.env.GMAIL_USER=oldUser;
    if(oldPassword===undefined)delete process.env.GMAIL_APP_PASSWORD;else process.env.GMAIL_APP_PASSWORD=oldPassword;
  }
});
