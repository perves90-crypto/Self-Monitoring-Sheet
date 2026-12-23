import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import type { ReactNode } from 'react';
import * as XLSX from 'xlsx';
import { Bell, BellRing, CheckCheck, ChevronRight, Download, Folder, FolderOpen, MessageSquare, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { supabase } from './lib/supabase';
import './notification-center.css';

type Notice = {
  id: string;
  notification_id: string;
  recipient_role: string;
  recipient_employee_id: string | null;
  recipient_name: string | null;
  recipient_mobile: string | null;
  folder_path: string[] | null;
  status: string;
  read_at: string | null;
  created_at: string;
  action_due_at: string | null;
  sound_enabled?: boolean;
  followup_required?: boolean;
  ai_notifications: {
    title: string; body: string; category: string; severity: string; detected_at: string;
    observation: Record<string, unknown>; recommended_action: Record<string, unknown>;
    zone_unit_id: string | null; division_unit_id: string | null; region_unit_id: string | null;
    area_unit_id: string | null; db_point_unit_id: string | null;
  } | null;
};

type CommentRow = { id: string; action_type: string; comment: string; created_at: string; user_id: string };
type FolderNode = { name: string; children: Map<string,FolderNode>; notices: Notice[] };
type ContactRow = { contact_id:string; recipient_role:string; employee_id:string|null; display_name:string|null; mobile:string|null };

const statusLabel: Record<string,string> = {
  unread:'Unread', read_comment_pending:'Read – Comment Pending', acknowledged:'Read Complete',
  action_in_progress:'Action in Progress', resolved:'Resolved', verified_closed:'Verified & Closed',
  overdue:'Overdue', escalated:'Escalated'
};

export default function NotificationCenter() {
  const [rows,setRows] = useState<Notice[]>([]);
  const [comments,setComments] = useState<CommentRow[]>([]);
  const [contacts,setContacts] = useState<ContactRow[]>([]);
  const [selected,setSelected] = useState<Notice|null>(null);
  const [comment,setComment] = useState('');
  const [followupText,setFollowupText] = useState('');
  const [soundReady,setSoundReady] = useState(false);
  const audioContextRef = useRef<AudioContext|null>(null);
  const currentUserIdRef = useRef<string|null>(null);
  const [action,setAction] = useState('followup');
  const [filter,setFilter] = useState('all');
  const [search,setSearch] = useState('');
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState('');
  const [noticeMessage,setNoticeMessage] = useState('');

  const load = useCallback(async () => {
    if (!supabase) { setError('Secure database connection is not configured.'); setLoading(false); return; }
    setLoading(true); setError('');
    const { data, error: queryError } = await supabase
      .from('ai_notification_recipients')
      .select('id,notification_id,recipient_role,recipient_employee_id,recipient_name,recipient_mobile,folder_path,status,read_at,created_at,action_due_at,sound_enabled,followup_required,ai_notifications!inner(title,body,category,severity,detected_at,observation,recommended_action,zone_unit_id,division_unit_id,region_unit_id,area_unit_id,db_point_unit_id)')
      .order('created_at',{ascending:false});
    if (queryError) { setError(queryError.message); setRows([]); setLoading(false); return; }
    setRows((data || []) as unknown as Notice[]);
    setLoading(false);
  },[]);

  useEffect(() => { void load(); },[load]);
  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let channel: ReturnType<typeof client.channel> | null = null;
    let active = true;
    void client.auth.getUser().then(({data}) => {
      if (!active || !data.user) return;
      currentUserIdRef.current = data.user.id;
      channel = client.channel('ai-notification-recipient-alerts')
        .on('postgres_changes',{event:'UPDATE',schema:'public',table:'ai_notification_recipients'},payload => {
          const next = payload.new as {id?:string;user_id?:string;sound_enabled?:boolean;status?:string;followup_required?:boolean};
          if (next.user_id !== currentUserIdRef.current) return;
          setSelected(current=>current && current.id===next.id ? {...current,status:next.status||current.status,followup_required:!!next.followup_required} : current);
          void load();
          if (!next.sound_enabled || next.status !== 'unread') return;
          const context = audioContextRef.current;
          if (context && context.state === 'running') {
            const oscillator = context.createOscillator();
            const gain = context.createGain();
            oscillator.type = 'sine'; oscillator.frequency.value = 880;
            gain.gain.setValueAtTime(0.0001,context.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.18,context.currentTime+0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001,context.currentTime+0.32);
            oscillator.connect(gain); gain.connect(context.destination);
            oscillator.start(); oscillator.stop(context.currentTime+0.34);
          }
        })
        .on('postgres_changes',{event:'INSERT',schema:'public',table:'ai_notification_recipients'},payload => {
          const next = payload.new as {user_id?:string;sound_enabled?:boolean;status?:string};
          if (next.user_id !== currentUserIdRef.current) return;
          void load();
          if (next.sound_enabled && next.status==='unread' && audioContextRef.current?.state === 'running') {
            const context=audioContextRef.current, oscillator=context.createOscillator(), gain=context.createGain();
            oscillator.frequency.value=880; gain.gain.setValueAtTime(0.0001,context.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.18,context.currentTime+0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001,context.currentTime+0.32);
            oscillator.connect(gain); gain.connect(context.destination); oscillator.start(); oscillator.stop(context.currentTime+0.34);
          }
        })
        .subscribe();
    });
    return () => { active=false; if (channel) void client.removeChannel(channel); };
  },[load]);

  const enableSound = () => {
    const AudioContextClass = window.AudioContext;
    if (!AudioContextClass) { setError('This browser does not support in-app sound.'); return; }
    const context = audioContextRef.current || new AudioContextClass();
    audioContextRef.current = context;
    void context.resume().then(()=>setSoundReady(context.state==='running'));
  };

  const sendFollowup = async () => {
    if (!supabase || !selected || !followupText.trim()) return;
    setSaving(true); setError('');
    const {data,error:followupError}=await supabase.rpc('notification_send_followup',{
      p_recipient_id:selected.id,p_comment:followupText.trim(),p_due_at:null
    });
    if (followupError) setError(followupError.message);
    else {
      setFollowupText('');
      setNoticeMessage('Follow-up sent to '+String(data||0)+' subordinate recipient(s). Feedback is due within 10 minutes.');
      await load();
    }
    setSaving(false);
  };

  const openNotice = async (row: Notice) => {
    setSelected(row); setComment(''); setError(''); setNoticeMessage(''); setContacts([]);
    if (!supabase) return;
    const { data, error: commentError } = await supabase.from('ai_notification_comments')
      .select('id,action_type,comment,created_at,user_id')
      .eq('notification_id',row.notification_id).order('created_at',{ascending:true});
    if (commentError) setError(commentError.message);
    setComments((data || []) as CommentRow[]);
    const {data:contactData,error:contactError}=await supabase.rpc('notification_get_contacts',{p_recipient_id:row.id});
    if (contactError) setError(contactError.message);
    setContacts((contactData||[]) as ContactRow[]);
    if (row.status === 'unread') {
      const { data: result, error: updateError } = await supabase.rpc('notification_mark_read',{p_recipient_id:row.id});
      if (updateError) setError(updateError.message);
      else {
        const nextStatus = (result as {status?:string})?.status || 'read_comment_pending';
        const now = new Date().toISOString();
        setRows(current=>current.map(item=>item.id===row.id?{...item,status:nextStatus,read_at:now}:item));
        setSelected({...row,status:nextStatus,read_at:now});
      }
    }
  };

  const submitComment = async () => {
    if (!supabase || !selected || !comment.trim()) return;
    setSaving(true); setError('');
    const { error: submitError } = await supabase.rpc('notification_submit_comment',{
      p_recipient_id:selected.id, p_action_type:action, p_comment:comment.trim(), p_next_followup_at:null
    });
    if (submitError) { setError(submitError.message); setSaving(false); return; }
    setComment('');
    await openNotice({...selected,status:'acknowledged',followup_required:false});
    await load();
    setSaving(false);
  };

  const visibleRows = rows.filter(row => {
    const statusMatch = filter==='all' || row.status===filter;
    const haystack = [row.ai_notifications?.title,row.ai_notifications?.body,row.ai_notifications?.category,(row.folder_path||[]).join(' ')].join(' ').toLowerCase();
    return statusMatch && haystack.includes(search.toLowerCase());
  });

  const folderTree = useMemo(() => {
    const root: FolderNode = {name:'',children:new Map(),notices:[]};
    for (const row of rows) {
      const path = (row.folder_path || []).filter(Boolean);
      const segments = path.length ? path : ['Unclassified / Needs folder mapping'];
      let node = root;
      for (const segment of segments) {
        if (!node.children.has(segment)) node.children.set(segment,{name:segment,children:new Map(),notices:[]});
        node = node.children.get(segment)!;
      }
      node.notices.push(row);
    }
    return [...root.children.values()].sort((a,b)=>a.name.localeCompare(b.name));
  },[rows]);

  const countFolderItems = (node:FolderNode):number => node.notices.length + [...node.children.values()].reduce((sum,child)=>sum+countFolderItems(child),0);
  const renderFolderNodes = (nodes:FolderNode[],depth=0):ReactNode => nodes.map(node=><div className="notification-folder-node" key={node.name} style={{marginLeft:depth*13}}>
    <div className="notification-folder-title"><Folder size={15}/><span>{node.name}</span><small>{countFolderItems(node)}</small></div>
    {node.notices.filter(row=>visibleRows.some(item=>item.id===row.id)).map(row=><button type="button" key={row.id} className={'notification-row '+(selected?.id===row.id?'selected':'')} onClick={()=>void openNotice(row)}>
      <span className={'notification-severity '+(row.ai_notifications?.severity||'info')}/><span className="notification-row-copy"><strong>{row.ai_notifications?.title||'AI Observation'}</strong><small>{statusLabel[row.status]||row.status} · {new Date(row.created_at).toLocaleString()}</small></span><ChevronRight size={15}/>
    </button>)}
    {renderFolderNodes(sortFolderChildren(node),depth+1)}
  </div>);

  function sortFolderChildren(node:FolderNode):FolderNode[] { return [...node.children.values()].sort((a,b)=>a.name.localeCompare(b.name)); }

  const exportExcel = async () => {
    if (!supabase) return;
    const notificationIds=[...new Set(visibleRows.map(row=>row.notification_id))];
    const [commentResult,eventResult]=await Promise.all([
      notificationIds.length ? supabase.from('ai_notification_comments').select('notification_id,recipient_id,user_id,action_type,comment,next_followup_at,created_at').in('notification_id',notificationIds).order('created_at',{ascending:true}) : Promise.resolve({data:[],error:null}),
      notificationIds.length ? supabase.from('ai_notification_events').select('notification_id,recipient_id,actor_user_id,event_type,event_data,occurred_at').in('notification_id',notificationIds).order('occurred_at',{ascending:true}) : Promise.resolve({data:[],error:null})
    ]);
    if (commentResult.error || eventResult.error) { setError(commentResult.error?.message || eventResult.error?.message || 'Export failed.'); return; }
    const master = visibleRows.map(row=>({
      NotificationID:row.notification_id, RecipientRecordID:row.id, Folder:(row.folder_path||[]).join(' / '),
      Role:row.recipient_role, EmployeeID:row.recipient_employee_id, Recipient:row.recipient_name, Mobile:row.recipient_mobile,
      Title:row.ai_notifications?.title||'', Category:row.ai_notifications?.category||'',
      Severity:row.ai_notifications?.severity||'', Status:statusLabel[row.status]||row.status,
      CreatedAt:row.created_at, ReadAt:row.read_at, ActionDueAt:row.action_due_at
    }));
    const book=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet(master),'Notifications');
    XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet((commentResult.data||[]).map(c=>({NotificationID:c.notification_id,RecipientRecordID:c.recipient_id,UserID:c.user_id,Action:c.action_type,Comment:c.comment,NextFollowUpAt:c.next_followup_at,CreatedAt:c.created_at}))), 'Comments');
    XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet((eventResult.data||[]).map(e=>({NotificationID:e.notification_id,RecipientRecordID:e.recipient_id,ActorUserID:e.actor_user_id,Event:e.event_type,Details:JSON.stringify(e.event_data),OccurredAt:e.occurred_at}))), 'Audit Trail');
    XLSX.writeFile(book,'AI_Notification_Audit_'+new Date().toISOString().slice(0,10)+'.xlsx');
  };

  const unread=rows.filter(row=>row.status==='unread').length;
  const pending=rows.filter(row=>row.status==='read_comment_pending').length;
  const critical=rows.filter(row=>row.ai_notifications?.severity==='critical' && !['resolved','verified_closed'].includes(row.status)).length;

  return <section className="notification-center-page">
    <div className="notification-center-head">
      <div><div className="notification-kicker"><BellRing size={16}/> AI BUSINESS INTELLIGENCE</div><h2>Notification Center</h2><p>Role-scoped folders, independent read status, comments and action history.</p></div>
      <div className="notification-head-actions"><button type="button" onClick={enableSound}>{soundReady? "Sound Enabled":"Enable Sound"}</button><button type="button" onClick={()=>void load()}><RefreshCw size={15}/> Refresh</button><button type="button" onClick={exportExcel}><Download size={15}/> Export Excel</button></div>
    </div>
    <div className="notification-kpis">
      <div><span>Unread</span><strong>{unread}</strong></div><div><span>Comment Pending</span><strong>{pending}</strong></div><div><span>Open Critical</span><strong>{critical}</strong></div><div><span>Total Assigned</span><strong>{rows.length}</strong></div>
    </div>
    {error && <div className="notification-error" role="alert">{error}</div>}
    {noticeMessage && <div className="notification-success" role="status">{noticeMessage}</div>}
    <div className="notification-toolbar">
      <label><Search size={15}/><input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search notification, SKU, DB Point..."/></label>
      <select value={filter} onChange={event=>setFilter(event.target.value)}>
        <option value="all">All statuses</option><option value="unread">New / Unread</option><option value="read_comment_pending">Read – Comment Pending</option><option value="acknowledged">Read Complete</option><option value="action_in_progress">Action in Progress</option><option value="overdue">Overdue</option><option value="escalated">Escalated</option><option value="resolved">Resolved</option><option value="verified_closed">Verified & Closed</option>
      </select>
    </div>
    {loading ? <div className="notification-empty">Loading assigned notifications…</div> : <div className="notification-layout">
      <aside className="notification-folder-pane"><h3><FolderOpen size={16}/> My Folders</h3>
        {rows.length===0 && <p className="notification-empty">No notifications assigned to this account yet.</p>}
        {renderFolderNodes(folderTree)}
      </aside>
      <article className="notification-detail-pane">
        {!selected ? <div className="notification-empty"><Bell size={28}/><p>Select a notification to read its details and respond.</p></div> : <>
          <div className="notification-detail-top"><div><span className={'notification-status-pill '+(selected.ai_notifications?.severity||'info')}>{(selected.ai_notifications?.severity||'info').toUpperCase()}</span><h3>{selected.ai_notifications?.title}</h3><p>{selected.ai_notifications?.category} · {new Date(selected.ai_notifications?.detected_at||selected.created_at).toLocaleString()}</p></div><span className="notification-current-status">{statusLabel[selected.status]||selected.status}</span></div>
          <p className="notification-body">{selected.ai_notifications?.body}</p>
          <div className="notification-contacts"><h4>Responsible Contacts <small>— authorized subordinate directory</small></h4>{contacts.map(contact=><div className="notification-contact" key={contact.contact_id}><span><strong>{contact.display_name||contact.recipient_role.toUpperCase()}</strong><small>{contact.recipient_role.toUpperCase()} · {contact.employee_id||'No Employee ID'}</small></span>{contact.mobile ? <a href={'tel:'+contact.mobile}>Call {contact.mobile}</a> : <small>Phone unavailable</small>}</div>)}{contacts.length===0 && <p className="notification-empty">No subordinate contacts are available within this authorized scope.</p>}</div>
          <div className="notification-observation"><h4>Observation & Recommended Action</h4><pre>{JSON.stringify({observation:selected.ai_notifications?.observation||{},recommendedAction:selected.ai_notifications?.recommended_action||{}},null,2)}</pre></div>
          <div className="notification-comments"><h4><MessageSquare size={16}/> Comments & Follow-up</h4>{selected.followup_required && <div className="notification-followup-required" role="status"><BellRing size={15}/> Follow-up feedback is required. Submit your response below.</div>}{['asm','rsm','division_manager','zone_manager','mis','national_admin','admin'].includes(selected.recipient_role) && <div className="notification-followup-box"><strong>Follow-up to subordinate team</strong><textarea value={followupText} onChange={event=>setFollowupText(event.target.value)} placeholder="Write the instruction. All relevant lower-level recipients will receive a new alert and must submit feedback…" rows={2}/><button type="button" disabled={!followupText.trim()||saving} onClick={()=>void sendFollowup()}><BellRing size={15}/>{saving?'Sending…':'Send Follow-up & Ring Bell'}</button></div>}
            {comments.map(item=><div className="notification-comment" key={item.id}><strong>{item.action_type}</strong><p>{item.comment}</p><small>{new Date(item.created_at).toLocaleString()}</small></div>)}
            {!['resolved','verified_closed'].includes(selected.status) && <div className="notification-comment-form"><select value={action} onChange={event=>setAction(event.target.value)}><option value="followup">Follow-up taken</option><option value="lifting">Alternative lifting arrangement</option><option value="delivery">Delivery follow-up</option><option value="visit">DB Point / Market visit required</option><option value="other">Other action</option></select><textarea value={comment} onChange={event=>setComment(event.target.value)} placeholder="Write what you checked, whom you contacted and the next action…" rows={3}/><button type="button" disabled={!comment.trim()||saving} onClick={()=>void submitComment()}><CheckCheck size={15}/>{saving?'Saving…':'Submit Comment & Acknowledge'}</button></div>}
          </div>
          <div className="notification-audit-note"><ShieldCheck size={15}/> Each recipient has an independent read state. Comments are stored as separate records.</div>
        </>}
      </article>
    </div>}
  </section>;
}
