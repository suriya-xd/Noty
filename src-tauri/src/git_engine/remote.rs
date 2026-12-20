//! Talking to the cloud copy (origin): sign-in, fetching and uploading.

use git2::{BranchType, Cred, CredentialType, FetchOptions, PushOptions, RemoteCallbacks, Repository};

use super::repo::STORAGE_BRANCH;

/// Fetches every branch from origin into `refs/remotes/origin/*`, reporting failures. A repo with
/// no origin is not an error (nothing to fetch).
pub(super) fn fetch_origin(repo: &Repository) -> Result<(), String> {
    let Ok(mut remote) = repo.find_remote("origin") else {
        return Ok(());
    };
    let mut fetch_opts = FetchOptions::new();
    fetch_opts.remote_callbacks(create_remote_callbacks(repo));
    // Prune, so a workspace removed elsewhere (or a different account's storage) doesn't linger.
    fetch_opts.prune(git2::FetchPrune::On);
    remote
        .fetch(&["+refs/heads/*:refs/remotes/origin/*"], Some(&mut fetch_opts), None)
        // `problemFrom` (syncStatus.ts) knows being offline by these words.
        .map_err(|e| format!("Couldn't reach your cloud storage: {}{}", e, cert_setup_note(&e)))
}

/// What start-up did to make https certificates trusted. Only set on Android (see
/// android_certificates.rs), where git can't use the system's own store.
pub static CERT_SETUP: std::sync::OnceLock<String> = std::sync::OnceLock::new();

/// For a certificate error, the outcome of the certificate set-up, so a failure on a phone shows
/// which step went wrong. Empty for every other error, and on platforms with no such set-up.
fn cert_setup_note(e: &git2::Error) -> String {
    let is_cert_error = e.code() == git2::ErrorCode::Certificate || e.class() == git2::ErrorClass::Ssl;
    match CERT_SETUP.get() {
        Some(outcome) if is_cert_error => format!(" [certificate setup: {}]", outcome),
        _ => String::new(),
    }
}

/// Pushes `src_ref` to `refs/heads/<branch>` on origin. libgit2 reports a push the server turned
/// down (for example because newer changes are there) only through the per-reference callback,
/// so that is turned into an error here.
pub(super) fn push_ref(repo: &Repository, src_ref: &str, branch: &str) -> Result<(), String> {
    let mut remote = repo
        .find_remote("origin")
        .map_err(|_| "Sign in to back up and sync your notes.".to_string())?;
    let mut callbacks = create_remote_callbacks(repo);
    callbacks.push_update_reference(|_, status| match status {
        Some(msg) => Err(git2::Error::from_str(msg)),
        None => Ok(()),
    });
    let mut push_opts = PushOptions::new();
    push_opts.remote_callbacks(callbacks);

    let refspec = format!("{}:refs/heads/{}", src_ref, branch);
    remote
        .push(&[&refspec], Some(&mut push_opts))
        .map_err(|e| format!("{}{}", e.message(), cert_setup_note(&e)))?;

    // Record what origin now has, so the status is right without waiting for the next fetch.
    if let Ok(oid) = repo.refname_to_id(src_ref) {
        let _ = repo.reference(&format!("refs/remotes/origin/{}", branch), oid, true, "Noetic: uploaded");
    }
    Ok(())
}

pub(super) fn push_workspace(repo: &Repository, workspace: &str) -> Result<(), String> {
    push_ref(repo, &format!("refs/heads/{}", workspace), workspace)
}

/// Workspaces other than `current` whose commits the cloud doesn't have, and whether they can be
/// uploaded as they are (the cloud has nothing newer).
pub(super) fn other_workspaces_waiting(repo: &Repository, current: &str) -> Vec<(String, bool)> {
    let Ok(branches) = repo.branches(Some(BranchType::Local)) else { return vec![] };
    let mut waiting = Vec::new();
    for (branch, _) in branches.flatten() {
        let Ok(Some(name)) = branch.name() else { continue };
        if name == current || name == STORAGE_BRANCH {
            continue;
        }
        let Some(local) = branch.get().target() else { continue };
        let remote = cloud_commit(repo, name);
        match remote {
            Some(r) if r == local || repo.graph_descendant_of(r, local).unwrap_or(false) => {}
            Some(r) => waiting.push((name.to_string(), repo.graph_descendant_of(local, r).unwrap_or(false))),
            None => waiting.push((name.to_string(), true)),
        }
    }
    waiting
}

/// Uploads what can go up as it is. One that diverged waits until it is opened and combined.
pub(super) fn upload_other_workspaces(repo: &Repository, current: &str) {
    for (name, ready) in other_workspaces_waiting(repo, current) {
        if ready {
            let _ = push_workspace(repo, &name);
        }
    }
}

/// A workspace syncs only with the branch of the same name on origin. (Falling back to another
/// branch would compare a new workspace with the empty storage branch.)
pub(super) fn cloud_commit(repo: &Repository, workspace: &str) -> Option<git2::Oid> {
    if workspace.is_empty() {
        return None;
    }
    let branch = repo.find_branch(&format!("origin/{}", workspace), BranchType::Remote).ok()?;
    branch.get().peel_to_commit().ok().map(|c| c.id())
}

/// Credentials for a remote: the saved GitHub token, or whatever the system git offers.
///
/// libgit2 calls this again every time the server rejects what it was given, so answering with the
/// same token each time would retry forever (a hung push/fetch). It is offered once; a second call
/// means the server said no, and that is reported as an error the user can act on. Nothing here
/// may panic: the release build aborts on panic, which would close the whole app.
fn credentials_callback(
    token: Option<String>,
) -> impl FnMut(&str, Option<&str>, CredentialType) -> Result<Cred, git2::Error> {
    let mut offered = false;
    move |url, username_from_url, allowed| {
        if offered {
            // `isSignInRefused` (githubService.ts) and `worth_retrying` (sync.rs) know it by these words.
            return Err(git2::Error::from_str(
                "Your sign-in was not accepted. It may have expired or been revoked: sign in again from Settings.",
            ));
        }
        offered = true;

        if allowed.contains(CredentialType::USER_PASS_PLAINTEXT) {
            if let Some(t) = token.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
                return Cred::userpass_plaintext("git", t);
            }
        }
        git2::Config::open_default()
            .and_then(|cfg| Cred::credential_helper(&cfg, url, username_from_url))
            .or_else(|_| Cred::default())
    }
}

fn create_remote_callbacks(repo: &Repository) -> RemoteCallbacks<'static> {
    let mut callbacks = RemoteCallbacks::new();
    let token_opt = repo
        .config()
        .ok()
        .and_then(|c| c.get_string("noetic.token").ok());
    callbacks.credentials(credentials_callback(token_opt));
    callbacks
}
