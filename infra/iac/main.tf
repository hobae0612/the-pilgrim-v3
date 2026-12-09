provider "google" {
  project = var.project_id
  region  = var.region
}

# 1. 첫 번째 (default) Firestore DB — Standard 에디션 · 서울(asia-northeast3) 고정 + PITR 활성화 (§25.1, §26.1)
resource "google_firestore_database" "default" {
  project                           = var.project_id
  name                              = "(default)"
  location_id                       = var.region
  type                              = "FIRESTORE_NATIVE"
  concurrency_mode                  = "OPTIMISTIC"
  point_in_time_recovery_enablement = "POINT_IN_TIME_RECOVERY_ENABLED"
  delete_protection_state           = "DELETE_PROTECTION_ENABLED"
}

# 2. 예약 일일 백업 스케줄 (§26.1)
resource "google_firestore_backup_schedule" "daily" {
  project   = var.project_id
  database  = google_firestore_database.default.name
  retention = "604800s" # 7일

  daily_recurrence {}
}

# 3. 최소 권한 서비스 계정 분리 (§24A.2)
resource "google_service_account" "api_sa" {
  account_id   = "pilgrim-api-sa"
  display_name = "THE PILGRIM API Runtime SA"
}

resource "google_service_account" "worker_sa" {
  account_id   = "pilgrim-worker-sa"
  display_name = "THE PILGRIM Deletion & TTL Worker SA"
}

resource "google_project_iam_member" "api_firestore_user" {
  project = var.project_id
  role    = "roles/datastore.user"
  member  = "serviceAccount:${google_service_account.api_sa.email}"
}

resource "google_project_iam_member" "worker_firestore_user" {
  project = var.project_id
  role    = "roles/datastore.user"
  member  = "serviceAccount:${google_service_account.worker_sa.email}"
}

resource "google_project_iam_member" "worker_firebase_auth_admin" {
  project = var.project_id
  role    = "roles/firebaseauth.admin"
  member  = "serviceAccount:${google_service_account.worker_sa.email}"
}

resource "google_project_iam_member" "api_firebase_auth_admin" {
  project = var.project_id
  role    = "roles/firebaseauth.admin"
  member  = "serviceAccount:${google_service_account.api_sa.email}"
}

# 4. 복구키 Pepper 키링 Secret Manager 컨테이너 (실제 값은 out-of-band 주입, §24A.1)
resource "google_secret_manager_secret" "recovery_peppers_json" {
  secret_id = "pilgrim-recovery-peppers-json"

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }
}

resource "google_secret_manager_secret_iam_member" "api_pepper_accessor" {
  secret_id = google_secret_manager_secret.recovery_peppers_json.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api_sa.email}"
}

# 5. 불변 성경 본문 CDN 아티팩트 GCS 버킷 (§8, D-05 발행 게이트)
resource "google_storage_bucket" "bible_cdn" {
  name                        = var.bible_cdn_bucket_name
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"

  versioning {
    enabled = true
  }
}

resource "google_storage_bucket_iam_member" "api_bible_cdn_viewer" {
  bucket = google_storage_bucket.bible_cdn.name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_service_account.api_sa.email}"
}

# 6. Node 24 Cloud Run API 서비스 (§24A.2)
resource "google_cloud_run_v2_service" "api" {
  name                = "pilgrim-api"
  location            = var.region
  deletion_protection = true

  template {
    service_account                  = google_service_account.api_sa.email
    max_instance_request_concurrency = 80
    timeout                          = "30s"

    scaling {
      min_instance_count = 0
      max_instance_count = 10
    }

    containers {
      image = var.api_image

      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
      }

      env {
        name  = "PILGRIM_ENV"
        value = "production"
      }
      env {
        name  = "FIREBASE_PROJECT_ID"
        value = var.project_id
      }
      env {
        name  = "PILGRIM_ENFORCE_APP_CHECK"
        value = "true"
      }
      env {
        name  = "PILGRIM_ADMIN_ALLOWLIST_UIDS"
        value = var.admin_allowlist_uids
      }
      env {
        name  = "CORS_ALLOWED_ORIGINS"
        value = var.cors_allowed_origins
      }
      env {
        name  = "PILGRIM_BIBLE_CDN_BASE_URL"
        value = var.bible_cdn_base_url
      }
      env {
        name  = "PILGRIM_BIBLE_CONTENT_VERSION"
        value = var.bible_content_version
      }
      env {
        name  = "PILGRIM_BIBLE_MANIFEST_HASH"
        value = var.bible_manifest_hash
      }
      env {
        name  = "PILGRIM_BIBLE_PUBLISH_ALLOWED"
        value = var.bible_publish_allowed
      }
      env {
        name = "PILGRIM_RECOVERY_PEPPERS_JSON"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.recovery_peppers_json.secret_id
            version = "latest"
          }
        }
      }

      startup_probe {
        http_get {
          path = "/readyz"
          port = 8080
        }
        initial_delay_seconds = 2
        period_seconds        = 5
        failure_threshold     = 6
      }

      liveness_probe {
        http_get {
          path = "/healthz"
          port = 8080
        }
        period_seconds    = 30
        failure_threshold = 3
      }
    }
  }
}

# 7. P8 7단계 계정 삭제 & TTL 정리 Cloud Run Jobs + Scheduler (§23.1, §24A.2)
resource "google_cloud_run_v2_job" "deletion_worker" {
  name     = "pilgrim-deletion-worker"
  location = var.region

  template {
    template {
      service_account = google_service_account.worker_sa.email
      timeout         = "600s"
      max_retries     = 1

      containers {
        image   = var.api_image
        command = ["node", "apps/api/dist/worker-cli.mjs", "--due"]

        env {
          name  = "PILGRIM_ENV"
          value = "production"
        }
        env {
          name  = "FIREBASE_PROJECT_ID"
          value = var.project_id
        }
      }
    }
  }
}

resource "google_cloud_run_v2_job" "ttl_cleanup" {
  name     = "pilgrim-ttl-cleanup"
  location = var.region

  template {
    template {
      service_account = google_service_account.worker_sa.email
      timeout         = "600s"
      max_retries     = 1

      containers {
        image   = var.api_image
        command = ["node", "apps/api/dist/worker-cli.mjs", "--ttl-cleanup"]

        env {
          name  = "PILGRIM_ENV"
          value = "production"
        }
        env {
          name  = "FIREBASE_PROJECT_ID"
          value = var.project_id
        }
      }
    }
  }
}

resource "google_cloud_run_v2_job_iam_member" "deletion_worker_invoker" {
  project  = var.project_id
  location = var.region
  name     = google_cloud_run_v2_job.deletion_worker.name
  role     = "roles/run.invoker"
  member   = "serviceAccount:${google_service_account.worker_sa.email}"
}

resource "google_cloud_run_v2_job_iam_member" "ttl_cleanup_invoker" {
  project  = var.project_id
  location = var.region
  name     = google_cloud_run_v2_job.ttl_cleanup.name
  role     = "roles/run.invoker"
  member   = "serviceAccount:${google_service_account.worker_sa.email}"
}

resource "google_cloud_scheduler_job" "deletion_worker_schedule" {
  name      = "pilgrim-deletion-worker-15m"
  region    = var.region
  schedule  = "*/15 * * * *"
  time_zone = "Asia/Seoul"

  http_target {
    http_method = "POST"
    uri         = "https://${var.region}-run.googleapis.com/apis/run.googleapis.com/v1/namespaces/${var.project_id}/jobs/${google_cloud_run_v2_job.deletion_worker.name}:run"
    oauth_token {
      service_account_email = google_service_account.worker_sa.email
    }
  }
}

resource "google_cloud_scheduler_job" "ttl_cleanup_schedule" {
  name      = "pilgrim-ttl-cleanup-daily"
  region    = var.region
  schedule  = "0 3 * * *"
  time_zone = "Asia/Seoul"

  http_target {
    http_method = "POST"
    uri         = "https://${var.region}-run.googleapis.com/apis/run.googleapis.com/v1/namespaces/${var.project_id}/jobs/${google_cloud_run_v2_job.ttl_cleanup.name}:run"
    oauth_token {
      service_account_email = google_service_account.worker_sa.email
    }
  }
}

# 8. Blaze 비용 경보 (50% / 80% / 100%, 자동 차단 아님 — §25.1)
resource "google_billing_budget" "monthly_budget" {
  billing_account = var.billing_account_id
  display_name    = "THE PILGRIM Monthly Budget Guard"

  budget_filter {
    projects = ["projects/${var.project_id}"]
  }

  amount {
    specified_amount {
      units = var.monthly_budget_amount
    }
  }

  threshold_rules {
    threshold_percent = 0.5
    spend_basis       = "CURRENT_SPEND"
  }
  threshold_rules {
    threshold_percent = 0.8
    spend_basis       = "CURRENT_SPEND"
  }
  threshold_rules {
    threshold_percent = 1.0
    spend_basis       = "FORECASTED_SPEND"
  }
}
