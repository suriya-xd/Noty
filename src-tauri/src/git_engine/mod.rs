//! Workspaces and syncing, on libgit2. SPEC.md describes the rules.

mod combine;
mod commit;
mod held;
mod remote;
mod repo;
mod status;
mod sync;
mod workspaces;

#[cfg(test)]
mod tests;

#[cfg(target_os = "android")]
pub use remote::CERT_SETUP;
pub use status::get_repo_status;
pub use sync::{apply_update, get_conflicts, resolve_conflicts, settle_merge, sync_now};
#[cfg(target_os = "android")]
pub use sync::{upload_waiting, worth_retrying};
pub use workspaces::{connect_vault, create_workspace, list_workspaces, set_github_token, switch_workspace};
