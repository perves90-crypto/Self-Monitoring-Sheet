import { useEffect, useState } from 'react';
import SupplyChainMasterDataImport from './SupplyChainMasterDataImport';
import CompanySetupWizard from './CompanySetupWizard';
import DepotInventory from './DepotInventory';

const retainedSections = ['Master Data Import', 'Depot Inventory Overview', 'Batch-wise Stock'];

export default function SupplyChainManagement({ role, companyId, concernId, canManageMasterData = false, isSystemOwner = false }: {
  role: string | null;
  companyId: string | null;
  concernId: string | null;
  canManageMasterData?: boolean;
  isSystemOwner?: boolean;
}) {
  const [section, setSection] = useState(() => {
    try {
      const saved = localStorage.getItem('sms-active-submenu-name') || '';
      return retainedSections.includes(saved) ? saved : 'Depot Inventory Overview';
    } catch { return 'Depot Inventory Overview'; }
  });

  useEffect(() => {
    const saved = (() => { try { return localStorage.getItem('sms-active-submenu-name'); } catch { return null; } })();
    if (saved && retainedSections.includes(saved)) setSection(saved);
    const syncSection = (event: Event) => {
      const next = (event as CustomEvent<string>).detail;
      if (typeof next === 'string' && retainedSections.includes(next)) setSection(next);
    };
    window.addEventListener('sms-active-submenu-updated', syncSection);
    return () => window.removeEventListener('sms-active-submenu-updated', syncSection);
  }, []);

  if (!isSystemOwner && !role && !(section !== 'Master Data Import' && canManageMasterData)) {
    return <main className="secondary-page"><section className="coming-panel"><h2>Supply Chain Management</h2><p>No active Supply Chain role is assigned to this account. Ask the administrator to assign an approved Supply Chain role.</p></section></main>;
  }

  return <main className="secondary-page supply-chain-page">
    <section className="supply-chain-heading">
      <div><span className="supply-chain-eyebrow">SUPPLY CHAIN MASTER & INVENTORY</span><h2>{section}</h2><p>Demand, order, invoice, delivery and collection workflows have been retired from this menu.</p></div>
    </section>
    {section === 'Master Data Import'
      ? (isSystemOwner || role === 'admin_department' || role === 'distribution_manager')
        ? <><CompanySetupWizard /><SupplyChainMasterDataImport companyId={companyId} concernId={concernId} role={role} /></>
        : <section className="supply-chain-register"><h3>Access Restricted</h3><p>Only an assigned Admin Department or Distribution Manager, or the Founder / System Owner, can validate or import Supply Chain master data.</p></section>
      : <DepotInventory role={role} canManageMasterData={canManageMasterData} />}
  </main>;
}
