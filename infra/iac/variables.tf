terraform {
  required_version = ">= 1.7.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.12"
    }
  }
}

variable "project_id" {
  description = "운영 Firebase / GCP 프로젝트 ID (예: the-pilgrim-prod)"
  type        = string
  default     = "the-pilgrim-prod"
}

variable "region" {
  description = "주 서비스 및 Firestore 리전 (서울 asia-northeast3 고정)"
  type        = string
  default     = "asia-northeast3"
}

variable "billing_account_id" {
  description = "Blaze 결제 계정 ID (Budget Alert 설정용)"
  type        = string
}

variable "monthly_budget_amount" {
  description = "월 예산 한도(KRW 또는 결제 계정 통화) — 자동 차단이 아닌 경보 기준"
  type        = string
  default     = "100000"
}

variable "api_image" {
  description = "Node 24 Active LTS 기반 @pilgrim/api Artifact Registry 이미지 URI"
  type        = string
}

variable "admin_allowlist_uids" {
  description = "쉼표로 구분된 단일 운영자 Firebase Auth UID allowlist (코드 하드코딩 금지)"
  type        = string
  sensitive   = true
}

variable "bible_cdn_bucket_name" {
  description = "불변 성경 본문 CDN 정적 아티팩트 GCS 버킷명"
  type        = string
}

variable "cors_allowed_origins" {
  description = "쉼표로 구분된 허용 Frontend/Admin HTTPS Origin 목록"
  type        = string
  default     = "https://pilgrim.example.invalid,https://admin.pilgrim.example.invalid"
}

variable "bible_cdn_base_url" {
  description = "불변 성경 본문 CDN 기본 URL (D-05 승인 전까지 빈 문자열 또는 차단 유지)"
  type        = string
  default     = ""
}

variable "bible_content_version" {
  description = "고정 배포할 성경 본문 아티팩트 contentVersion (선택)"
  type        = string
  default     = ""
}

variable "bible_manifest_hash" {
  description = "고정 배포할 성경 본문 manifest.json SHA-256 해시 (무결성 고정용)"
  type        = string
  default     = ""
}

variable "bible_publish_allowed" {
  description = "운영 불변 CDN 성경 본문 발행 활성화 여부 (D-05 승인 시 true)"
  type        = string
  default     = "false"
}
