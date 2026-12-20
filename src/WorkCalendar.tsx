import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Lock, Unlock } from 'lucide-react';
import { getReportingCycle, type CalendarStatus } from './domain/calculations';
import { supabase } from './lib/supabase';

type DayStatus = 'working_day' | 'weekly_off' | 'holiday';
type CalendarRow = { day_status: DayStatus; note: string };
type UnlockRow = { new_entry_unlocked: boolean; edit_existing_unlocked: boolean; reason: string };
type StatusMap = Record<string, CalendarRow>;
type UnlockMap = Record<string, UnlockRow>;
const STORAGE_KEY = 'sms-work-calendar-v1';
const DEFAULT_DAY: CalendarRow = { day_status: 'working_day', note: '' };
const DEFAULT_UNLOCK: UnlockRow = { new_entry_unlocked: false, edit_existing_unlocked: false, reason: '' };

function shiftMonth(value: string, amount: number): string {
  const [year, month] = value.split('-').map(Number);
  const date = new Date(year, month - 1 + amount, 1);
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
}
function dateRange(start: string, end: string): string[] {
  const result: string[] = [];
  const cursor = new Date(start + 'T12:00:00');
  const last = new Date(end + 'T12:00:00');
  while (cursor <= last) {
    result.push(cursor.getFullYear() + '-' + String(cursor.getMonth() + 1).padStart(2, '0') + '-' + String(cursor.getDate()).padStart(2, '0'));
    cursor.setDate(cursor.getDate() + 1);
  }
  return result;
}
function prettyDate(value: string): string {
  return new Date(value + 'T12:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}
function syncLegacyCalendar(dates: string[], rows: StatusMap) {
  const mapped: Record<string, CalendarStatus> = {};
  dates.forEach(date => { mapped[date] = rows[date]?.day_status === 'working_day' || !rows[date] ? 'working' : 'off'; });
  try {
    const previous = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...(previous && typeof previous === 'object' ? previous : {}), ...mapped }));
    window.dispatchEvent(new Event('sms-work-calendar-updated'));
  } catch { /* Local cache is only for legacy dashboard calculations. */ }
}

export default function WorkCalendar({ canManage = false }: { canManage?: boolean }) {
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  });
  const [statuses, setStatuses] = useState<StatusMap>({});
  const [unlocks, setUnlocks] = useState<UnlockMap>({});
  const [selectedDate, setSelectedDate] = useState('');
  const [dayNote, setDayNote] = useState('');
  const [unlockReason, setUnlockReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const cycle = useMemo(() => getReportingCycle(month), [month]);
  const dates = useMemo(() => dateRange(cycle.startDate, cycle.endDate), [cycle.startDate, cycle.endDate]);
  const selectedStatus = statuses[selectedDate]?.day_status || 'working_day';
  const selectedUnlock = unlocks[selectedDate] || DEFAULT_UNLOCK;

  useEffect(() => {
    if (!supabase) { setLoading(false); setError('Supabase is not configured.'); return; }
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      supabase.from('sales_work_calendar').select('work_date,day_status,note').gte('work_date', cycle.startDate).lte('work_date', cycle.endDate),
      supabase.from('sales_entry_date_unlocks').select('report_date,new_entry_unlocked,edit_existing_unlocked,reason').gte('report_date', cycle.startDate).lte('report_date', cycle.endDate),
    ]).then(([calendarResult, unlockResult]) => {
      if (!active) return;
      if (calendarResult.error) throw calendarResult.error;
      if (unlockResult.error) throw unlockResult.error;
      const nextStatuses: StatusMap = {};
      (calendarResult.data || []).forEach(row => { nextStatuses[row.work_date] = { day_status: row.day_status as DayStatus, note: row.note || '' }; });
      const nextUnlocks: UnlockMap = {};
      (unlockResult.data || []).forEach(row => { nextUnlocks[row.report_date] = { new_entry_unlocked: !!row.new_entry_unlocked, edit_existing_unlocked: !!row.edit_existing_unlocked, reason: row.reason || '' }; });
      setStatuses(nextStatuses);
      setUnlocks(nextUnlocks);
      setSelectedDate(current => current && dates.includes(current) ? current : dates[0] || '');
      syncLegacyCalendar(dates, nextStatuses);
    }).catch(err => {
      if (active) setError(err instanceof Error ? err.message : 'Could not load the central Work Calendar.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [cycle.startDate, cycle.endDate]);

  const workingCount = dates.filter(date => (statuses[date]?.day_status || 'working_day') === 'working_day').length;
  const weeklyOffCount = dates.filter(date => statuses[date]?.day_status === 'weekly_off').length;
  const holidayCount = dates.filter(date => statuses[date]?.day_status === 'holiday').length;

  const updateStatus = async (date: string, status: DayStatus) => {
    if (!supabase || !canManage) return;
    setSaving(true); setError(''); setMessage('');
    try {
      const { error: rpcError } = await supabase.rpc('sales_entry_admin_set_calendar_day', {
        p_date: date, p_status: status, p_note: date === selectedDate ? dayNote : (statuses[date]?.note || ''),
      });
      if (rpcError) throw rpcError;
      const next = { ...statuses, [date]: { day_status: status, note: date === selectedDate ? dayNote : (statuses[date]?.note || '') } };
      setStatuses(next); syncLegacyCalendar(dates, next); setMessage('Work Calendar saved.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save the calendar date.'); }
    finally { setSaving(false); }
  };

  const saveUnlocks = async () => {
    if (!supabase || !canManage || !selectedDate) return;
    if (!unlockReason.trim()) { setError('Enter a reason for changing date access.'); return; }
    setSaving(true); setError(''); setMessage('');
    try {
      const { error: rpcError } = await supabase.rpc('sales_entry_admin_set_date_unlock', {
        p_date: selectedDate,
        p_new_entry: selectedUnlock.new_entry_unlocked,
        p_edit_existing: selectedUnlock.edit_existing_unlocked,
        p_reason: unlockReason.trim(),
      });
      if (rpcError) throw rpcError;
      setUnlocks(previous => ({ ...previous, [selectedDate]: { ...selectedUnlock, reason: unlockReason.trim() } }));
      setMessage('Date access settings saved.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not update date access.'); }
    finally { setSaving(false); }
  };

  return <section className="work-calendar">
    <div className="calendar-toolbar">
      <div className="calendar-title"><CalendarDays size={16}/><div><h2>Work Calendar</h2><span>Central calendar · unlisted dates default to Working Day</span></div></div>
      <div className="calendar-month-control">
        <button aria-label="Previous month" onClick={() => setMonth(value => shiftMonth(value, -1))}><ChevronLeft size={14}/></button>
        <input aria-label="Reporting month" type="month" value={month} onChange={event => setMonth(event.target.value)}/>
        <button aria-label="Next month" onClick={() => setMonth(value => shiftMonth(value, 1))}><ChevronRight size={14}/></button>
      </div>
    </div>
    <div className="calendar-cycle"><span>REPORTING CYCLE</span><strong>{prettyDate(cycle.startDate)} – {prettyDate(cycle.endDate)}</strong></div>
    <div className="calendar-stats">
      <div><span>WORKING DAYS</span><strong>{workingCount}</strong></div>
      <div><span>WEEKLY OFF</span><strong>{weeklyOffCount}</strong></div>
      <div><span>HOLIDAYS</span><strong>{holidayCount}</strong></div>
    </div>
    {loading && <p className="calendar-note">Loading central calendar…</p>}
    {error && <p className="calendar-note" role="alert">{error}</p>}
    {message && <p className="calendar-note" role="status">{message}</p>}
    <div className="calendar-grid">
      {['SUN','MON','TUE','WED','THU','FRI','SAT'].map(day => <div className="calendar-weekday" key={day}>{day}</div>)}
      {Array.from({ length: new Date(cycle.startDate + 'T12:00:00').getDay() }, (_, i) => <div className="calendar-empty" key={'blank-' + i}/>)}
      {dates.map(date => {
        const status = statuses[date]?.day_status || 'working_day';
        const dayNumber = Number(date.slice(-2));
        const selected = selectedDate === date;
        return <article className={'calendar-day ' + (status === 'working_day' ? 'working' : status) + (selected ? ' selected' : '')} key={date} onClick={() => { setSelectedDate(date); setDayNote(statuses[date]?.note || ''); setUnlockReason(unlocks[date]?.reason || ''); }}>
          <div className="calendar-day-date"><strong>{dayNumber}</strong><span>{date.slice(5, 7)}</span></div>
          {canManage ? <select aria-label={'Status for ' + prettyDate(date)} value={status} disabled={saving || loading} onClick={event => event.stopPropagation()} onChange={event => { setSelectedDate(date); setDayNote(statuses[date]?.note || ''); void updateStatus(date, event.target.value as DayStatus); }}>
            <option value="working_day">Working Day</option><option value="weekly_off">Weekly Off</option><option value="holiday">Holiday</option>
          </select> : <span className="calendar-status-label">{status === 'working_day' ? 'Working' : status === 'weekly_off' ? 'Weekly Off' : 'Holiday'}</span>}
        </article>;
      })}
    </div>
    {selectedDate && <section className="calendar-date-settings">
      <h3>{prettyDate(selectedDate)} · Date Settings</h3>
      {canManage ? <>
        <label>Calendar Note<input value={dayNote} onChange={event => setDayNote(event.target.value)} placeholder="Optional note for this date" maxLength={240}/></label>
        <div className="calendar-unlock-controls">
          <label><input type="checkbox" checked={selectedUnlock.new_entry_unlocked} disabled={saving || loading} onChange={event => setUnlocks(previous => ({ ...previous, [selectedDate]: { ...(previous[selectedDate] || DEFAULT_UNLOCK), new_entry_unlocked: event.target.checked } }))}/> New Entry Unlock</label>
          <label><input type="checkbox" checked={selectedUnlock.edit_existing_unlocked} disabled={saving || loading} onChange={event => setUnlocks(previous => ({ ...previous, [selectedDate]: { ...(previous[selectedDate] || DEFAULT_UNLOCK), edit_existing_unlocked: event.target.checked } }))}/> Edit Existing Entry Unlock</label>
        </div>
        <label>Access Change Reason<input value={unlockReason} onChange={event => setUnlockReason(event.target.value)} placeholder="Required when saving access settings" maxLength={240}/></label>
        <div className="calendar-actions">
          <button type="button" disabled={saving || loading} onClick={() => void updateStatus(selectedDate, selectedStatus)}>Save Calendar Note</button>
          <button type="button" disabled={saving || loading} onClick={() => void saveUnlocks()}>{saving ? 'Saving…' : 'Save Date Access'}</button>
        </div>
      </> : <p>Calendar and date access are view-only. New Entry Unlock: {selectedUnlock.new_entry_unlocked ? 'On' : 'Off'} · Edit Existing Entry Unlock: {selectedUnlock.edit_existing_unlocked ? 'On' : 'Off'}</p>}
      {selectedUnlock.reason && <small>Last access reason: {selectedUnlock.reason}</small>}
    </section>}
    <p className="calendar-note">Only dates explicitly marked Weekly Off or Holiday are skipped in the reporting deadline. Friday has no automatic off-day rule. Date unlocks do not bypass reporting hierarchy or server-side permissions.</p>
    {!canManage && <p className="calendar-note"><Lock size={13}/> Admin access is required to change calendar dates or unlock entries.</p>}
    {canManage && <p className="calendar-note"><Unlock size={13}/> Admin changes are saved centrally in Supabase and recorded in the audit log.</p>}
  </section>;
}
