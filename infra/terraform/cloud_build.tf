locals {
  backend_image = "$_AR_HOSTNAME/$_AR_PROJECT_ID/$_AR_REPOSITORY/$REPO_NAME/$_SERVICE_NAME:$COMMIT_SHA"
}

import {
  to = google_cloudbuild_trigger.backend
  id = "projects/${var.project_id}/locations/global/triggers/${var.backend_cloud_build_trigger_id}"
}

resource "google_cloudbuild_trigger" "backend" {
  name               = "rmgpgab-favorite-places-backend-us-central1-Esstar612-Favorihnk"
  location           = "global"
  description        = "Build and deploy to Cloud Run service favorite-places-backend on push to \"^main$\""
  service_account    = "projects/${var.project_id}/serviceAccounts/${local.compute_sa}"
  include_build_logs = "INCLUDE_BUILD_LOGS_WITH_STATUS"
  included_files     = ["backend/**"]
  tags = [
    "gcp-cloud-build-deploy-cloud-run",
    "gcp-cloud-build-deploy-cloud-run-managed",
    "favorite-places-backend",
  ]

  substitutions = {
    REPO_NAME      = "favoriteplaces"
    _AR_HOSTNAME   = "${var.region}-docker.pkg.dev"
    _AR_PROJECT_ID = var.project_id
    _AR_REPOSITORY = google_artifact_registry_repository.cloud_run_source_deploy.repository_id
    _DEPLOY_REGION = var.region
    _PLATFORM      = "managed"
    _SERVICE_NAME  = google_cloud_run_v2_service.backend.name
    _TRIGGER_ID    = var.backend_cloud_build_trigger_id
  }

  github {
    owner = var.github_owner
    name  = var.github_repo
    push {
      branch = "^main$"
    }
  }

  build {
    images = [local.backend_image]
    tags = [
      "gcp-cloud-build-deploy-cloud-run",
      "gcp-cloud-build-deploy-cloud-run-managed",
      "favorite-places-backend",
    ]

    substitutions = {
      REPO_NAME      = "favoriteplaces"
      _AR_HOSTNAME   = "${var.region}-docker.pkg.dev"
      _AR_PROJECT_ID = var.project_id
      _AR_REPOSITORY = google_artifact_registry_repository.cloud_run_source_deploy.repository_id
      _DEPLOY_REGION = var.region
      _PLATFORM      = "managed"
      _SERVICE_NAME  = google_cloud_run_v2_service.backend.name
      _TRIGGER_ID    = var.backend_cloud_build_trigger_id
    }

    step {
      id         = "Test"
      name       = "node:20-alpine"
      dir        = "backend"
      entrypoint = "sh"
      args       = ["-c", "npm ci && npm test"]
    }

    step {
      id   = "Build"
      name = "gcr.io/cloud-builders/docker"
      args = ["build", "--no-cache", "-t", local.backend_image, "backend", "-f", "backend/Dockerfile"]
    }

    step {
      id   = "Push"
      name = "gcr.io/cloud-builders/docker"
      args = ["push", local.backend_image]
    }

    step {
      id         = "Deploy"
      name       = "gcr.io/google.com/cloudsdktool/cloud-sdk:slim"
      entrypoint = "gcloud"
      args = [
        "run",
        "services",
        "update",
        "$_SERVICE_NAME",
        "--platform=managed",
        "--image=${local.backend_image}",
        "--labels=managed-by=gcp-cloud-build-deploy-cloud-run,commit-sha=$COMMIT_SHA,gcb-build-id=$BUILD_ID,gcb-trigger-id=$_TRIGGER_ID",
        "--region=$_DEPLOY_REGION",
        "--quiet",
      ]
    }

    timeout = "600s"

    options {
      logging             = "CLOUD_LOGGING_ONLY"
      substitution_option = "ALLOW_LOOSE"
    }
  }
}
