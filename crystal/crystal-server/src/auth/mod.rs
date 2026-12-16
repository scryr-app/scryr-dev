//! Authentication helpers for GraphQL endpoints.
#![allow(clippy::missing_docs_in_private_items, clippy::redundant_pub_crate)]

mod clerk;
pub(crate) mod demo;
mod errors;
mod local;
mod models;
mod request;

pub(crate) use errors::unauthorized_response;
pub(crate) use models::AuthenticatedRequest;
pub(crate) use request::{
    authenticate_request, has_requested_clerk_org_id, require_authenticated_request,
    resolve_manifest_request_context,
};
