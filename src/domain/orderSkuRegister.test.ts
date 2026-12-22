import { describe, expect, it } from 'vitest';
import { buildImsSkuRegister, buildOrderSkuRegister } from './orderSkuRegister';

describe('Order and IMS SKU registers', () => {
  it('shows every active master SKU once with serials 1 through 60', () => {
    const master = Array.from({ length: 60 }, (_, i) => ({
      code: String(100 + i), category: i % 2 ? 'BISCUITS' : 'BAKERY', subcategory: 'Group',
    }));
    const rows = buildOrderSkuRegister(master);
    expect(rows).toHaveLength(60);
    expect(rows.map((row) => row.serial)).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
    expect(new Set(rows.map((row) => row.sku.code)).size).toBe(60);
    expect(rows.map((row) => row.sku.category)).toEqual([...rows.map((row) => row.sku.category)].sort());
  });

  it('keeps IMS limited to previous-day Order SKUs, removes duplicates, and follows master order', () => {
    const master = [{ code: '705' }, { code: '734' }, { code: '722' }];
    const rows = buildImsSkuRegister(
      [{ skuCode: '734', cartons: 2 }, { skuCode: '734', cartons: 1 }, { skuCode: '705', cartons: 3 }],
      master,
    );
    expect(rows.map((sku) => sku.code)).toEqual(['705', '734']);
  });
});

describe('SKU category and subcategory ordering', () => {
  it('sorts category, then subcategory, then SKU code', () => {
    const master = [
      { code: '20', category: 'BISCUITS', subcategory: 'Sweet' },
      { code: '10', category: 'BAKERY', subcategory: 'Toast' },
      { code: '8', category: 'BISCUITS', subcategory: 'Energy' },
      { code: '2', category: 'BISCUITS', subcategory: 'Energy' },
    ];
    expect(buildOrderSkuRegister(master).map(({ sku }) => sku.code))
      .toEqual(['10', '2', '8', '20']);
  });
});
