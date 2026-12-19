import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { getReportingCycle, type CalendarStatus } from './domain/calculations';
type DayStatus = CalendarStatus | '';
type StatusMap = Record<string, DayStatus>;
const STORAGE_KEY = 'sms-work-calendar-v1';
function readStatuses(): StatusMap {
  try { const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); return value && typeof value === 'object' ? value as StatusMap : {}; }
  catch { return {}; }
}
function shiftMonth(value: string, amount: number): string {
  const [year, month] = value.split('-').map(Number); const date = new Date(year, month - 1 + amount, 1);
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
}
function dateRange(start: string, end: string): string[] {
  const result: string[] = []; const cursor = new Date(start + 'T12:00:00'); const last = new Date(end + 'T12:00:00');
  while (cursor <= last) { result.push(cursor.getFullYear() + '-' + String(cursor.getMonth() + 1).padStart(2, '0') + '-' + String(cursor.getDate()).padStart(2, '0')); cursor.setDate(cursor.getDate() + 1); }
  return result;
}
function prettyDate(value: string): string { return new Date(value + 'T12:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); }
export default function WorkCalendar() {
  const [month, setMonth] = useState(() => { const now = new Date(); return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0'); });
  const [statuses, setStatuses] = useState<StatusMap>(readStatuses);
  const cycle = useMemo(() => getReportingCycle(month), [month]);
  const dates = useMemo(() => dateRange(cycle.startDate, cycle.endDate), [cycle.startDate, cycle.endDate]);
  const workingCount = dates.filter(date => statuses[date] === 'working').length;
  const offCount = dates.filter(date => statuses[date] === 'off').length;
  const unsetCount = dates.length - workingCount - offCount;
  const updateStatus = (date: string, status: DayStatus) => setStatuses(previous => {
    const next = { ...previous }; if (status) next[date] = status; else delete next[date];
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); window.dispatchEvent(new Event('sms-work-calendar-updated')); } catch { /* storage may be unavailable */ }
    return next;
  });
  return <section className="work-calendar">
    <div className="calendar-toolbar">
      <div className="calendar-title"><CalendarDays size={16}/><div><h2>Work Calendar</h2><span>Set each date as a Working Day or Off Day</span></div></div>
      <div className="calendar-month-control">
        <button aria-label="Previous month" onClick={() => setMonth(value => shiftMonth(value, -1))}><ChevronLeft size={14}/></button>
        <input aria-label="Reporting month" type="month" value={month} onChange={event => setMonth(event.target.value)}/>
        <button aria-label="Next month" onClick={() => setMonth(value => shiftMonth(value, 1))}><ChevronRight size={14}/></button>
      </div>
    </div>
    <div className="calendar-cycle"><span>REPORTING CYCLE</span><strong>{prettyDate(cycle.startDate)} – {prettyDate(cycle.endDate)}</strong></div>
    <div className="calendar-stats">
      <div><span>WORKING DAYS</span><strong>{workingCount}</strong></div><div><span>OFF DAYS</span><strong>{offCount}</strong></div><div><span>NOT SET</span><strong>{unsetCount}</strong></div>
    </div>
    <div className="calendar-grid">
      {['SUN','MON','TUE','WED','THU','FRI','SAT'].map(day => <div className="calendar-weekday" key={day}>{day}</div>)}
      {Array.from({ length: new Date(cycle.startDate + 'T12:00:00').getDay() }, (_, i) => <div className="calendar-empty" key={'blank-' + i}/>)}
      {dates.map(date => {
        const status = statuses[date] || ''; const dayNumber = Number(date.slice(-2));
        return <article className={'calendar-day ' + (status || 'unset')} key={date}>
          <div className="calendar-day-date"><strong>{dayNumber}</strong><span>{date.slice(5, 7)}</span></div>
          <select aria-label={'Status for ' + prettyDate(date)} value={status} onChange={event => updateStatus(date, event.target.value as DayStatus)}>
            <option value="">Select</option><option value="working">Working Day</option><option value="off">Off Day</option>
          </select>
        </article>;
      })}
    </div>
    <p className="calendar-note">Unselected dates are not counted as Working Days or Off Days. Changes are saved automatically on this device.</p>
  </section>;
}
