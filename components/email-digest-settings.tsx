'use client';
import { useCallback, useEffect, useState } from 'react';
import { Mail, RefreshCw } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { MailRecipientPicker } from '@/components/mail-recipient-picker';

function india(value?: string) { return value ? new Date(value.replace(' ','T')+'Z').toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}) : 'Not available'; }
export function EmailDigestSettings() {
  const { currentCompanyId } = useApp();
  return <DigestCompany key={currentCompanyId} companyId={currentCompanyId} />;
}
function DigestCompany({companyId}:{companyId:string|null}) {
  const [data,setData]=useState<any>(null);
  const [enabled,setEnabled]=useState(false);
  const [recipientIds,setRecipientIds]=useState<string[]>([]);
  const [time,setTime]=useState('19:00');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const load=useCallback(async (signal?:AbortSignal) => {
    if(!companyId)return;
    setError('');
    try {
      const response=await fetch(`/api/digest-settings?companyId=${encodeURIComponent(companyId)}`,{signal});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error || 'Could not load email settings.');
      setData(result);setEnabled(!!result.settings.enabled);setTime(result.settings.send_time);
      setRecipientIds(result.recipientIds.filter((id:string)=>result.users.some((user:any)=>user.id===id)));
    }catch(error:any){if(error.name!=='AbortError')setError(error.message);}
  },[companyId]);
  useEffect(()=>{const controller=new AbortController();void load(controller.signal);return()=>controller.abort();},[load]);
  async function save(event:React.FormEvent) {
    event.preventDefault();setBusy(true);setError('');setMessage('');
    try {
      const response=await fetch('/api/digest-settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({companyId,enabled,sendTime:time,recipientIds})});
      const result=await response.json();if(!response.ok)throw new Error(result.error || 'Could not save email settings.');
      setMessage('Email schedule saved.');await load();
    }catch(error:any){setError(error.message);}finally{setBusy(false);}
  }
  return <Card>
    <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2"><CardTitle className="flex items-center gap-2"><Mail className="h-5 w-5"/>Daily activity email</CardTitle><Button variant="outline" size="sm" disabled={busy} onClick={()=>void load()}><RefreshCw className="mr-2 h-4 w-4"/>Refresh status</Button></CardHeader>
    <CardContent className="space-y-4">
      <p className="text-sm text-muted-foreground">Only selected users receive daily emails. Selected admins get the company team summary; other selected users get only their own activity. Unselected users’ work still appears in the admin’s team summary.</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {message && <p role="status" className="text-sm text-success">{message}</p>}
      {!data ? <p className="text-sm text-muted-foreground">{error?'Use Refresh status to retry.':'Loading email settings…'}</p> : <>
        <div className="grid gap-3 rounded border bg-muted/30 p-3 text-sm sm:grid-cols-3">
          <div><p className="text-muted-foreground">Gmail configuration</p><strong>{data.configured?'Configured':'Setup required'}</strong></div>
          <div><p className="text-muted-foreground">Worker last seen (IST)</p><strong>{india(data.worker)}</strong><p className="text-xs text-muted-foreground">{data.worker && Date.now()-new Date(data.worker.replace(' ','T')+'Z').getTime()<180000?'Heartbeat received recently':'Worker offline or not started'}</p></div>
          <div><p className="text-muted-foreground">Next cutoff (IST)</p><strong>{data.settings.enabled?india(data.settings.next_due):'Schedule disabled'}</strong></div>
        </div>
        {!data.configured && <p className="rounded border border-warning/30 bg-warning/10 p-3 text-sm">Set GMAIL_USER and GMAIL_APP_PASSWORD in the server’s .env.local, then restart the app and mail worker. Use a Gmail App Password; do not enter your normal password here.</p>}
        <form onSubmit={save} className="flex flex-wrap items-end gap-4">
          <div className="w-full"><MailRecipientPicker users={data.users} selected={recipientIds} onChange={setRecipientIds} disabled={busy}/>{!recipientIds.length&&<p className="mt-2 text-sm text-warning">No recipients selected. Select users and save to receive daily emails.</p>}</div>
          <label className="flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" checked={enabled} disabled={busy || (!data.configured && !enabled)} onChange={event=>setEnabled(event.target.checked)}/>Enable daily emails for this company</label>
          <label className="space-y-1 text-sm"><span className="block">Daily cutoff (IST)</span><Input type="time" required value={time} disabled={busy} onChange={event=>setTime(event.target.value)} className="w-36"/></label>
          <Button disabled={busy} type="submit">{busy?'Saving…':'Save schedule'}</Button>
        </form>
        <p className="text-xs text-muted-foreground">Activity is covered from the previous cutoff up to the next cutoff. First report includes activity from midnight IST on the day settings are first saved. No-activity emails are included. If this PC is offline, pending periods are processed when the worker resumes. A pending cutoff stays unchanged when its time is already past.</p>
        <div className="space-y-2"><h3 className="font-semibold">Recent delivery attempts</h3><p className="text-xs text-muted-foreground">Sent means Gmail accepted the message. Failed attempts retry up to three times. Uncertain deliveries need manual mailbox verification and are not resent automatically.</p>
          <div className="overflow-x-auto rounded border"><table className="w-full min-w-[650px] text-left text-sm"><thead className="bg-muted"><tr>{['Recipient','Period ending (IST)','Status','Attempts','Error'].map(label=><th key={label} className="px-3 py-2">{label}</th>)}</tr></thead><tbody>
            {data.history.length===0?<tr><td colSpan={5} className="p-5 text-center text-muted-foreground">No emails processed yet.</td></tr>:data.history.map((row:any)=><tr key={row.id} className="border-t"><td className="px-3 py-2">{row.recipient}</td><td className="px-3 py-2">{india(row.window_end)}</td><td className="px-3 py-2"><span className={row.status==='sent'?'text-success':row.status==='failed'||row.status==='uncertain'?'text-destructive':'text-muted-foreground'}>{row.status}</span></td><td className="px-3 py-2">{row.attempts}</td><td className="px-3 py-2">{row.error_code||'—'}</td></tr>)}
          </tbody></table></div>
        </div>
      </>}
    </CardContent>
  </Card>;
}
