import { useState } from 'react';
import { Download, FileOutput, Printer, ChevronDown } from 'lucide-react';

type Props = { onExcel: () => void; onDownloadExcel?: () => void; onPdf: () => void; onPrint?: () => void; className?: string };

export default function ReportExportActions({ onExcel, onDownloadExcel, onPdf, onPrint, className = '' }: Props) {
  const [openMenu, setOpenMenu] = useState<'download' | 'export' | null>(null);
  const printReport = onPrint ?? (() => window.print());
  const run = (action: () => void) => { action(); setOpenMenu(null); };
  return <div className={'report-export-actions ' + className} role="group" aria-label="Report export actions">
    <div className="report-export-menu">
      <button type="button" className="report-export-icon" onClick={() => setOpenMenu(openMenu === 'download' ? null : 'download')} aria-expanded={openMenu === 'download'} title="Download" aria-label="Download"><Download size={16}/><ChevronDown size={9}/></button>
      {openMenu === 'download' && <div className="report-export-popover" role="menu">
        <button type="button" role="menuitem" onClick={() => run(onDownloadExcel ?? onExcel)}>Excel File</button>
        <button type="button" role="menuitem" onClick={() => run(onPdf)}>PDF File</button>
      </div>}
    </div>
    <div className="report-export-menu">
      <button type="button" className="report-export-icon" onClick={() => setOpenMenu(openMenu === 'export' ? null : 'export')} aria-expanded={openMenu === 'export'} title="Export" aria-label="Export"><FileOutput size={16}/><ChevronDown size={9}/></button>
      {openMenu === 'export' && <div className="report-export-popover" role="menu">
        <button type="button" role="menuitem" onClick={() => run(onExcel)}>Download Excel File</button>
      </div>}
    </div>
    <button type="button" className="report-export-icon" onClick={printReport} title="Print" aria-label="Print"><Printer size={16}/></button>
    <style>{'.report-export-actions{display:inline-flex;align-items:center;gap:5px}.report-export-menu{position:relative}.report-export-icon{height:25px;min-width:25px;display:inline-flex;align-items:center;justify-content:center;gap:1px;padding:3px;border:1px solid #d7dee8;border-radius:4px;background:#fff;color:#2563eb;cursor:pointer}.report-export-icon:hover{background:#f1f5f9;border-color:#94a3b8}.report-export-popover{position:absolute;z-index:30;right:0;top:calc(100% + 4px);min-width:142px;padding:3px;background:#fff;border:1px solid #cbd5e1;border-radius:5px;box-shadow:0 5px 16px #0f172a20;display:grid;gap:2px}.report-export-popover button{border:0;background:#fff;color:#17212b;text-align:left;font-size:9px;padding:7px 8px;border-radius:3px;white-space:nowrap;cursor:pointer}.report-export-popover button:hover{background:#f1f5f9}@media print{.report-export-actions{display:none!important}}'}</style>
  </div>;
}
