import { Printer } from 'lucide-react';

type Props = { onExcel: () => void; onPdf: () => void; onPrint?: () => void; className?: string };

export default function ReportExportActions({ onExcel, onPdf, onPrint, className = '' }: Props) {
  const printReport = onPrint ?? (() => window.print());
  return <div className={'report-export-actions ' + className} role="group" aria-label="Report export actions">
    <button type="button" onClick={onExcel} title="Download Excel File" aria-label="Download Excel File">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3.5h11.5L20 8v12.5H4z" fill="#217346"/><path d="M15.5 3.5V8H20" fill="#33A852"/><path d="M2 7h11v13H2z" fill="#185C37"/><path d="m4.7 10 1.8 2.6L8.3 10h1.8l-2.7 3.8 2.7 3.8H8.2l-1.7-2.5-1.7 2.5H3l2.7-3.8L3 10z" fill="#fff"/></svg>
    </button>
    <button type="button" onClick={onPdf} title="Download PDF File" aria-label="Download PDF File">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 2.5h10l4 4v15H5z" fill="#fff" stroke="#dc4545" strokeWidth="1.5"/><path d="M15 2.5v4h4" fill="#fee2e2" stroke="#dc4545" strokeWidth="1.2"/><path d="M7 12h10v5H7z" fill="#dc4545"/><text x="12" y="15.7" textAnchor="middle" fontSize="4.2" fontWeight="800" fill="#fff">PDF</text><path d="M8 9h7" stroke="#dc4545" strokeWidth="1"/></svg>
    </button>
    <button type="button" onClick={printReport} title="Print Report" aria-label="Print Report"><Printer size={17} strokeWidth={2.2}/></button>
    <style>{`.report-export-actions{display:inline-flex;align-items:center;gap:5px}.report-export-actions button{width:25px;height:25px;display:inline-flex;align-items:center;justify-content:center;padding:3px;border:1px solid #d7dee8;border-radius:4px;background:#fff;color:#2563eb;cursor:pointer}.report-export-actions button:hover{background:#f1f5f9;border-color:#94a3b8}.report-export-actions svg{width:18px;height:18px;display:block}@media print{.report-export-actions{display:none!important}}`}</style>
  </div>;
}
