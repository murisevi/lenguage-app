import type {
  LocalCollectionLike,
  LocalDbLike,
  LocalTableLike,
  MetaRow,
  PendingContentDeleteRow,
  StoredEventRow,
  StoredImportedContentRow,
  StoredMediaRow,
  StoredTakeRow,
} from '../../src/db/localDb.ts';

export class MemoryTable<T extends Record<string, unknown>, K extends string> implements LocalTableLike<T, K> {
  private readonly rows = new Map<K, T>();
  private readonly primaryKey: keyof T;

  constructor(primaryKey: keyof T) {
    this.primaryKey = primaryKey;
  }

  async get(key: K): Promise<T | undefined> {
    const row = this.rows.get(key);
    return row ? { ...row } : undefined;
  }

  async put(item: T): Promise<K> {
    const key = item[this.primaryKey] as K;
    this.rows.set(key, { ...item });
    return key;
  }

  async bulkGet(keys: readonly K[]): Promise<(T | undefined)[]> {
    return keys.map((k) => {
      const row = this.rows.get(k);
      return row ? { ...row } : undefined;
    });
  }

  async bulkPut(items: readonly T[]): Promise<void> {
    for (const item of items) {
      const key = item[this.primaryKey] as K;
      this.rows.set(key, { ...item });
    }
  }

  async update(key: K, changes: Partial<T>): Promise<number> {
    const existing = this.rows.get(key);
    if (!existing) return 0;
    this.rows.set(key, { ...existing, ...changes });
    return 1;
  }

  async delete(key: K): Promise<void> {
    this.rows.delete(key);
  }

  async toArray(): Promise<T[]> {
    return [...this.rows.values()].map((r) => ({ ...r }));
  }

  where(index: string): { equals(value: string | number): LocalCollectionLike<T> } {
    return {
      equals: (value: string | number): LocalCollectionLike<T> => {
        const matchedKeys = () =>
          [...this.rows.entries()]
            .filter(([, row]) => row[index] === value)
            .map(([k]) => k);

        return {
          toArray: async () => matchedKeys().map((k) => ({ ...this.rows.get(k)! })),
          count: async () => matchedKeys().length,
          limit: (n: number) => ({
            toArray: async () =>
              matchedKeys()
                .slice(0, n)
                .map((k) => ({ ...this.rows.get(k)! })),
          }),
          filter: (fn: (item: T) => boolean) => ({
            toArray: async () =>
              matchedKeys()
                .map((k) => ({ ...this.rows.get(k)! }))
                .filter(fn),
            modify: async (changes: Partial<T>) => {
              let count = 0;
              for (const k of matchedKeys()) {
                const current = this.rows.get(k)!;
                if (fn(current)) {
                  this.rows.set(k, { ...current, ...changes });
                  count += 1;
                }
              }
              return count;
            },
          }),
        };
      },
    };
  }
}

export function createMemoryDb(): LocalDbLike {
  return {
    events: new MemoryTable<StoredEventRow, string>('eventId'),
    importedContents: new MemoryTable<StoredImportedContentRow, string>('id'),
    media: new MemoryTable<StoredMediaRow, string>('id'),
    pendingDeletes: new MemoryTable<PendingContentDeleteRow, string>('contentId'),
    takes: new MemoryTable<StoredTakeRow, string>('id'),
    meta: new MemoryTable<MetaRow, string>('key'),
  };
}

