//! Sync now, and the choices a sync leaves to the user.

use std::path::Path;

use git2::Repository;

use super::combine::integrate_remote;
use super::commit::{commit_all, stamped};
use super::held::{Waiting, conflict_files, load_held, load_merged, release_update, save_held, save_merged, settle_held};
use super::remote::{fetch_origin, cloud_commit, push_workspace, upload_other_workspaces};
use super::repo::{current_workspace, enter_queue, head_id, head_text, note_name, open_repo, read_disk, require_workspace, write_disk};
use super::status::get_repo_status;
use crate::models::{ConflictFile, ConflictResolution, RepoStatusPayload, SyncResult};

/// Sync now:
/// 1. Commits everything on this device, so nothing that follows can lose it.
/// 2. Brings in changes from the other devices and combines them (see `integrate_commit`). A note
///    changed in the same place on both is held for the user to choose, and the rest syncs.
/// 3. Uploads the workspace (the commit stays on this device if that fails, e.g. offline).
///
/// `open_note` is the note on screen: changes to it wait for the user to tap the banner.
pub fn sync_now(repo_path: &str, open_note: Option<&str>) -> Result<SyncResult, String> {
    let _queue = enter_queue(repo_path);
    let repo = open_repo(repo_path)?;

    if repo.find_remote("origin").is_err() {
        return Err("Your notes are kept on this device. Sign in to back them up and sync them.".to_string());
    }
    let workspace = require_workspace(&repo)?;
    // Left by builds that asked about conflicts straight away; held notes replaced it.
    if let Ok(mut r) = repo.find_reference(&format!("refs/noetic/incoming/{}", workspace)) {
        let _ = r.delete();
    }

    let mut notices = Vec::new();
    settle_held(&repo, &workspace, open_note, &mut notices)?;
    commit_all(&repo, &stamped("Notes update"))?;

    let not_uploaded = |e: String| format!("Kept on this device, not uploaded yet: {}", e);
    let mut combined = false;
    let mut uploaded = false;
    let mut attempt = 0u32;
    loop {
        // Fetching first on every attempt also makes a retry safe when an earlier push got through
        // but its answer didn't: there is then nothing left to upload.
        fetch_origin(&repo).map_err(not_uploaded)?;
        let outcome = integrate_remote(&repo, &workspace, open_note)?;
        combined |= outcome.changed;
        notices.extend(outcome.notices);
        let head = repo.head().ok().and_then(|h| h.target());
        if head == cloud_commit(&repo, &workspace) {
            break;
        }
        match push_workspace(&repo, &workspace) {
            Ok(()) => {
                uploaded = true;
                break;
            }
            // Another device may have uploaded in between: wait a little, differently on each
            // device, and combine again.
            Err(_) if attempt < 3 => {
                attempt += 1;
                std::thread::sleep(retry_delay(attempt));
            }
            Err(e) => return Err(not_uploaded(e)),
        }
    }

    // Commits made in other workspaces (offline, before switching) go up too. Updates for them are
    // only brought in when they are opened.
    upload_other_workspaces(&repo, &workspace);
    clean_up_rough_notes(&repo, &workspace);

    let conflicts = conflict_files(&repo, &workspace);
    let message = if !conflicts.is_empty() {
        format!(
            "Synced, except {} note(s) changed in the same place here and on another device. Open the marked note to choose a version.",
            conflicts.len()
        )
    } else {
        match (combined, uploaded) {
            (true, true) => "Synced. Your edits were combined with the updates from your other devices.",
            (true, false) => "Synced. Updates from your other devices were added.",
            (false, true) => "Synced. Your changes are backed up.",
            (false, false) => "Everything is up to date.",
        }
        .to_string()
    };
    Ok(SyncResult {
        success: true,
        message,
        conflicts,
        notices,
    })
}

/// For the Android background job: syncs only when something on this device is waiting to upload,
/// so a job run for nothing doesn't touch the network.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub fn upload_waiting(repo_path: &str, open_note: Option<&str>) -> Result<(), String> {
    let status = get_repo_status(repo_path)?;
    let waiting = status.dirty_count > 0 || status.ahead_count > 0 || !status.other_workspaces_not_uploaded.is_empty();
    if status.branch.is_empty() || status.remote_url.is_none() || !waiting {
        return Ok(());
    }
    sync_now(repo_path, open_note).map(|_| ())
}

/// Whether a failed sync may work later on its own (a connection problem), rather than needing the
/// user (a refused sign-in, an app update).
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub fn worth_retrying(error: &str) -> bool {
    let needs_user = ["sign-in", "Sign in", "sign in", "newer version"];
    !needs_user.iter().any(|s| error.contains(s))
}

fn retry_delay(attempt: u32) -> std::time::Duration {
    let step = 250u64 << attempt;
    let jitter = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| u64::from(d.subsec_nanos()) / 1000 % step);
    std::time::Duration::from_millis(step / 2 + jitter)
}

/// The notes waiting for a version to be chosen, for the resolver.
pub fn get_conflicts(repo_path: &str) -> Result<Vec<ConflictFile>, String> {
    let repo = open_repo(repo_path)?;
    Ok(current_workspace(&repo).map(|w| conflict_files(&repo, &w)).unwrap_or_default())
}

/// Applies the versions chosen in the resolver and commits them; the caller then syncs to upload
/// them. Nothing is applied if a note changed on another device since the resolver was opened.
pub fn resolve_conflicts(
    repo_path: &str,
    resolutions: Vec<ConflictResolution>,
) -> Result<RepoStatusPayload, String> {
    let _queue = enter_queue(repo_path);
    let repo = open_repo(repo_path)?;
    let workspace = require_workspace(&repo)?;
    let mut held = load_held(&repo, &workspace);
    for res in &resolutions {
        crate::fs_engine::resolve_in_vault(Path::new(repo_path), &res.path)?;
        if !held.get(&res.path).is_some_and(|n| n.waiting == Waiting::Conflict) {
            return Err(format!("\"{}\" no longer needs a choice. Sync again.", note_name(&res.path)));
        }
        if res.remote_id.as_ref().is_some_and(|id| *id != head_id(&repo, &res.path)) {
            return Err(format!(
                "\"{}\" changed again on another device. Open it again to see the newest version.",
                note_name(&res.path)
            ));
        }
    }
    for res in &resolutions {
        match (res.resolution_type.as_str(), &res.custom_content) {
            // This device's version is already on disk.
            ("local", _) => {}
            ("remote", _) => write_disk(&repo, &res.path, head_text(&repo, &res.path).as_deref())?,
            (_, Some(text)) => write_disk(&repo, &res.path, Some(text))?,
            _ => return Err(format!("No version was chosen for {}.", note_name(&res.path))),
        }
        held.remove(&res.path);
    }
    save_held(&repo, &workspace, &held)?;
    commit_all(&repo, &stamped("Chose versions"))?;
    get_repo_status(repo_path)
}

/// Brings the update waiting for an open note into it (the banner was tapped, or the note closed).
/// If what was typed meanwhile changed the same lines, the note becomes a conflict instead.
pub fn apply_update(repo_path: &str, path: &str) -> Result<SyncResult, String> {
    let _queue = enter_queue(repo_path);
    let repo = open_repo(repo_path)?;
    let workspace = require_workspace(&repo)?;
    let mut held = load_held(&repo, &workspace);
    let mut notices = Vec::new();
    if held.get(path).is_some_and(|n| n.waiting == Waiting::Update) {
        release_update(&repo, &workspace, path, &mut held, &mut notices)?;
        save_held(&repo, &workspace, &held)?;
    }
    let conflicts = conflict_files(&repo, &workspace);
    let conflicted = conflicts.iter().any(|c| c.path == path);
    Ok(SyncResult {
        success: !conflicted,
        message: if conflicted {
            format!("\"{}\" was changed in the same place on another device. Choose a version.", note_name(path))
        } else {
            "Updated.".to_string()
        },
        conflicts,
        notices,
    })
}

/// Puts back this device's version of a note from before it was combined automatically (`undo`),
/// or keeps the combined one and forgets the earlier version.
pub fn settle_merge(repo_path: &str, path: &str, undo: bool) -> Result<RepoStatusPayload, String> {
    let _queue = enter_queue(repo_path);
    let repo = open_repo(repo_path)?;
    let workspace = require_workspace(&repo)?;
    let mut merged = load_merged(&repo, &workspace);
    if let Some(m) = merged.remove(path) {
        save_merged(&repo, &workspace, &merged)?;
        if undo {
            if read_disk(&repo, path).as_deref() != Some(m.after.as_str()) {
                return Err("The note has changed since it was combined, so it was left as it is.".to_string());
            }
            write_disk(&repo, path, m.before.as_deref())?;
        }
    }
    get_repo_status(repo_path)
}

/// After a sync or an upload: deletes the workspace's filed rough notes whose changes are in the
/// cloud now, exactly as they are on this device, and none of them held as a conflict. The others
/// wait for the next sync; one whose note was renamed or deleted first is flagged instead.
pub(super) fn clean_up_rough_notes(repo: &Repository, workspace: &str) {
    let Some(root) = repo.workdir() else { return };
    let held = load_held(repo, workspace);
    let tree_of = |oid: Option<git2::Oid>| oid.and_then(|o| repo.find_commit(o).ok()).and_then(|c| c.tree().ok());
    let cloud = tree_of(cloud_commit(repo, workspace));
    let head = tree_of(repo.head().ok().and_then(|h| h.target()));
    let entry = |tree: &Option<git2::Tree>, p: &str| tree.as_ref().and_then(|t| t.get_path(Path::new(p)).ok()).map(|e| e.id());
    crate::rough_notes::clean_up(root, workspace, |p| {
        use crate::rough_notes::FiledState;
        let on_disk = crate::fs_engine::resolve_in_vault(root, p).is_ok_and(|full| full.is_file());
        if !on_disk {
            return FiledState::Missing;
        }
        // Uploaded means: committed as it is on disk, and the cloud has that same version.
        let committed = repo.status_file(Path::new(p)).is_ok_and(|s| s.is_empty());
        let uploaded = committed && entry(&head, p).is_some() && entry(&head, p) == entry(&cloud, p);
        if held.contains_key(p) || !uploaded {
            FiledState::Waiting
        } else {
            FiledState::Uploaded
        }
    });
}
