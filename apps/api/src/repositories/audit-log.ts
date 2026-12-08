import { randomUUID } from 'node:crypto';
import type { AuditLogDto, AuditLogRepository } from '@pilgrim/types';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getOrInitFirebaseAdminApp } from '../security/auth-adapter.ts';

/**
 * §24.2 애플리케이션 append-only 감사 로그. update/delete 메서드를 제공하지 않는다.
 */
export class InMemoryAuditLogRepository implements AuditLogRepository {
  private readonly logs: AuditLogDto[] = [];

  async append(entry: Omit<AuditLogDto, 'id'>): Promise<AuditLogDto> {
    const saved: AuditLogDto = {
      id: randomUUID(),
      ...entry,
    };
    this.logs.push(saved);
    return saved;
  }

  async listRecent(limit = 20): Promise<AuditLogDto[]> {
    const capped = Math.max(1, Math.min(100, limit));
    return this.logs
      .slice()
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id))
      .slice(0, capped);
  }
}

export class FirestoreAuditLogRepository implements AuditLogRepository {
  private readonly db: Firestore;

  constructor(options: { environment: string; firestore?: Firestore | undefined }) {
    this.db = options.firestore ?? getFirestore(getOrInitFirebaseAdminApp(options.environment));
  }

  async append(entry: Omit<AuditLogDto, 'id'>): Promise<AuditLogDto> {
    const id = randomUUID();
    const saved: AuditLogDto = {
      id,
      ...entry,
    };
    await this.db.collection('auditLogs').doc(id).create(saved);
    return saved;
  }

  async listRecent(limit = 20): Promise<AuditLogDto[]> {
    const capped = Math.max(1, Math.min(100, limit));
    const snap = await this.db
      .collection('auditLogs')
      .orderBy('occurredAt', 'desc')
      .limit(capped)
      .get();
    return snap.docs.map((doc) => doc.data() as AuditLogDto);
  }
}
