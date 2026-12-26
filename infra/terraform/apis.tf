import {
  for_each = local.services
  to       = google_project_service.enabled[each.value]
  id       = "${var.project_id}/${each.value}"
}

resource "google_project_service" "enabled" {
  for_each = local.services

  service                    = each.value
  disable_on_destroy         = false
  disable_dependent_services = false
}
