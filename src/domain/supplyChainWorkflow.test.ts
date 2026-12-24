import { describe, expect, it } from 'vitest';
import {
  depositProofObjectPath,
  nextSupplyChainRole,
  rollbackSupplyChainRoles,
  validateDepositProofFile
} from './supplyChainWorkflow';

describe('Supply Chain approval route', () => {
  it('returns the exact next role for every approval stage', () => {
    expect([1, 2, 3, 4, 5, 6].map(nextSupplyChainRole)).toEqual([
      'rsm', 'admin_department', 'order_management', 'finance', 'distribution_manager', 'depot'
    ]);
    expect(nextSupplyChainRole(7)).toBeNull();
  });

  it('only offers earlier approval roles for rollback', () => {
    expect(rollbackSupplyChainRoles(1)).toEqual([]);
    expect(rollbackSupplyChainRoles(2)).toEqual(['asm']);
    expect(rollbackSupplyChainRoles(4)).toEqual(['asm', 'rsm', 'admin_department']);
    expect(rollbackSupplyChainRoles(7)).toEqual([
      'asm', 'rsm', 'admin_department', 'order_management', 'finance', 'distribution_manager'
    ]);
  });
});

describe('private deposit proof validation', () => {
  it('builds a tenant/distributor/uploader scoped object path', () => {
    expect(depositProofObjectPath('company','concern','db','user','file','PDF'))
      .toBe('company/concern/db/user/file.pdf');
  });

  it('rejects unsupported extensions', () => {
    expect(() => depositProofObjectPath('c','n','d','u','f','exe')).toThrow();
  });

  it('accepts a valid PDF and rejects a file with an unsupported MIME type or extension', () => {
    expect(validateDepositProofFile({ name: 'deposit.pdf', type: 'application/pdf', size: 1024 } as File)).toBeNull();
    expect(validateDepositProofFile({ name: 'proof.exe', type: 'application/octet-stream', size: 4 } as File))
      .toContain('PDF, PNG');
  });
});
