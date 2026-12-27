import { describe, expect, it } from 'vitest';
import { isBackupRetentionCandidate } from './imsBackupRetention';

describe('IMS backup retention retry eligibility', () => {
  it('retains completed and restored backups as cleanup candidates', () => {
    expect(isBackupRetentionCandidate({ status: 'completed' })).toBe(true);
    expect(isBackupRetentionCandidate({ status: 'restored' })).toBe(true);
  });

  it('retries a partial run only when a previous retention deletion is pending', () => {
    expect(isBackupRetentionCandidate({ status: 'partial' })).toBe(false);
    expect(isBackupRetentionCandidate({
      status: 'partial',
      destinations: { _retention: { pending: true } },
    })).toBe(true);
    expect(isBackupRetentionCandidate({
      status: 'partial',
      destinations: { _retention: { pending: false } },
    })).toBe(false);
  });

  it('does not treat unrelated states as retention candidates', () => {
    for (const status of ['running', 'failed', 'pruned', 'cancelled']) {
      expect(isBackupRetentionCandidate({ status })).toBe(false);
    }
  });
});
