locals {
  service_accounts = {
    agent_runtime = {
      account_id   = "outing-agent-runtime"
      display_name = "Outing agent runtime"
    }
    agent_deployer = {
      account_id   = "outing-agent-deployer"
      display_name = "Outing agent deployer (GitHub Actions)"
    }
    backend_runtime = {
      account_id   = "places-backend-runtime"
      display_name = "Places backend runtime"
    }
    hosting_deployer = {
      account_id   = "places-hosting-deployer"
      display_name = "Hosting deploy from GitHub Actions (keyless)"
    }
  }

  sa_email = { for k, v in local.service_accounts : k => "${v.account_id}@${var.project_id}.iam.gserviceaccount.com" }

  project_roles = {
    agent_runtime_datastore     = { role = "roles/datastore.viewer", member = "serviceAccount:${local.sa_email.agent_runtime}" }
    agent_deployer_run          = { role = "roles/run.admin", member = "serviceAccount:${local.sa_email.agent_deployer}" }
    backend_aiplatform          = { role = "roles/aiplatform.user", member = "serviceAccount:${local.sa_email.backend_runtime}" }
    backend_datastore           = { role = "roles/datastore.user", member = "serviceAccount:${local.sa_email.backend_runtime}" }
    backend_firebaseauth        = { role = "roles/firebaseauth.admin", member = "serviceAccount:${local.sa_email.backend_runtime}" }
    hosting_deployer_hosting    = { role = "roles/firebasehosting.admin", member = "serviceAccount:${local.sa_email.hosting_deployer}" }
    hosting_deployer_usage      = { role = "roles/serviceusage.serviceUsageConsumer", member = "serviceAccount:${local.sa_email.hosting_deployer}" }
    cloud_build_artifact_writer = { role = "roles/artifactregistry.writer", member = "serviceAccount:${local.compute_sa}" }
    cloud_build_run_admin       = { role = "roles/run.admin", member = "serviceAccount:${local.compute_sa}" }
    cloud_build_sa_user         = { role = "roles/iam.serviceAccountUser", member = "serviceAccount:${local.compute_sa}" }
    cloud_build_log_writer      = { role = "roles/logging.logWriter", member = "serviceAccount:${local.compute_sa}" }
  }
}

import {
  for_each = local.service_accounts
  to       = google_service_account.app[each.key]
  id       = "projects/${var.project_id}/serviceAccounts/${each.value.account_id}@${var.project_id}.iam.gserviceaccount.com"
}

resource "google_service_account" "app" {
  for_each = local.service_accounts

  account_id   = each.value.account_id
  display_name = each.value.display_name
}

import {
  for_each = local.project_roles
  to       = google_project_iam_member.app[each.key]
  id       = "${var.project_id} ${each.value.role} ${each.value.member}"
}

resource "google_project_iam_member" "app" {
  for_each = local.project_roles

  project = var.project_id
  role    = each.value.role
  member  = each.value.member
}

import {
  to = google_service_account_iam_member.deployer_acts_as_agent_runtime
  id = "projects/${var.project_id}/serviceAccounts/${local.sa_email.agent_runtime} roles/iam.serviceAccountUser serviceAccount:${local.sa_email.agent_deployer}"
}

resource "google_service_account_iam_member" "deployer_acts_as_agent_runtime" {
  service_account_id = google_service_account.app["agent_runtime"].name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.app["agent_deployer"].email}"
}

import {
  for_each = toset(["agent_deployer", "hosting_deployer"])
  to       = google_service_account_iam_member.github_wif[each.value]
  id       = "projects/${var.project_id}/serviceAccounts/${local.sa_email[each.value]} roles/iam.workloadIdentityUser ${local.github_principal}"
}

resource "google_service_account_iam_member" "github_wif" {
  for_each = toset(["agent_deployer", "hosting_deployer"])

  service_account_id = google_service_account.app[each.value].name
  role               = "roles/iam.workloadIdentityUser"
  member             = local.github_principal
}
