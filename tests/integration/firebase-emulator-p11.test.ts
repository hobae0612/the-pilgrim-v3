import {
  FirebaseAdminAuthAdapter,
  FirestoreAccountAndDeletionRepository,
  FirestoreAuditLogRepository,
  FirestoreChurchAndRankingRepository,
  FirestoreHighlightRepository,
  FirestoreReadingRepository,
} from '../../apps/api/src/app.ts';
import { runRepositoryContractSuite } from '../contracts/repository-contract-harness.ts';

const AUTH_EMULATOR = process.env['FIREBASE_AUTH_EMULATOR_HOST'];
const FIRESTORE_EMULATOR = process.env['FIRESTORE_EMULATOR_HOST'];
const HAS_EMULATORS = Boolean(AUTH_EMULATOR && FIRESTORE_EMULATOR);

async function signUpAnonymousInEmulator(): Promise<string> {
  const res = await fetch(
    `http://${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ returnSecureToken: true }),
    },
  );
  if (!res.ok) {
    throw new Error(`EMULATOR_ANON_SIGNUP_FAILED: ${res.status}`);
  }
  const json = (await res.json()) as { idToken: string };
  return json.idToken;
}

runRepositoryContractSuite(
  'P11 DB-Agnostic Contract Suite (Firestore Emulator Adapter)',
  async () => {
    const userToken = await signUpAnonymousInEmulator();
    const accountRepo = new FirestoreAccountAndDeletionRepository({ environment: 'test' });
    return {
      accountRepo,
      deletionRepo: accountRepo,
      readingRepo: new FirestoreReadingRepository({ environment: 'test' }),
      highlightRepo: new FirestoreHighlightRepository({ environment: 'test' }),
      churchRankingRepo: new FirestoreChurchAndRankingRepository({ environment: 'test' }),
      auditLogRepo: new FirestoreAuditLogRepository({ environment: 'test' }),
      authAdapter: new FirebaseAdminAuthAdapter({
        environment: 'test',
        enforceAppCheck: false,
      }),
      userToken,
    };
  },
  { skip: !HAS_EMULATORS },
);
