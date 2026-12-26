import {
  to = google_artifact_registry_repository.outing_agent
  id = "projects/${var.project_id}/locations/${var.region}/repositories/outing-agent"
}

resource "google_artifact_registry_repository" "outing_agent" {
  repository_id = "outing-agent"
  location      = var.region
  format        = "DOCKER"
  description   = "Outing agent images"
}

import {
  to = google_artifact_registry_repository_iam_member.agent_deployer_writer
  id = "projects/${var.project_id}/locations/${var.region}/repositories/outing-agent roles/artifactregistry.writer serviceAccount:${local.sa_email.agent_deployer}"
}

resource "google_artifact_registry_repository_iam_member" "agent_deployer_writer" {
  location   = google_artifact_registry_repository.outing_agent.location
  repository = google_artifact_registry_repository.outing_agent.name
  role       = "roles/artifactregistry.writer"
  member     = "serviceAccount:${google_service_account.app["agent_deployer"].email}"
}

import {
  to = google_artifact_registry_repository.cloud_run_source_deploy
  id = "projects/${var.project_id}/locations/${var.region}/repositories/cloud-run-source-deploy"
}

resource "google_artifact_registry_repository" "cloud_run_source_deploy" {
  repository_id = "cloud-run-source-deploy"
  location      = var.region
  format        = "DOCKER"
  description   = "Cloud Run Source Deployments"
}
