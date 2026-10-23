'use client';
import { useCallback,useEffect,useRef,useState } from 'react';
import { useApp } from '@/lib/app-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card,CardContent,CardHeader,CardTitle } from '@/components/ui/card';
import { MailRecipientPicker,MailUser } from '@/components/mail-recipient-picker';
import { notificationHtml } from '@/lib/notification-format';
function requestId(){const hex=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;}
export function NotifyMail(){const {currentCompanyId}=useApp();return <Composer key={currentCompanyId} companyId={currentCompanyId}/>;}
function Composer({companyId}:{companyId:string|null}) {
  const [users,setUsers]=useState<MailUser[]>([]),[selected,setSelected]=useState<string[]>([]);
  const [subject,setSubject]=useState(''),[message,setMessage]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false),[ready,setReady]=useState(false),[configured,setConfigured]=useState(false),[history,setHistory]=useState<any[]>([]);
  const [preview,setPreview]=useState(false);
  const [branding,setBranding]=useState({company:'',sender:''});
  const submission=useRef<{key:string;id:string}|null>(null);
  const load=useCallback(async(signal?:AbortSignal)=>{
    if(!companyId)return;
    try{
      const [settingsResponse,historyResponse]=await Promise.all([fetch(`/api/digest-settings?companyId=${encodeURIComponent(companyId)}`,{signal}),fetch(`/api/notifications?companyId=${encodeURIComponent(companyId)}`,{signal})]);
      const [settings,result]=await Promise.all([settingsResponse.json(),historyResponse.json()]);
      if(!settingsResponse.ok||!historyResponse.ok)throw new Error(settings.error||result.error||'Unable to load notifications.');
      setUsers(settings.users);setConfigured(settings.configured);setHistory(result.history);setReady(true);
      setBranding({company:settings.companyName,sender:settings.senderName});
    }catch(error:any){if(error.name!=='AbortError')setError(error.message);}
  },[companyId]);
  useEffect(()=>{const c=new AbortController();void load(c.signal);return()=>c.abort();},[load]);
  async function send(event:React.FormEvent){
    event.preventDefault();setBusy(true);setError('');setNotice('');
    const key=JSON.stringify([companyId,subject,message,[...selected].sort()]);
    if(submission.current?.key!==key)submission.current={key,id:requestId()};
    try{
      const response=await fetch('/api/notifications',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({companyId,subject,message,recipientIds:selected,requestId:submission.current.id})});
      const result=await response.json();if(!response.ok)throw new Error(result.error||'Message could not be queued.');
      setNotice(`Notification queued for ${selected.length} users. The mail worker will send it; check delivery status below.`);
      setSubject('');setMessage('');setSelected([]);setPreview(false);submission.current=null;await load();
    }catch(error:any){setError(`${error.message} Your draft is preserved; retrying the same message will not queue it twice.`);}finally{setBusy(false);}
  }
  return <Card><CardHeader><CardTitle>Notify mail</CardTitle></CardHeader><CardContent className="space-y-4">
    <p className="text-sm text-muted-foreground">Write a notification and send a separate styled email to selected active users in this company. These recipients do not change your daily email schedule.</p>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}{notice&&<p role="status" className="text-sm text-success">{notice}</p>}
    {!ready?<Button variant="outline" onClick={()=>void load()}>Load recipients</Button>:<form onSubmit={send} className="space-y-4">
      <MailRecipientPicker users={users} selected={selected} onChange={setSelected} disabled={busy}/>
      <label className="block space-y-1 text-sm font-medium">Subject<Input required maxLength={200} value={subject} disabled={busy} onChange={event=>setSubject(event.target.value)} placeholder="e.g. Complete pending image reviews today"/></label>
      <label className="block space-y-1 text-sm font-medium">Message<textarea required maxLength={10000} rows={7} value={message} disabled={busy} onChange={event=>setMessage(event.target.value)} className="w-full rounded-md border bg-background p-3 font-normal" placeholder="Write your message here. Line breaks are kept in the email."/></label>
      <div className="flex flex-wrap items-center gap-2"><Button type="button" variant="outline" onClick={()=>setPreview(!preview)}>{preview?'Hide preview':'Preview email'}</Button><Button type="submit" disabled={busy||!configured||!selected.length||!subject.trim()||!message.trim()}>{busy?'Queueing…':`Send notification (${selected.length})`}</Button><span className="text-xs text-muted-foreground">{configured?'Requires the local mail worker to be running.':'Gmail configuration required.'}</span></div>
      {preview&&<iframe title="Notification email preview" sandbox="" srcDoc={notificationHtml(branding.company,branding.sender,subject,message)} className="h-[480px] w-full rounded border bg-white"/>}
    </form>}
    <div className="flex items-center justify-between"><h3 className="font-semibold">Recent notifications</h3><Button variant="outline" size="sm" disabled={busy} onClick={()=>void load()}>Refresh status</Button></div>
    <p className="text-xs text-muted-foreground">Pending messages wait for the worker. Failed deliveries retry up to three times; uncertain deliveries are not automatically resent.</p>
    <div className="overflow-auto rounded border"><table className="w-full min-w-[450px] text-left text-sm"><thead className="bg-muted"><tr><th className="p-3">Subject</th><th className="p-3">Status</th><th className="p-3">Users</th></tr></thead><tbody>{history.map(row=><tr key={`${row.id}-${row.status}`} className="border-t"><td className="p-3">{row.subject}</td><td className="p-3">{row.status}</td><td className="p-3">{row.total}</td></tr>)}{!history.length&&<tr><td colSpan={3} className="p-5 text-center text-muted-foreground">No notifications yet.</td></tr>}</tbody></table></div>
  </CardContent></Card>;
}
