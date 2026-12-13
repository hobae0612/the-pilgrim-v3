# THE PILGRIM v3 — P8 운영·보안·백업 복구 런북

> 기준 문서: `docs/THE_PILGRIM_최종_개발_지시서_v3.md` (§23 ~ §26, 부록 A)  
> 운영 런타임: Node.js 24 Active LTS (`D-02`), Firestore Standard (`asia-northeast3`)

---

## 1. 복구키 HMAC Pepper 무중단 키 로테이션 (§24A.1)

`PILGRIM_RECOVERY_PEPPERS_JSON` 시크릿은 활성 발급용(`activeVersion`)과 이전 키 검증용(`keys`)을 동시에 유지합니다.

```json
{
  "activeVersion": "v2",
  "keys": {
    "v1": "<이전 256-bit 시크릿>",
    "v2": "<신규 256-bit 시크릿>"
  }
}
```

1. **추가(`v1` 유지 + `v2` 활성)**: 새 Secret 버전을 `gcloud secrets versions add`로 배포하고 Cloud Run 새 리비전을 롤아웃합니다. 기존 `v1` 사용자의 복구키는 정상 검증되며 신규·교체 발급은 `v2`로 서명됩니다.
2. **제거(유예 경과 후)**: 모든 활성 `recoveryVerifiers`가 `v2` 이상으로 교체되었거나 폐기된 것을 확인한 뒤 구버전 키를 제거합니다.

---

## 2. 7단계 계정 삭제 작업자·TTL 정리·상태 조회 (§23.1, D-08)

1. `POST /v1/me/deletion-requests`: 최근 재인증 확인 → `user.status = DELETING` 전환 + `authIdentities` 잠금 + Auth 비활성화/토큰 철회 → 비식별 `statusReceiptToken`(해시만 `deletionJobs`에 저장) 반환.
2. **7단계 파이프라인(`AccountDeletionService`)**:
   - `REVOKE_CREDENTIALS` → `INVENTORY` → `PURGE_RANKING_LINKS` → `PURGE_DATA` → `PURGE_EXTERNAL` → `DELETE_AUTH_AND_MAPPING` → `VERIFY` → `COMPLETE`
   - 실패 시 지수 백오프(`RETRY_WAIT`) 후 `maxAttempts` 초과 시 `FAILED_ALERT` 전환. 운영자는 MFA 검증 후 `POST /v1/admin/deletion-jobs/:userId/resume`로 재개(`auditLogs` 기록).
   - 완료 시 `deletionTombstones/{userId}`(UID 해시 포함) 기록 및 `statusReceiptToken`용 완료 증빙(30일 TTL) 유지 → Auth 사용자 삭제 후에도 `GET /v1/deletion-status` (`X-Deletion-Status-Token`)로 완료 확인 가능.
3. **TTL 만료 정리(`--ttl-cleanup`)**: `recoverySessions`, `recoveryRateLimits`, 폐기된 `recoveryVerifiers`, 완료 후 30일 지난 `deletionJobs`, 만료된 `serverOutbox`를 주기 정리합니다.

---

## 3. 3층 백업·PITR 및 6단계 복구 훈련 (§26)

- **PITR**: Firestore Standard 일일 7일 이내 시점 복원 활성화 (`infra/iac/main.tf`).
- **예약 백업**: 매일 자동 스냅샷 (보존 7일).
- **정기 Export**: 월 1회 암호화 GCS Export 버킷 보관 (`Auth`/`Secret`/`IaC`/`KRV1961 manifest` 별도 보관).

### 격리 복구 훈련 절차 (최소 분기 1회)
1. 격리된 복구 프로젝트에 지정 시점 데이터를 복원합니다.
2. `deletionTombstones` 기준으로 `reapplyTombstoneAfterRestore`를 먼저 실행해 탈퇴 계정의 부활을 차단합니다.
3. 사용자·완료 ledger·장비 수(`rebuildProgressFromCompletions`)를 대조합니다.
4. 테스트 계정의 로그인·읽기·하이라이트·`GET /v1/me/export`를 확인합니다.
5. 백업 복원 중 사용자 알림·외부 호출이 실행되지 않도록 격리 환경을 점검합니다.
6. 복구 소요 시간(목표 RPO 1시간 이내, RTO 8시간 이내)을 측정해 기록합니다.

---

## 4. 단일 운영자 보안·비상복구·장애 대응 (§24)

- **일상 운영**: `apps/admin`은 익명 인증을 금지하며, 서버는 `PILGRIM_ADMIN_ALLOWLIST_UIDS` + `sign_in_second_factor`(MFA) + 15분 내 재인증 + `production` 디버그 App Check 토큰 차단을 강제합니다.
- **로그 마스킹**: `redactSensitiveForLog`로 PIN·토큰·복구키·Secret·본문 개인 기록·request body 로깅을 금지합니다.
- **비상복구 수단**: 별도 Cloud Owner 비상 계정 + 하드웨어 보안키/오프라인 백업 코드를 금고에 분리 보관하며, 비상 접근 사용 시 즉시 MFA/시크릿/관리자 세션을 교체합니다.
- **장애 대응 순서**: 감지 → Kill Switch(`readerAllowed` / `contentCacheAllowed` 등 문제 기능 차단) → 증거 보존 → Cloud Run 이전 리비전 또는 이전 불변 `contentVersion` 롤백 → 정합성 검증(`rebuildProgressFromCompletions`) → 사용자 공지.

---

## 5. 1인 운영자 CS·정정·이의제기 창구 (§24B)

- **단일 창구**: 앱 `나 → 안내 및 문의` 및 운영자 전용 이메일.
- **최소 수집**: 교회명/공개 주소/정정 사유, 랭킹 이의제기용 비식별 진단 참조 ID만 수집(신분증·교인 증명·원문 하이라이트 수집 금지).
- **목표 SLA**: 일반 정정 7영업일 이내, 개인정보 열람·정정·삭제 요청은 법정 기한(72시간 내 1차 접수 회신 목표) 준수 및 `auditLogs` 기록.

---

## 6. 운영자 의사결정표 현행화 (부록 A)

- [x] `D-02`: Node 24 Active LTS 배포 이미지 빌드 및 Cloud Run `pilgrim-api`/Jobs 적용 완료
- [x] `D-05`: `KRV1961` 비공개 불변 GCS 버킷(`gs://the-pilgrim-prod-bible-cdn`) 업로드 및 운영 `publishAllowed=true` 전환 완료
- [x] `D-06`: 오프라인 본문 캐시·완료 허용 정책 현행 `false/false` 유지 확정
- [x] `D-08`: 단기 비식별 탈퇴 상태 조회 토큰(`GET /v1/deletion-status`, 30일 TTL) 제공 확정
- [x] `D-09`: Git 공개 원격·`the-pilgrim-prod`·관리자 TOTP MFA + Allowlist 구축 완료
- [x] `D-10`: Beta 1 현행 `RANKING_V1` 기본값(최소 5명·일일 5장·30일 쿨다운·가중치 40/30/20/10%·7일 Outbox TTL) 확정
- [x] `D-07`: [privacy-policy-and-consents-draft.md](file:///C:/Users/%ED%98%B8%EB%B0%B0/the-pilgrim-v3/docs/legal/privacy-policy-and-consents-draft.md) 운영자 확인 및 앱 `/me` 법적 고지·TTL·§24B 문의 창구 반영 완료 (Beta 1 적용)
- **실운영 Cloud Scheduler / Jobs 점검(2026-12-13)**: `pilgrim-deletion-worker-15m`(`*/15 * * * * Asia/Seoul`) 및 `pilgrim-ttl-cleanup-daily`(`0 3 * * * Asia/Seoul`) `ENABLED` · 정상 실행 확인
