output "api_service_uri" {
  description = "Cloud Run API 서비스 URI"
  value       = google_cloud_run_v2_service.api.uri
}

output "firestore_database_name" {
  description = "Standard Firestore DB 리소스명"
  value       = google_firestore_database.default.id
}

output "bible_cdn_bucket_url" {
  description = "불변 성경 본문 버킷 URL"
  value       = google_storage_bucket.bible_cdn.url
}
