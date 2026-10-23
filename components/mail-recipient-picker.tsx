'use client';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
export type MailUser={id:string;full_name:string|null;email:string};
export function MailRecipientPicker({users,selected,onChange,disabled=false}:{users:MailUser[];selected:string[];onChange:(ids:string[])=>void;disabled?:boolean}) {
  const [search,setSearch]=useState('');
  const visible=users.filter(user=>`${user.full_name||''} ${user.email}`.toLowerCase().includes(search.toLowerCase()));
  return <fieldset disabled={disabled} className="min-w-0 space-y-2 rounded border p-3">
    <legend className="px-1 text-sm font-semibold">Recipients · {selected.length} selected</legend>
    <div className="flex flex-wrap gap-2"><Input aria-label="Search recipients" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search name or email" className="max-w-sm"/><Button type="button" variant="outline" size="sm" disabled={disabled} onClick={()=>onChange(users.map(user=>user.id))}>Select all</Button><Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={()=>onChange([])}>Clear</Button></div>
    <div className="grid max-h-60 gap-1 overflow-auto sm:grid-cols-2">{visible.map(user=><label key={user.id} className="flex min-w-0 cursor-pointer items-center gap-3 rounded p-2 hover:bg-muted"><input type="checkbox" checked={selected.includes(user.id)} onChange={event=>onChange(event.target.checked?[...selected,user.id]:selected.filter(id=>id!==user.id))}/><span className="min-w-0"><span className="block truncate text-sm font-medium">{user.full_name||user.email}</span><span className="block truncate text-xs text-muted-foreground">{user.email}</span></span></label>)}{!visible.length&&<p className="p-2 text-sm text-muted-foreground">No matching users.</p>}</div>
  </fieldset>;
}
