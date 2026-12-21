const storageWriteQueues = new Map<string, Promise<void>>();

/**
 * Serialize writes for one storage key while allowing unrelated documents
 * to sync independently. A failed write never blocks the next queued write.
 */
export function enqueueStorageWrite(storageKey: string, operation: () => Promise<void>): Promise<void> {
  const previous = storageWriteQueues.get(storageKey) || Promise.resolve();
  const current = previous.catch(() => undefined).then(operation);
  storageWriteQueues.set(storageKey, current);
  void current.finally(() => {
    if (storageWriteQueues.get(storageKey) === current) {
      storageWriteQueues.delete(storageKey);
    }
  }).catch(() => undefined);
  return current;
}
