import { describe, expect, it } from 'vitest';
import { sortCentralSkusByCompanyMasterOrder } from './skuMaster';

describe('central sales SKU order', () => {
  it('uses the exact company master file sequence instead of alphabetic or numeric sorting', () => {
    const rows = [
      { sku_code: '843', category: 'BISCUITS', sub_category: 'Energy Biscuit' },
      { sku_code: '723', category: 'BAKERY', sub_category: 'Plain Toast' },
      { sku_code: '734', category: 'BAKERY', sub_category: 'Ghee Toast' },
      { sku_code: '705', category: 'BAKERY', sub_category: 'Dry Cake' },
      { sku_code: '801', category: 'BISCUITS', sub_category: 'Energy Biscuit' },
    ];
    expect(sortCentralSkusByCompanyMasterOrder(rows).map(row => row.sku_code))
      .toEqual(['705', '734', '723', '801', '843']);
  });

  it('places custom SKUs after the company master and sorts them by category/subcategory/code', () => {
    const rows = [
      { sku_code: 'X20', category: 'ZED', sub_category: 'Sweet' },
      { sku_code: '705', category: 'BAKERY', sub_category: 'Dry Cake' },
      { sku_code: 'X10', category: 'ALPHA', sub_category: 'Plain' },
    ];
    expect(sortCentralSkusByCompanyMasterOrder(rows).map(row => row.sku_code))
      .toEqual(['705', 'X10', 'X20']);
  });
});
