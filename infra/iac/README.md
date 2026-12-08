# Infrastructure as Code (`infra/iac/`)

v3 기준서 §24A.2 및 §25.1에 따라 운영 클라우드 자원은 콘솔 수동 클릭에만 의존하지 않고 이 디렉터리의 Terraform 선언(`main.tf`, `variables.tf`, `outputs.tf`)으로 관리합니다.

## 구성 자원 요약 (P8)
1. **Firestore Standard (`(default)` · `asia-northeast3`)**: `type = "FIRESTORE_NATIVE"`, `POINT_IN_TIME_RECOVERY_ENABLED`, 삭제 보호 활성화.
2. **예약 일일 백업**: `google_firestore_backup_schedule.daily` (7일 보존).
3. **Node 24 LTS Cloud Run (`apps/api/Dockerfile`)**:
   - `pilgrim-api` HTTP 서비스 (`PILGRIM_ENV=production`, `PILGRIM_ENFORCE_APP_CHECK=true`, `CORS_ALLOWED_ORIGINS`, `PILGRIM_BIBLE_CDN_BASE_URL`, Secret Manager 기반 `PILGRIM_RECOVERY_PEPPERS_JSON`, `/readyz` startup probe 및 `/healthz` liveness probe)
   - `pilgrim-deletion-worker` (`--due` 15분 주기 스케줄, `roles/run.invoker`) 및 `pilgrim-ttl-cleanup` (`--ttl-cleanup` 매일 03:00 KST 스케줄, `roles/run.invoker`)
4. **보안 규칙·인덱스·멀티사이트 호스팅**: 루트 [firestore.rules](file:///C:/Users/%ED%98%B8%EB%B0%B0/the-pilgrim-v3/infra/firestore.rules), [firestore.indexes.json](file:///C:/Users/%ED%98%B8%EB%B0%B0/the-pilgrim-v3/infra/firestore.indexes.json), [storage.rules](file:///C:/Users/%ED%98%B8%EB%B0%B0/the-pilgrim-v3/infra/storage.rules), [firebase.json](file:///C:/Users/%ED%98%B8%EB%B0%B0/the-pilgrim-v3/firebase.json)(`web` · `admin` 호스팅 타깃)을 Firebase CLI로 배포.
5. **Budget Alert**: 월 예산 `50% / 80% / 100%` 알림 (자동 차단이 아니므로 Kill Switch 및 Max Instance 제한과 함께 운영).

## 재현 가능한 배포 순서
```powershell
# 1. Node 24 컨테이너 빌드 및 푸시
docker build -f apps/api/Dockerfile -t asia-northeast3-docker.pkg.dev/<PROJECT>/pilgrim/api:<TAG> .
docker push asia-northeast3-docker.pkg.dev/<PROJECT>/pilgrim/api:<TAG>

# 2. Secret Manager 초기 키링 주입 (git/tfstate 커밋 금지)
gcloud secrets versions add pilgrim-recovery-peppers-json --data-file=peppers.local.json --project=the-pilgrim-prod

# 3. Terraform 적용
cd infra/iac
terraform init
terraform apply -var="api_image=..." -var="billing_account_id=..." -var="admin_allowlist_uids=..." -var="bible_cdn_bucket_name=..." -var="cors_allowed_origins=https://<WEB_HOST>,https://<ADMIN_HOST>"

# 4. Firestore Rules, Indexes, Storage 및 Hosting 멀티사이트 타깃 매핑·배포
firebase target:apply hosting web <WEB_SITE_ID> --project the-pilgrim-prod
firebase target:apply hosting admin <ADMIN_SITE_ID> --project the-pilgrim-prod
firebase deploy --project the-pilgrim-prod --only firestore:rules,firestore:indexes,storage,hosting
```
