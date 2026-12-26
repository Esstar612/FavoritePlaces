locals {
  agent_env = {
    LLM_PROVIDER         = "anthropic"
    PLACES_STORE         = "firestore"
    GOOGLE_CLOUD_PROJECT = var.project_id
    LANGSMITH_TRACING    = "false"
    CHECK_REVOKED        = "false"
    WEB_SEARCH_ENABLED   = "true"
  }
}

import {
  to = google_cloud_run_v2_service.agent
  id = "projects/${var.project_id}/locations/${var.region}/services/favorite-places-agent"
}

resource "google_cloud_run_v2_service" "agent" {
  name     = "favorite-places-agent"
  location = var.region
  ingress  = "INGRESS_TRAFFIC_ALL"

  scaling {
    max_instance_count = 20
  }

  template {
    service_account                  = google_service_account.app["agent_runtime"].email
    timeout                          = "300s"
    max_instance_request_concurrency = 10

    scaling {
      max_instance_count = 1
    }

    containers {
      image = "${var.region}-docker.pkg.dev/${var.project_id}/outing-agent/agent"

      dynamic "env" {
        for_each = local.agent_env
        content {
          name  = env.key
          value = env.value
        }
      }

      env {
        name = "ANTHROPIC_API_KEY"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.anthropic_api_key.secret_id
            version = "latest"
          }
        }
      }

      ports {
        name           = "http1"
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1000m"
          memory = "512Mi"
        }
        cpu_idle          = true
        startup_cpu_boost = true
      }

      startup_probe {
        timeout_seconds   = 240
        period_seconds    = 240
        failure_threshold = 1
        tcp_socket {
          port = 8080
        }
      }
    }
  }

  traffic {
    type    = "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST"
    percent = 100
  }

  lifecycle {
    ignore_changes = [
      client,
      client_version,
      template[0].containers[0].image,
      template[0].labels,
    ]
  }
}

import {
  to = google_cloud_run_v2_service_iam_member.agent_public
  id = "projects/${var.project_id}/locations/${var.region}/services/favorite-places-agent roles/run.invoker allUsers"
}

resource "google_cloud_run_v2_service_iam_member" "agent_public" {
  name     = google_cloud_run_v2_service.agent.name
  location = google_cloud_run_v2_service.agent.location
  role     = "roles/run.invoker"
  member   = "allUsers"
}

import {
  to = google_cloud_run_v2_service.backend
  id = "projects/${var.project_id}/locations/${var.region}/services/favorite-places-backend"
}

resource "google_cloud_run_v2_service" "backend" {
  name                 = "favorite-places-backend"
  location             = var.region
  ingress              = "INGRESS_TRAFFIC_ALL"
  invoker_iam_disabled = true

  scaling {
    max_instance_count = 10
  }

  template {
    service_account                  = google_service_account.app["backend_runtime"].email
    timeout                          = "300s"
    max_instance_request_concurrency = 80

    scaling {
      max_instance_count = 20
    }

    containers {
      name  = "favorite-places-backend-1"
      image = "${var.region}-docker.pkg.dev/${var.project_id}/cloud-run-source-deploy/favoriteplaces/favorite-places-backend"

      ports {
        name           = "http1"
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1000m"
          memory = "512Mi"
        }
        cpu_idle          = true
        startup_cpu_boost = true
      }

      startup_probe {
        timeout_seconds   = 240
        period_seconds    = 240
        failure_threshold = 1
        tcp_socket {
          port = 8080
        }
      }
    }
  }

  traffic {
    type    = "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST"
    percent = 100
  }

  lifecycle {
    # Env holds GOOGLE_MAPS_SERVER_KEY as a plain value, which must stay out of Terraform state and code.
    ignore_changes = [
      client,
      client_version,
      labels,
      build_config,
      template[0].containers[0].image,
      template[0].containers[0].env,
      template[0].labels,
    ]
  }
}
