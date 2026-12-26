'use client';
import { useState, useEffect, useRef } from 'react';

type Mail = { id:string; recipient:string; created:string; subject:string };
const path = '/api/admin/review';
const button = 'rounded-md border border-slate-300 bg-white px-4 py-2 font-medium hover:bg-slate-50 disabled:opacity-50';
async function read(url:string, options?:RequestInit) {
  const res = await fetch(url, {cache:'no-store', ...options});
  if (!res.ok) throw new Error('Request failed');
  return res.json();
}

export default function ReviewTools() {
  const [messages,setMessages] = useState<Mail[]>([]);
  const [body,setBody] = useState('');
  const [offset,setOffset] = useState(0);
  const [refresh,setRefresh] = useState(0);
  const [busy,setBusy] = useState(false);
  const [status,setStatus] = useState('');
  const key = useRef('');
  useEffect(()=>{
    let active = true;
    read(path+'?offset='+offset).then(data=>{if(active)setMessages(data)}).catch(()=>{if(active)setStatus('Could not load the inbox.')});
    return ()=>{active=false};
  },[offset,refresh]);
  async function run(action:string){
    setBusy(true);
    setStatus('Working…');
    try {
      if (!key.current) key.current = crypto.randomUUID();
      const result = await read(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,key:key.current})});
      if (action==='payment') {
        window.location.assign('/admin/payments/'+encodeURIComponent(result.id));
        return;
      }
      setStatus(result.paused ? 'Campaign processing is paused.' : 'Captured '+result.sent+' messages. Check campaign details for skipped or failed recipients. Run again to process more.');
      setOffset(0); setRefresh(x=>x+1);
    } catch {setStatus('Action failed. Retry here or check the payments list before starting again.')}
    finally {setBusy(false)}
  }
  return <main className="max-w-4xl mx-auto p-4 md:p-8 space-y-5 text-slate-900">
    <h1 className="text-2xl font-bold">Dev 3 test tools</h1>
    <section className="rounded-xl bg-white shadow p-5 space-y-3">
      <h2 className="text-xl font-semibold">Stripe test payment</h2>
      <p>Create a £30 payment using Stripe’s simulated Visa card. You can then try a partial or full refund on the payment details page. This will change the preview totals only.</p>
      <button className={button} disabled={busy} onClick={()=>run('payment')}>Create £30 test payment</button>
    </section>
    <section className="rounded-xl bg-white shadow p-5 space-y-3">
      <h2 className="text-xl font-semibold">Test inbox</h2>
      <p>Messages stay here. No one receives an email. After starting a campaign, process its queue here in batches.</p>
      <div className="flex gap-2 flex-wrap">
        <button className={button} disabled={busy} onClick={()=>run('queue')}>Process campaign batch</button>
        <button className={button} onClick={()=>{setOffset(0);setRefresh(x=>x+1)}}>Refresh inbox</button>
      </div>
      <p role="status">{status}</p>
      {body && <><button className={button} onClick={()=>setBody('')}>Close message</button>
        <iframe title="Captured email" className="w-full h-[650px] border pointer-events-none" sandbox="" tabIndex={-1}
          srcDoc={`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">${body}`} /></>}
      {!messages.length && <p>No captured messages on this page.</p>}
      {messages.slice(0,25).map(m=><button key={m.id} className="block w-full text-left border-t p-3 break-words hover:bg-slate-50"
        onClick={async()=>{try {setBody((await read(path+'?id='+encodeURIComponent(m.id))).body)}catch{setStatus('Cannot open message.')}}}>
        <strong>{m.subject}</strong><br/>{m.recipient} · {new Date(m.created).toLocaleString('en-GB')}</button>)}
      <div className="flex gap-3"><button className={button} disabled={!offset} onClick={()=>setOffset(offset-25)}>Previous</button>
        <button className={button} disabled={messages.length<=25} onClick={()=>setOffset(offset+25)}>Next</button></div>
    </section>
  </main>;
}
