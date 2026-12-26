import {
  to = google_firebase_project.default
  id = "projects/${var.project_id}"
}

resource "google_firebase_project" "default" {
  provider = google-beta
}

import {
  to = google_firebase_hosting_site.default
  id = "projects/${var.project_id}/sites/${var.project_id}"
}

resource "google_firebase_hosting_site" "default" {
  provider = google-beta
  site_id  = var.project_id
}

import {
  to = google_firestore_database.default
  id = "projects/${var.project_id}/databases/(default)"
}

resource "google_firestore_database" "default" {
  name                              = "(default)"
  location_id                       = "nam5"
  type                              = "FIRESTORE_NATIVE"
  concurrency_mode                  = "PESSIMISTIC"
  app_engine_integration_mode       = "DISABLED"
  point_in_time_recovery_enablement = "POINT_IN_TIME_RECOVERY_DISABLED"
  delete_protection_state           = "DELETE_PROTECTION_DISABLED"
  deletion_policy                   = "ABANDON"
}

import {
  to = google_firestore_index.places_by_user_created
  id = "projects/${var.project_id}/databases/(default)/collectionGroups/places/indexes/CICAgOjXh4EK"
}

resource "google_firestore_index" "places_by_user_created" {
  database    = google_firestore_database.default.name
  collection  = "places"
  query_scope = "COLLECTION"

  fields {
    field_path = "userId"
    order      = "ASCENDING"
  }

  fields {
    field_path = "createdAt"
    order      = "DESCENDING"
  }

  fields {
    field_path = "__name__"
    order      = "DESCENDING"
  }
}

import {
  to = google_firebaserules_ruleset.firestore
  id = "projects/${var.project_id}/rulesets/85395c27-ce03-40eb-94ab-4693dc611790"
}

resource "google_firebaserules_ruleset" "firestore" {
  source {
    files {
      name    = "firestore.rules"
      content = file("${path.module}/../../firestore.rules")
    }
  }

  lifecycle {
    create_before_destroy = true
  }
}

import {
  to = google_firebaserules_release.firestore
  id = "projects/${var.project_id}/releases/cloud.firestore"
}

resource "google_firebaserules_release" "firestore" {
  name         = "cloud.firestore"
  ruleset_name = google_firebaserules_ruleset.firestore.name
}

import {
  to = google_storage_bucket.firebase_storage
  id = local.storage_bucket
}

resource "google_storage_bucket" "firebase_storage" {
  name                        = local.storage_bucket
  location                    = "US-CENTRAL1"
  storage_class               = "REGIONAL"
  uniform_bucket_level_access = false

  soft_delete_policy {
    retention_duration_seconds = 604800
  }

  dynamic "cors" {
    for_each = jsondecode(file("${path.module}/../../storage.cors.json"))
    content {
      origin          = cors.value.origin
      method          = cors.value.method
      max_age_seconds = cors.value.maxAgeSeconds
    }
  }

  lifecycle {
    prevent_destroy = true
  }
}

import {
  to = google_firebase_storage_bucket.default
  id = "projects/${var.project_id}/buckets/${local.storage_bucket}"
}

resource "google_firebase_storage_bucket" "default" {
  provider  = google-beta
  bucket_id = google_storage_bucket.firebase_storage.name
}

import {
  to = google_firebaserules_ruleset.storage
  id = "projects/${var.project_id}/rulesets/298b1e41-bc74-4817-a8e9-278011904ee8"
}

resource "google_firebaserules_ruleset" "storage" {
  source {
    files {
      name    = "storage.rules"
      content = file("${path.module}/../../storage.rules")
    }
  }

  lifecycle {
    create_before_destroy = true
  }
}

import {
  to = google_firebaserules_release.storage
  id = "projects/${var.project_id}/releases/firebase.storage/${local.storage_bucket}"
}

resource "google_firebaserules_release" "storage" {
  name         = "firebase.storage/${local.storage_bucket}"
  ruleset_name = google_firebaserules_ruleset.storage.name
}
