import type { OutboxLeaseRecord, OutboxRecord } from './types.ts';

export const PILGRIM_OFFLINE_DB_NAME = 'pilgrim-offline-v3';
export const PILGRIM_OFFLINE_DB_VERSION = 1;

const STORE_OUTBOX = 'outbox';
const STORE_LEASES = 'leases';
const STORE_META = 'meta';
const INDEX_ACCOUNT_UID = 'byAccountUid';
const INDEX_STATUS = 'byStatus';

export type OutboxStorageErrorCode =
  | 'STORAGE_QUOTA_EXCEEDED'
  | 'TX_ABORTED'
  | 'IDB_UNAVAILABLE'
  | 'IDB_ERROR';

export class OutboxStorageError extends Error {
  readonly code: OutboxStorageErrorCode;

  constructor(code: OutboxStorageErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'OutboxStorageError';
    this.code = code;
  }
}

export function classifyIdbError(
  err: unknown,
  fallback: OutboxStorageErrorCode = 'IDB_ERROR',
): OutboxStorageErrorCode {
  if (err && typeof err === 'object') {
    const name = 'name' in err && typeof err.name === 'string' ? err.name : '';
    if (name === 'QuotaExceededError') {
      return 'STORAGE_QUOTA_EXCEEDED';
    }
    if (name === 'AbortError') {
      return 'TX_ABORTED';
    }
  }
  return fallback;
}

interface MetaEntry {
  key: string;
  value: unknown;
}

export interface PilgrimOfflineStoreOptions {
  indexedDB?: IDBFactory | null | undefined;
  dbName?: string | undefined;
  version?: number | undefined;
}

export class PilgrimOfflineStore {
  private readonly idbFactory: IDBFactory | null;
  private readonly dbName: string;
  private readonly version: number;
  private dbPromise: Promise<IDBDatabase> | null = null;
  private openDb: IDBDatabase | null = null;

  constructor(options: PilgrimOfflineStoreOptions = {}) {
    if (options.indexedDB !== undefined) {
      this.idbFactory = options.indexedDB;
    } else if (typeof globalThis !== 'undefined' && 'indexedDB' in globalThis) {
      this.idbFactory = globalThis.indexedDB ?? null;
    } else {
      this.idbFactory = null;
    }
    this.dbName = options.dbName ?? PILGRIM_OFFLINE_DB_NAME;
    this.version = options.version ?? PILGRIM_OFFLINE_DB_VERSION;
  }

  async open(): Promise<IDBDatabase> {
    if (this.openDb) {
      return this.openDb;
    }
    if (this.dbPromise) {
      return this.dbPromise;
    }
    const factory = this.idbFactory;
    if (!factory) {
      throw new OutboxStorageError(
        'IDB_UNAVAILABLE',
        '이 브라우저 환경에서는 IndexedDB를 사용할 수 없습니다.',
      );
    }

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest;
      try {
        request = factory.open(this.dbName, this.version);
      } catch (err) {
        this.dbPromise = null;
        reject(
          new OutboxStorageError(
            classifyIdbError(err, 'IDB_UNAVAILABLE'),
            'IndexedDB를 열지 못했습니다.',
            { cause: err },
          ),
        );
        return;
      }

      request.onupgradeneeded = () => {
        const db = request.result;
        let outboxStore: IDBObjectStore;
        if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
          outboxStore = db.createObjectStore(STORE_OUTBOX, { keyPath: 'id' });
        } else if (request.transaction) {
          outboxStore = request.transaction.objectStore(STORE_OUTBOX);
        } else {
          return;
        }
        if (!outboxStore.indexNames.contains(INDEX_ACCOUNT_UID)) {
          outboxStore.createIndex(INDEX_ACCOUNT_UID, ['accountId', 'firebaseUid'], { unique: false });
        }
        if (!outboxStore.indexNames.contains(INDEX_STATUS)) {
          outboxStore.createIndex(INDEX_STATUS, 'status', { unique: false });
        }

        if (!db.objectStoreNames.contains(STORE_LEASES)) {
          db.createObjectStore(STORE_LEASES, { keyPath: 'name' });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          if (this.openDb === db) {
            this.openDb = null;
          }
          this.dbPromise = null;
        };
        this.openDb = db;
        resolve(db);
      };

      request.onerror = () => {
        this.dbPromise = null;
        const code = classifyIdbError(request.error, 'IDB_ERROR');
        reject(
          new OutboxStorageError(code, 'IndexedDB 초기화에 실패했습니다.', {
            cause: request.error,
          }),
        );
      };

      request.onblocked = () => {
        this.dbPromise = null;
        reject(
          new OutboxStorageError(
            'IDB_ERROR',
            '다른 탭의 데이터베이스 업그레이드 대기로 IndexedDB가 차단되었습니다.',
          ),
        );
      };
    });

    return this.dbPromise;
  }

  close(): void {
    if (this.openDb) {
      this.openDb.close();
      this.openDb = null;
    }
    this.dbPromise = null;
  }

  /**
   * 경계 #2: 모든 IndexedDB 작업은 `IDBTransaction.oncomplete` 이후에만 성공으로 확정된다.
   * `IDBRequest.onsuccess`만으로 성공 반환하지 않으며, `onabort`/`onerror` 시 실패로 거부한다.
   */
  private async runTransaction<T>(
    storeNames: string | string[],
    mode: IDBTransactionMode,
    executor: (tx: IDBTransaction, setResult: (value: T) => void) => void,
  ): Promise<T> {
    const db = await this.open();
    return new Promise<T>((resolve, reject) => {
      let tx: IDBTransaction;
      try {
        tx = db.transaction(storeNames, mode);
      } catch (err) {
        reject(
          new OutboxStorageError(classifyIdbError(err, 'IDB_ERROR'), '트랜잭션을 시작하지 못했습니다.', {
            cause: err,
          }),
        );
        return;
      }

      let settled = false;
      let hasResult = false;
      let resultValue!: T;

      const setResult = (value: T) => {
        resultValue = value;
        hasResult = true;
      };

      const fail = (err: unknown, fallback: OutboxStorageErrorCode, msg: string) => {
        if (settled) {
          return;
        }
        settled = true;
        reject(new OutboxStorageError(classifyIdbError(err, fallback), msg, { cause: err }));
      };

      tx.oncomplete = () => {
        if (settled) {
          return;
        }
        settled = true;
        resolve(hasResult ? resultValue : (undefined as unknown as T));
      };

      tx.onabort = () => {
        fail(tx.error, 'TX_ABORTED', 'IndexedDB 트랜잭션이 중단되어 변경 사항이 롤백되었습니다.');
      };

      tx.onerror = () => {
        fail(tx.error, 'IDB_ERROR', 'IndexedDB 트랜잭션 처리 중 오류가 발생했습니다.');
      };

      try {
        executor(tx, setResult);
      } catch (err) {
        try {
          tx.abort();
        } catch {
          // already aborted or finished
        }
        fail(err, 'IDB_ERROR', 'IndexedDB 트랜잭션 실행 중 예외가 발생했습니다.');
      }
    });
  }

  async putRecord(
    record: OutboxRecord,
    options?: { beforeComplete?: (tx: IDBTransaction) => void },
  ): Promise<void> {
    await this.runTransaction<void>(STORE_OUTBOX, 'readwrite', (tx) => {
      const store = tx.objectStore(STORE_OUTBOX);
      store.put(record);
      if (options?.beforeComplete) {
        options.beforeComplete(tx);
      }
    });
  }

  async getRecord(id: string): Promise<OutboxRecord | null> {
    return this.runTransaction<OutboxRecord | null>(STORE_OUTBOX, 'readonly', (tx, setResult) => {
      const req = tx.objectStore(STORE_OUTBOX).get(id);
      req.onsuccess = () => {
        setResult((req.result as OutboxRecord | undefined) ?? null);
      };
    });
  }

  async listByAccount(accountId: string, firebaseUid: string): Promise<OutboxRecord[]> {
    return this.runTransaction<OutboxRecord[]>(STORE_OUTBOX, 'readonly', (tx, setResult) => {
      const index = tx.objectStore(STORE_OUTBOX).index(INDEX_ACCOUNT_UID);
      const query =
        typeof IDBKeyRange !== 'undefined'
          ? IDBKeyRange.only([accountId, firebaseUid])
          : ([accountId, firebaseUid] as unknown as IDBValidKey);
      const req = index.getAll(query);
      req.onsuccess = () => {
        const rows = ((req.result as OutboxRecord[] | undefined) ?? []).slice();
        rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        setResult(rows);
      };
    });
  }

  async listAll(): Promise<OutboxRecord[]> {
    return this.runTransaction<OutboxRecord[]>(STORE_OUTBOX, 'readonly', (tx, setResult) => {
      const req = tx.objectStore(STORE_OUTBOX).getAll();
      req.onsuccess = () => {
        const rows = ((req.result as OutboxRecord[] | undefined) ?? []).slice();
        rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        setResult(rows);
      };
    });
  }

  async deleteRecord(id: string): Promise<void> {
    await this.runTransaction<void>(STORE_OUTBOX, 'readwrite', (tx) => {
      tx.objectStore(STORE_OUTBOX).delete(id);
    });
  }

  async deleteByAccount(accountId: string, firebaseUid: string): Promise<number> {
    return this.runTransaction<number>(STORE_OUTBOX, 'readwrite', (tx, setResult) => {
      const store = tx.objectStore(STORE_OUTBOX);
      const index = store.index(INDEX_ACCOUNT_UID);
      const query =
        typeof IDBKeyRange !== 'undefined'
          ? IDBKeyRange.only([accountId, firebaseUid])
          : ([accountId, firebaseUid] as unknown as IDBValidKey);
      const req = index.getAllKeys(query);
      req.onsuccess = () => {
        const keys = (req.result as IDBValidKey[] | undefined) ?? [];
        for (const key of keys) {
          store.delete(key);
        }
        setResult(keys.length);
      };
    });
  }

  async getMeta<T>(key: string): Promise<T | null> {
    return this.runTransaction<T | null>(STORE_META, 'readonly', (tx, setResult) => {
      const req = tx.objectStore(STORE_META).get(key);
      req.onsuccess = () => {
        const entry = req.result as MetaEntry | undefined;
        setResult(entry ? (entry.value as T) : null);
      };
    });
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    await this.runTransaction<void>(STORE_META, 'readwrite', (tx) => {
      const entry: MetaEntry = { key, value };
      tx.objectStore(STORE_META).put(entry);
    });
  }

  async deleteMeta(key: string): Promise<void> {
    await this.runTransaction<void>(STORE_META, 'readwrite', (tx) => {
      tx.objectStore(STORE_META).delete(key);
    });
  }

  async tryAcquireLease(
    name: string,
    ownerId: string,
    ttlMs: number,
    nowMs: number,
  ): Promise<{ acquired: boolean; fencingToken: number }> {
    return this.runTransaction<{ acquired: boolean; fencingToken: number }>(
      STORE_LEASES,
      'readwrite',
      (tx, setResult) => {
        const store = tx.objectStore(STORE_LEASES);
        const req = store.get(name);
        req.onsuccess = () => {
          const existing = req.result as OutboxLeaseRecord | undefined;
          if (!existing || existing.expiresAtMs <= nowMs || existing.ownerId === ownerId) {
            const nextToken = (existing?.fencingToken ?? 0) + 1;
            const updated: OutboxLeaseRecord = {
              name,
              ownerId,
              expiresAtMs: nowMs + ttlMs,
              fencingToken: nextToken,
            };
            store.put(updated);
            setResult({ acquired: true, fencingToken: nextToken });
          } else {
            setResult({ acquired: false, fencingToken: existing.fencingToken });
          }
        };
      },
    );
  }

  async releaseLease(name: string, ownerId: string): Promise<void> {
    await this.runTransaction<void>(STORE_LEASES, 'readwrite', (tx) => {
      const store = tx.objectStore(STORE_LEASES);
      const req = store.get(name);
      req.onsuccess = () => {
        const existing = req.result as OutboxLeaseRecord | undefined;
        if (existing && existing.ownerId === ownerId) {
          store.delete(name);
        }
      };
    });
  }
}
