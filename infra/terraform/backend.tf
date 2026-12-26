terraform {
  backend "gcs" {
    prefix = "favorite-places"
  }
}
