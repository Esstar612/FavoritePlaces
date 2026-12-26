variable "project_id" {
  type    = string
  default = "favorite-places-app-94adb"
}

variable "project_number" {
  type    = string
  default = "671529202846"
}

variable "region" {
  type    = string
  default = "us-central1"
}

variable "github_owner" {
  type    = string
  default = "Esstar612"
}

variable "github_repo" {
  type    = string
  default = "FavoritePlaces"
}

variable "github_repository_id" {
  type    = string
  default = "1149758276"
}

variable "billing_account_id" {
  type        = string
  description = "Billing account that holds the monthly budget, for example 000000-000000-000000. Leave empty to skip the budget."
  default     = ""
}

variable "budget_id" {
  type    = string
  default = "f68e317b-a09b-4d61-8319-a054b53a6307"
}

variable "backend_cloud_build_trigger_id" {
  type    = string
  default = "ce0d28e7-302f-4e23-993f-4814a6aadafc"
}
