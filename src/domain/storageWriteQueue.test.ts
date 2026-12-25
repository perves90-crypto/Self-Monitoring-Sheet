import { describe, expect, it } from 'vitest';
import { enqueueStorageWrite } from './storageWriteQueue';

describe('enqueueStorageWrite', () => {
  it('runs writes for the same storage key in invocation order', async () => {
    const events: string[] = [];
    let releaseFirst!: () => void;
    let markFirstStarted!: () => void;
    const firstStarted = new Promise<void>(resolve => { markFirstStarted = resolve; });
    const firstGate = new Promise<void>(resolve => { releaseFirst = resolve; });

    const first = enqueueStorageWrite('same-key-order', async () => {
      events.push('first-start');
      markFirstStarted();
      await firstGate;
      events.push('first-end');
    });
    const second = enqueueStorageWrite('same-key-order', async () => {
      events.push('second');
    });

    await firstStarted;
    expect(events).toEqual(['first-start']);
    releaseFirst();
    await Promise.all([first, second]);
    expect(events).toEqual(['first-start', 'first-end', 'second']);
  });

  it('continues the queue after an earlier write fails', async () => {
    const events: string[] = [];
    const first = enqueueStorageWrite('same-key-failure', async () => {
      events.push('failed-write');
      throw new Error('expected failure');
    });
    const second = enqueueStorageWrite('same-key-failure', async () => {
      events.push('next-write');
    });

    await expect(first).rejects.toThrow('expected failure');
    await expect(second).resolves.toBeUndefined();
    expect(events).toEqual(['failed-write', 'next-write']);
  });

  it('allows different storage keys to proceed independently', async () => {
    const events: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>(resolve => { releaseFirst = resolve; });

    const blocked = enqueueStorageWrite('independent-key-a', async () => {
      events.push('blocked-start');
      await firstGate;
      events.push('blocked-end');
    });
    const independent = enqueueStorageWrite('independent-key-b', async () => {
      events.push('independent');
    });

    await independent;
    expect(events).toEqual(['blocked-start', 'independent']);
    releaseFirst();
    await blocked;
    expect(events).toEqual(['blocked-start', 'independent', 'blocked-end']);
  });
});
