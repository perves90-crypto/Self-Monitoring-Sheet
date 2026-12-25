import { useMemo, useState } from 'react';
import './founder-dashboard.css';
import {
  Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, Building2, BarChart3,
  ChevronDown, GripVertical, Maximize2, Minimize2, Plus, RotateCcw, ShieldCheck,
  ShoppingCart, Target, Users, X
} from 'lucide-react';

type Widget = {
  id: string;
  title: string;
  description: string;
  icon: typeof Activity;
  size: 'wide' | 'half' | 'quarter';
  group: string;
};

const DEFAULT_WIDGETS: Widget[] = [
  { id: 'primary-sales', title: 'Primary Sales', description: 'Company-wide approved primary sales', icon: ShoppingCart, size: 'quarter', group: 'Executive Overview' },
  { id: 'secondary-sales', title: 'Secondary Sales', description: 'Company-wide approved secondary sales', icon: Activity, size: 'quarter', group: 'Executive Overview' },
  { id: 'target-achievement', title: 'Target Achievement', description: 'Target compared with approved achievement', icon: Target, size: 'quarter', group: 'Executive Overview' },
  { id: 'sales-growth', title: 'Sales Growth', description: 'Daily, weekly and monthly growth trend', icon: BarChart3, size: 'quarter', group: 'Executive Overview' },
  { id: 'active-employees', title: 'Active Employees', description: 'Active employee directory summary', icon: Users, size: 'quarter', group: 'Executive Overview' },
  { id: 'active-db-points', title: 'Active DB Points', description: 'Active distributor point summary', icon: Building2, size: 'quarter', group: 'Executive Overview' },
  { id: 'pending-approvals', title: 'Pending Approvals', description: 'Items waiting in authorized workflows', icon: ShieldCheck, size: 'quarter', group: 'Executive Overview' },
  { id: 'critical-alerts', title: 'Critical Alerts', description: 'Unresolved critical notifications', icon: AlertTriangle, size: 'quarter', group: 'Executive Overview' },
  { id: 'company-overview', title: 'Company & Concern Overview', description: 'WEST, EAST and HEAD OFFICE under the active Company + Concern', icon: Building2, size: 'wide', group: 'Company Overview' },
  { id: 'business-analytics', title: 'Business Performance Analytics', description: 'Primary vs Secondary, target trends, region and SKU analysis', icon: BarChart3, size: 'wide', group: 'Business Analytics' },
  { id: 'department-performance', title: 'Department Performance', description: 'Only departments with verified operational data will appear', icon: Activity, size: 'half', group: 'Department Performance' },
  { id: 'people-organization', title: 'People & Organization', description: 'Members, account readiness and organization hierarchy', icon: Users, size: 'half', group: 'People & Organization' },
  { id: 'ai-business-intelligence', title: 'AI Business Intelligence', description: 'Evidence-based risks, forecasts and recommendations', icon: BarChart3, size: 'half', group: 'AI Business Intelligence' },
  { id: 'founder-control-tower', title: 'Founder Control Tower', description: 'System health, access, workflow and operational status', icon: ShieldCheck, size: 'half', group: 'Founder Control Tower' },
];

const GROUPS = ['Executive Overview', 'Company Overview', 'Business Analytics', 'Department Performance', 'People & Organization', 'AI Business Intelligence', 'Founder Control Tower'];

const WIDGET_DESTINATIONS: Record<string, string> = {
  'primary-sales': 'Daily Sales Report', 'secondary-sales': 'Reports',
  'target-achievement': 'Target & Achievement', 'sales-growth': 'Reports',
  'active-employees': 'Team Management', 'active-db-points': 'SKU & Stock',
  'pending-approvals': 'Daily Sales Report', 'critical-alerts': 'Notification Center',
  'company-overview': 'Team Management', 'business-analytics': 'Reports',
  'department-performance': 'Reports', 'people-organization': 'Team Management',
  'ai-business-intelligence': 'AI Business Intelligence', 'founder-control-tower': 'Settings',
};
export default function FounderDashboard({ onNavigate }: { onNavigate?: (page: string) => void }) {
  const [widgets, setWidgets] = useState<Widget[]>(DEFAULT_WIDGETS);
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [notice, setNotice] = useState('Your company-wide business command center');
  const [selectedGroup, setSelectedGroup] = useState('All sections');
  const [businessRootsExpanded, setBusinessRootsExpanded] = useState(true);

  const visibleWidgets = useMemo(
    () => widgets.filter(widget => !hiddenIds.includes(widget.id) && (selectedGroup === 'All sections' || widget.group === selectedGroup)),
    [widgets, hiddenIds, selectedGroup]
  );
  const availableWidgets = DEFAULT_WIDGETS.filter(widget => !widgets.some(current => current.id === widget.id));

  const moveWidget = (targetId: string) => {
    if (!draggingId || draggingId === targetId) return;
    setWidgets(current => {
      const next = [...current];
      const from = next.findIndex(widget => widget.id === draggingId);
      const to = next.findIndex(widget => widget.id === targetId);
      if (from < 0 || to < 0) return current;
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setDraggingId(null);
  };

  const toggleSize = (id: string) => setWidgets(current => current.map(widget =>
    widget.id === id ? { ...widget, size: widget.size === 'wide' ? 'half' : widget.size === 'half' ? 'quarter' : 'wide' } : widget
  ));

  const restoreDefaults = () => {
    setWidgets(DEFAULT_WIDGETS);
    setHiddenIds([]);
    setSelectedGroup('All sections');
    setNotice('Default Founder Dashboard layout restored in this preview.');
  };

  return (
    <main className="founder-dashboard">
      <section className="founder-hero">
        <div className="founder-hero-top">
          <div className="founder-identity">
            <img className="founder-profile-portrait" src={`${import.meta.env.BASE_URL}founder-perves-profile.svg`} alt="Md Perves Hossain, CEO and Founder" />
            <div className="founder-profile-copy"><h2>Md Perves Hossain</h2><strong>CEO &amp; FOUNDER</strong><span>PERVES IT FARM</span><small>Company-wide view · Active Company + Concern</small></div>
          </div>

        </div>
        <div className="founder-hero-bottom">
          <button
            type="button"
            className="founder-roots-toggle"
            aria-expanded={businessRootsExpanded}
            aria-controls="founder-business-root-actions"
            onClick={() => setBusinessRootsExpanded(value => !value)}
          >
            <strong className="founder-roots-label">All business roots</strong>
            <ChevronDown size={15} className={businessRootsExpanded ? 'is-expanded' : ''} />
          </button>
          {businessRootsExpanded && <div id="founder-business-root-actions" className="founder-toolbar-actions founder-roots-actions">
            <div className="founder-add-wrap">
              <button type="button" className="founder-action primary" onClick={() => setShowAdd(value => !value)}><Plus size={14}/> Add Widget</button>
              {showAdd && <div className="founder-add-menu">
                {availableWidgets.length ? availableWidgets.map(widget => <button key={widget.id} type="button" onClick={() => { setWidgets(current => [...current, widget]); setHiddenIds(current => current.filter(id => id !== widget.id)); setShowAdd(false); }}>{widget.title}</button>) : <span>All available widgets are already added.</span>}
              </div>}
            </div>
            <button type="button" className="founder-action" onClick={restoreDefaults}><RotateCcw size={13}/> Reset</button>
            <button type="button" className="founder-action" disabled title="Cloud layout saving will be connected in Phase 4">Save Layout</button>
          </div>}
        </div>
      </section>

      <div className="founder-filter-row">
        <label>Show section
          <select value={selectedGroup} onChange={event => setSelectedGroup(event.target.value)}>
            <option>All sections</option>
            {GROUPS.map(group => <option key={group}>{group}</option>)}
          </select>
        </label>
        <span className="founder-layout-hint"><GripVertical size={13}/> Drag cards to reorder · Resize with card controls</span>
      </div>

      {notice && <p className="founder-notice" role="status">{notice}</p>}

      <div className="founder-widget-grid">
        {visibleWidgets.map(widget => {
          const Icon = widget.icon;
          const isKpi = widget.group === 'Executive Overview';
          return <article
            key={widget.id}
            className={`founder-widget ${widget.size} ${isKpi ? 'kpi-widget' : ''} ${draggingId === widget.id ? 'dragging' : ''}`}
            draggable
            onDragStart={() => setDraggingId(widget.id)}
            onDragOver={event => event.preventDefault()}
            onDrop={() => moveWidget(widget.id)}
            onDragEnd={() => setDraggingId(null)}
            onClick={() => onNavigate?.(WIDGET_DESTINATIONS[widget.id] || 'Reports')}
            role="link" tabIndex={0}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onNavigate?.(WIDGET_DESTINATIONS[widget.id] || 'Reports'); } }}
          >
            <header className="founder-widget-heading">
              <div className="founder-widget-title"><span className="founder-widget-icon"><Icon size={15}/></span><div><h3>{widget.title}</h3><small>{widget.group}</small></div></div>
              <div className="founder-widget-controls">
                <button type="button" title="Resize widget" aria-label={`Resize ${widget.title}`} onClick={event => { event.stopPropagation(); toggleSize(widget.id); }}>{widget.size === 'wide' ? <Minimize2 size={13}/> : <Maximize2 size={13}/>}</button>
                <button type="button" title="Hide widget" aria-label={`Hide ${widget.title}`} onClick={event => { event.stopPropagation(); setHiddenIds(current => [...current, widget.id]); }}><X size={14}/></button>
              </div>
            </header>
            {isKpi ? <div className="founder-kpi-content"><strong>—</strong><span>Awaiting verified data integration</span></div> : <div className="founder-widget-placeholder">
              <div className="founder-placeholder-mark"><Icon size={23}/></div>
              <strong>{widget.description}</strong>
              <span>Live business insights will appear here when secure data integration is enabled.</span>
            </div>}
          </article>;
        })}
      </div>

      {hiddenIds.length > 0 && <section className="founder-hidden-panel">
        <strong>Hidden widgets</strong>
        <div>{hiddenIds.map(id => {
          const widget = widgets.find(item => item.id === id);
          return widget ? <button type="button" key={id} onClick={() => setHiddenIds(current => current.filter(value => value !== id))}>{widget.title} · Show</button> : null;
        })}</div>
      </section>}

      <footer className="founder-dashboard-footer">
        <span><ArrowUpRight size={13}/> Positive · <ArrowDownRight size={13}/> Decline · <AlertTriangle size={13}/> Attention</span>
        <span>Audit metrics remain unavailable until production audit logging is implemented.</span>
      </footer>
    </main>
  );
}
