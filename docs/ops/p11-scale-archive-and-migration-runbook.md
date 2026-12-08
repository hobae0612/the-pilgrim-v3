# THE PILGRIM v3 — P11 5천 명 운영·20만 확장·Archive·DB 이전 런북

> 기준 문서: `docs/THE_PILGRIM_최종_개발_지시서_v3.md` (§25, §27)  
> 자동화 기준선 확인 API: `GET /v1/admin/scale-readiness` (MFA + Allowlist 필수)

---

## 1. 5천 명 운영 기준선 및 비용·부하 관찰 계수 (§25.2)

- 부하 추정식 (`packages/game-core/src/scale-model.ts`):
  - `dailyWrites ~= DAU * (avgChapters * writesPerCompletion + highlightMutations + positionFlushes)`
  - `dailyReads  ~= DAU * sessionReads + workerReads + adminReads`
- 5,000명 가입 규모에서 예상 DAU 1,500명·하루 3장·완료당 6 writes 가정 시 `dailyWrites`는 약 `30,750`, 월간 쓰기는 약 `922,500`건으로 Firestore Standard 단일 DB에서 안정적으로 처리할 수 있는 범위입니다.
- **실측 보정 원칙**: 위 숫자는 구조 검토용 기준선이며, Beta 1~3 부하 시험에서 실제 Cloud Run 인스턴스·Firestore read/write·CDN 적중률을 측정해 계수를 갱신해야 합니다.

---

## 2. 20만 명 대비 DB 이전 판단 기준 (§27.1)

단순 가입자 `200,000`명 숫자가 아니라 아래 **실측 증거 임계치**를 기준으로 Archive 분리 또는 부분/전체 PostgreSQL 전환을 검토합니다.

| 전환 신호 | 임계 기준(검토 시작) | 우선 조치 |
| --- | --- | --- |
| 완료 이벤트 장기 누적 | 월간 쓰기 `>= 30,000,000`건 | 활성 원장과 분리한 비공개 `Archive` 버킷 이관 |
| 고부하/핫스팟·복합 질의 | 추정 peak RPS `>= 150` 또는 월간 쓰기 `>= 100,000,000`건 또는 p95 지연 초과 | 관계형 집계·완료 원장 부분 또는 전체 PostgreSQL 어댑터 전환 |

---

## 3. 무제한 Dual Write 금지 & 10단계 DB 이전 절차 (§27.2)

두 DB에 동시에 직접 쓰는 무제한 dual write는 불일치를 유발하므로 금지합니다. 항상 단일 원천 저장소(Source of Truth)를 고정하고 아래 순서로 전환합니다.

1. **스키마 대응표 & stable ID·유일 키 확정**: `userId`, `pilgrimageId`, `eventId`, `userId+pilgrimageId+progressUnitId` 유일 키 매핑
2. **백업·PITR & dry-run**: 대상 DB dry-run 및 복원 지점 확보
3. **Snapshot Backfill**: 특정 기준 시각까지의 원장 일괄 적재
4. **Outbox/CDC 기반 증분 반영**: 기준 시각 이후 변경분 멱등 재전송·재조정
5. **건수·해시·업무 불변식 비교**: `completedCount`, `RewardGrant`, `BookSeal`, `deletionTombstones` 전수 대조
6. **Shadow Read 검증**: 읽기 응답 비교(쓰기 변경 없음)
7. **소수 읽기 전환(Canary)**: 비율 기반 읽기 어댑터 전환 및 p95·오류율 관찰
8. **쓰기 Fence & 단일 원천 전환**: 짧은 쓰기 중지 또는 fence 적용 후 단일 원천 저장소 전환
9. **롤백 유예 창 관찰**: 전환 직후 역방향 보정 버퍼 유지
10. **구 저장소 동결·해제**: 안정화 확인 후 기존 쓰기 경로 완전히 비활성화

---

## 4. Archive Manifest 및 삭제 정책 준수 (§27.3)

- `ArchiveService`([archive-service.ts](file:///C:/Users/%ED%98%B8%EB%B0%B0/the-pilgrim-v3/apps/api/src/services/archive-service.ts))는 `userIdRange`, 기간, `schemaVersion`, `eventCount`, `contentSha256`, `createdAt`, `restorePath`, `excludedDeletedUsersCount`를 매니페스트에 기록합니다.
- **삭제 예외 금지**: Archive 생성 시 `deletionTombstones` 대상 `userId`를 제외하며, 기존 Archive에 대해서도 탈퇴 발생 시 `purgeUserFromArchiveBundle`로 해당 사용자 기록을 제거하고 해시(`contentSha256`)를 재계산합니다.

---

## 5. 새 DB 어댑터 계약 테스트 검증 (§27.4)

향후 PostgreSQL 어댑터를 구현할 때 서비스 계층이 아닌 [repository-contract-harness.ts](file:///C:/Users/%ED%98%B8%EB%B0%B0/the-pilgrim-v3/tests/contracts/repository-contract-harness.ts)의 `runRepositoryContractSuite()`에 새 어댑터를 연결해 다음 4대 불변식이 통과해야 전환 게이트를 열 수 있습니다.
1. 동일 장 이중 idempotency(`eventId` + `userId+pilgrimageId+progressUnitId`) 및 `409` 충돌
2. 1회차 완독 → 2회차 전환(`completedCount=0` 초기화, 1회차·하이라이트 보존)
3. 낙관적 락 `409` 및 하이라이트 tombstone 부활 차단
4. 7단계 삭제 + 교회/랭킹 기여 정리 + 잔존 0건 검증
