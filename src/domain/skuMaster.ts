export type CentralSkuRecord = {
  id: string; code: string; name: string; category: string; subcategory?: string;
  productCode?: string; unit: string; piecesPerCarton?: number; packSize?: string;
  barcode?: string; customFields?: Record<string, string>; tpRateManual?: boolean; opening: number; stock: number;
  reorder: number; price: number; dpRate?: number; tpRate?: number; active: boolean;
};
export const SKU_MASTER_STORAGE_KEY = 'sms-sku-stock-v1';
export const SKU_MASTER_FIELDS_KEY = 'sms-sku-master-fields-v1';
const COMPANY_SKU_MASTER = [["705","Dry Cake-25gm","BAKERY","Dry Cake",354,375],["734","Ghee Toast Biscuit-15gm","BAKERY","Ghee Toast",181,192],["722","Ghee Toast 250gm","BAKERY","Ghee Toast",283,300],["737","Sweet Toast 250gm","BAKERY","Sweet Toast",283,300],["723","Plain Toast-250gm","BAKERY","Plain Toast",254,269],["801","Energy Biscuit-16gm","BISCUITS","Energy Biscuit",179,190],["802","Energy Biscuit-40gm","BISCUITS","Energy Biscuit",179,190],["843","Energy Biscuit-40gm.16","BISCUITS","Energy Biscuit",120,127],["803","Energy Biscuit-150gm","BISCUITS","Energy Biscuit",189,200],["804","Sweet Nut Biscuit-18gm","BISCUITS","Sweet Nut Biscuit",181,192],["822","Sweet Nut Biscuit 40gm","BISCUITS","Sweet Nut Biscuit",179,190],["830","Sweet Nut Biscuit-175gm","BISCUITS","Sweet Nut Biscuit",302,320],["807","Milk Biscuit-40gm","BISCUITS","Milk Biscuit",177,188],["845","Milk Marie Biscuit 16gm","BISCUITS","Milk Marie Biscuit",181,192],["848","Milk Marie Biscuit 40gm","BISCUITS","Milk Marie Biscuit",179,190],["827","Milk Marie Biscuit 180gm","BISCUITS","Milk Marie Biscuit",283,300],["813","Lexus-16gm","BISCUITS","Lexus Biscuit",174,184],["814","Lexus-40gm","BISCUITS","Lexus Biscuit",181,192],["815","Lexus-192gm","BISCUITS","Lexus Biscuit",698,740],["823","Orange Full Biscuit 40gm","BISCUITS","Orange Biscuit",177,188],["808","Orange Biscuit-170gm","BISCUITS","Orange Biscuit",202,214],["846","Orange Cream Biscuit-18gm","BISCUITS","Orange Cream Biscuit",271,287],["847","Pineapple Cream Biscuit-18gm","BISCUITS","Pineapple Cream Biscuit",271,287],["819","Salty Sooper Biscuit 40gm","BISCUITS","Salty Sooper Biscuit",177,188],["820","Horlicks Biscuit 170gm","BISCUITS","Horlicks Biscuit",261,277],["840","Great Choice Salted Biscuit 80gm","BISCUITS","Great Choice Salted Biscuit",362,384],["709","Vanilla Plain Cake-10gm","CAKE","Vanilla Plain Cake",271,287],["710","Milk Plain Cake-10gm","CAKE","Milk Plain Cake",271,287],["1010","Potato Cracker-12gm","CRACKERS","Potato Cracker",566,600],["1011","Sizzler Cracker-12gm","CRACKERS","Sizzler Cracker",566,600],["920","Tamarind Candy-2.0gm","CANDY","Tamarind Candy",1800,1908],["919","Milk Candy-2.0gm","CANDY","Milk Candy",1800,1908],["916","Litchi Candy-2.0gm","CANDY","Litchi Candy",1800,1908],["901","Green Mango Candy-2.0gm","CANDY","Green Mango Candy",1800,1908],["926","Pulse Candy-3.6gm","CANDY","Pulse Candy",1596,1692],["927","Assorted Lollipop-8gm","CANDY","Assorted Lollipop",1980,2099],["1050","Bar-B-Q Chanachur-22gm","SNACKS","Bar-B-Q Chanachur",1448,1535],["1051","Bar-B-Q Chanachur-150gm","SNACKS","Bar-B-Q Chanachur",1811,1920],["1052","Bar-B-Q Chanachur-300gm","SNACKS","Bar-B-Q Chanachur",1807,1915],["1053","Jhal Chanachur-22gm","SNACKS","Jhal Chanachur",1448,1535],["1054","Jhal Chanachur-150gm","SNACKS","Jhal Chanachur",1811,1920],["1055","Jhal Chanachur-300gm","SNACKS","Jhal Chanachur",1807,1915],["1008","Motor Bhaja-10gm","SNACKS","Motor Bhaja",1444,1531],["1009","Dal Bhaja-12gm","SNACKS","Dal Bhaja",1428,1514],["1034","Lachha Semai-200gm","SEMAI","Lachha Semai",715,758],["924","Wafer Milk Flavour-12gm","WAFER","Milk Wafer",256,271],["925","Wafer Strawberry Flavour-12gm","WAFER","Strawberry Wafer",256,271],["1415","Noodles(Masala) 30gm Chain","NOODLES","Masala Noodles",1051,1114],["1407","Noodles(Masala) - (50*8)","NOODLES","Masala Noodles",538,570],["1408","Noodles(Chicken) - (50*8)","NOODLES","Chicken Noodles",538,570],["1417","Noodles(Masala) - (62*8)","NOODLES","Masala Noodles",1414,1499],["1418","Noodles(Chicken) - (62*8)","NOODLES","Chicken Noodles",1414,1499],["1411","Noodles(Masala) - (50*4)","NOODLES","Masala Noodles",566,600],["207","Puffed Rice -500gm","PUFFED RICE","Puffed Rice",882,935],["208","Puffed Rice 1kg","PUFFED RICE","Puffed Rice",960,1018],["1313","Tasty Saline 10gm","POWDER DRINKS","Tasty Saline",900,954],["1328","Orange Powder Drink 8gm.432","POWDER DRINKS","Orange Powder Drink",1590,1685],["1330","Mango Powder Drink 8gm.432","POWDER DRINKS","Mango Powder Drink",1590,1685],["1326","Mango Powder Drink 20gm","POWDER DRINKS","Mango Powder Drink",1981,2100],["1329","Orange Powder Drink 20gm","POWDER DRINKS","Orange Powder Drink",1981,2100]] as const;

const COMPANY_SKU_PIECES_PER_CARTON:Record<string,number> = {"207":16,"208":10,"705":48,"709":72,"710":72,"722":6,"723":6,"734":48,"737":6,"801":48,"802":24,"803":6,"804":48,"807":24,"808":6,"813":48,"814":24,"815":12,"819":24,"820":6,"822":24,"823":24,"827":8,"830":8,"840":24,"843":16,"845":48,"846":72,"847":72,"848":24,"901":12,"916":12,"919":12,"920":12,"924":72,"925":72,"926":12,"927":6,"1008":384,"1009":384,"1010":80,"1011":80,"1034":24,"1050":192,"1051":48,"1052":24,"1053":192,"1054":48,"1055":24,"1313":12,"1326":288,"1328":432,"1329":288,"1330":432,"1407":6,"1408":6,"1411":24,"1415":144,"1417":12,"1418":12};
/** Preserve the exact sequence defined in the company SKU workbook/master file. */
export function sortCentralSkusByCompanyMasterOrder<T extends {
  sku_code: string;
  category?: string | null;
  sub_category?: string | null;
}>(rows: readonly T[]): T[] {
  const masterOrder = new Map(COMPANY_SKU_MASTER.map(([code], index) => [code.toUpperCase(), index]));
  return rows.slice().sort((a, b) => {
    const aIndex = masterOrder.get(a.sku_code.trim().toUpperCase());
    const bIndex = masterOrder.get(b.sku_code.trim().toUpperCase());
    if (aIndex !== undefined || bIndex !== undefined) {
      if (aIndex === undefined) return 1;
      if (bIndex === undefined) return -1;
      return aIndex - bIndex;
    }
    return (a.category || '').localeCompare(b.category || '') ||
      (a.sub_category || '').localeCompare(b.sub_category || '') ||
      a.sku_code.localeCompare(b.sku_code, undefined, { numeric: true, sensitivity: 'base' });
  });
}

function seedCompanySkus(): CentralSkuRecord[] {
  return COMPANY_SKU_MASTER.map(([code, name, category, subcategory, dpRate, tpRate]) => ({
    id: 'master-' + code, code, name, category, subcategory, unit: 'Carton',
    piecesPerCarton: COMPANY_SKU_PIECES_PER_CARTON[code], opening: 0, stock: 0, reorder: 0, price: dpRate, dpRate, tpRate, active: true,
  }));
}

/** Map the authenticated central SKU catalogue to the shared dashboard calculation shape.
 * Only immutable company defaults (such as pieces per carton and historical rate fallbacks)
 * come from the bundled reference master; active status, names and classifications come from Supabase.
 */
export function mapCentralSkuItems(rows: readonly {
  id: string;
  sku_code: string;
  sku_name: string;
  category: string | null;
  sub_category: string | null;
  unit: string | null;
  is_active: boolean;
}[]): CentralSkuRecord[] {
  const defaults = new Map(seedCompanySkus().map(item => [item.code.toUpperCase(), item]));
  return rows.map(row => {
    const code = String(row.sku_code || '').trim();
    const fallback = defaults.get(code.toUpperCase());
    return {
      id: row.id,
      code,
      name: row.sku_name || fallback?.name || code,
      category: row.category || fallback?.category || '',
      subcategory: row.sub_category || fallback?.subcategory || '',
      unit: row.unit || fallback?.unit || 'Carton',
      piecesPerCarton: COMPANY_SKU_PIECES_PER_CARTON[code] ?? fallback?.piecesPerCarton ?? 0,
      opening: 0,
      stock: 0,
      reorder: 0,
      price: fallback?.price ?? 0,
      dpRate: fallback?.dpRate ?? 0,
      tpRate: fallback?.tpRate ?? 0,
      active: row.is_active === true,
    };
  });
}


/** Read the same SKU catalogue maintained by SKU & Stock. */
export function getCentralSkuMaster(): CentralSkuRecord[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SKU_MASTER_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const existing: CentralSkuRecord[] = Array.isArray(parsed.skus) ? parsed.skus : [];
    const byCode = new Map(existing.map((sku) => [String(sku.code).trim().toUpperCase(), sku]));
    let changed = false;
    for (const seeded of seedCompanySkus()) {
      const key = seeded.code.toUpperCase();
      if (!byCode.has(key)) {
        byCode.set(key, seeded);
        changed = true;
      } else {
        const current=byCode.get(key)!;
        if (!current.piecesPerCarton && seeded.piecesPerCarton) {
          byCode.set(key,{...current,piecesPerCarton:seeded.piecesPerCarton});
          changed=true;
        }
      }
    }
    const merged = Array.from(byCode.values());
    if (changed || !raw || !Array.isArray(parsed.skus)) {
      localStorage.setItem(SKU_MASTER_STORAGE_KEY, JSON.stringify({
        ...parsed,
        skus: merged,
        movements: Array.isArray(parsed.movements) ? parsed.movements : [],
      }));
    }
    return merged;
  } catch { return []; }
}
export function getCentralSkuByCode(code: string): CentralSkuRecord | undefined {
  const normalized = code.trim().toUpperCase();
  return getCentralSkuMaster().find((sku) => sku.code.toUpperCase() === normalized);
}
export function getCentralSkuMasterFields(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(SKU_MASTER_FIELDS_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch { return []; }
}
