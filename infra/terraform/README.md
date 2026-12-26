# Terraform for the Google Cloud and Firebase setup

Everything here was first set up by hand with `gcloud` and the Firebase
console. Each resource has an `import` block, so the first `apply` adopts the
live resources into state instead of creating new ones.

## What is covered

| File | Resources |
|---|---|
| `apis.tf` | The 19 APIs the app, backend, agent and CI depend on |
| `iam.tf` | Service accounts `outing-agent-runtime`, `outing-agent-deployer`, `places-backend-runtime`, `places-hosting-deployer`; their project roles; the Cloud Build roles on the default compute account; `actAs` and Workload Identity bindings |
| `wif.tf` | Workload Identity pool `github` and provider `outing-agent-deploy`, limited to this repository's ID and `refs/heads/main` |
| `artifact_registry.tf` | Docker repos `outing-agent` (with the deployer's writer role) and `cloud-run-source-deploy` |
| `secrets.tf` | Secret `anthropic-api-key` and the agent runtime's accessor role. Never its versions or value |
| `cloud_run.tf` | Cloud Run services `favorite-places-agent` (public invoker) and `favorite-places-backend` (invoker check off) |
| `cloud_build.tf` | The trigger that tests, builds and deploys the backend on pushes to `main` that change `backend/`; a failing `npm test` stops the deploy |
| `firebase.tf` | Firebase project, Hosting site, Firestore `(default)` database and its composite index, the Storage bucket with CORS from `storage.cors.json`, and the Firestore and Storage rules from `firestore.rules` and `storage.rules` |
| `budget.tf` | The US$10 monthly budget, only when `billing_account_id` is set |

Images are deployed by CI (`agent-ci.yml`) and the Cloud Build trigger, so
Terraform ignores the image on both services. The backend's env is also
ignored, since `GOOGLE_MAPS_SERVER_KEY` is a plain env value there and must
not land in code or state. Moving it to Secret Manager would let Terraform
own that env too.

## Not covered

- Secret values and versions, which stay in Secret Manager only.
- GitHub repository variables and secrets (`GCP_WIF_PROVIDER`,
  `GCP_DEPLOYER_SA`, `GCP_HOSTING_DEPLOYER_SA`, API keys).
- Google-managed service agents and their roles, the default compute
  account's `roles/editor`, and the `firebase-adminsdk` account Firebase made.
- Firebase app registrations (Android, iOS, web), Firebase Auth providers,
  Maps API keys and their restrictions.
- The legacy `gcr.io` repo and the buckets Cloud Build and source deploys
  made for themselves.
- The Anthropic workspace and its spend limit.

## Adopting the existing resources

Use an account with Owner on `favorite-places-app-94adb` and, for the budget,
Billing Account Administrator or Costs Manager.

```bash
gcloud auth application-default login
cd infra/terraform
terraform init
terraform plan -var billing_account_id=XXXXXX-XXXXXX-XXXXXX
```

The plan should read `59 to import, 0 to add, 1 to change, 0 to destroy`. The
one change sets the backend trigger's build timeout to `600s`, which is the
Cloud Build default it already runs with. Leave out `billing_account_id` to
skip the budget (58 to import). Anything else to add, change or destroy means
the live setup has drifted from this code: fix the code until the plan is
clean before going on.

```bash
terraform apply -var billing_account_id=XXXXXX-XXXXXX-XXXXXX
```

After the apply, the `import` blocks do nothing and can stay or be deleted.
Rules changes then go out with `terraform apply` instead of
`firebase deploy --only firestore:rules,storage`. Use one or the other, not
both.

## Remote state

State lives in the versioned, private GCS bucket `favorite-places-app-94adb-tfstate`
under the prefix `favorite-places`. Put `bucket = "favorite-places-app-94adb-tfstate"`
in an untracked `backend.hcl` and `billing_account_id = "..."` in an untracked
`terraform.tfvars` (without it, plan offers to destroy the budget), then run:

```bash
terraform init -backend-config=backend.hcl
```

## CI

`.github/workflows/infra-ci.yml` runs `terraform fmt -check` and
`terraform validate` on changes under `infra/` and to the rules and CORS
files. It has no cloud credentials and never plans or applies.
