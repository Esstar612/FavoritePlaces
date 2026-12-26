import {
  to = google_iam_workload_identity_pool.github
  id = "projects/${var.project_id}/locations/global/workloadIdentityPools/github"
}

resource "google_iam_workload_identity_pool" "github" {
  workload_identity_pool_id = "github"
  display_name              = "GitHub Actions Pool"
}

import {
  to = google_iam_workload_identity_pool_provider.github_main
  id = "projects/${var.project_id}/locations/global/workloadIdentityPools/github/providers/outing-agent-deploy"
}

resource "google_iam_workload_identity_pool_provider" "github_main" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "outing-agent-deploy"
  display_name                       = "FavoritePlaces main"
  attribute_condition                = "assertion.repository_id == '${var.github_repository_id}' && assertion.ref == 'refs/heads/main'"

  attribute_mapping = {
    "google.subject"          = "assertion.sub"
    "attribute.repository_id" = "assertion.repository_id"
    "attribute.ref"           = "assertion.ref"
  }

  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}
