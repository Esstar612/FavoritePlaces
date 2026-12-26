import {
  to = google_secret_manager_secret.anthropic_api_key
  id = "projects/${var.project_id}/secrets/anthropic-api-key"
}

resource "google_secret_manager_secret" "anthropic_api_key" {
  secret_id = "anthropic-api-key"

  replication {
    auto {}
  }
}

import {
  to = google_secret_manager_secret_iam_member.agent_runtime_accessor
  id = "projects/${var.project_id}/secrets/anthropic-api-key roles/secretmanager.secretAccessor serviceAccount:${local.sa_email.agent_runtime}"
}

resource "google_secret_manager_secret_iam_member" "agent_runtime_accessor" {
  secret_id = google_secret_manager_secret.anthropic_api_key.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.app["agent_runtime"].email}"
}
