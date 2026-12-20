//! Committing the open workspace, and the format version each workspace carries.

use std::path::Path;

use git2::{IndexAddOption, Repository};

use super::held::load_held;
use super::repo::{current_workspace, head_entry, index_entry, signature};

/// The layout of a workspace this build understands. Raised when a change would make older builds
/// misread or damage it; they then stop syncing and ask to be updated.
const FORMAT_VERSION: u64 = 1;

pub(super) const FORMAT_PATH: &str = ".noetic/format.json";

/// The format version saved in a commit; 0 for a workspace from before versions were kept.
fn format_version(repo: &Repository, commit: git2::Oid) -> u64 {
    repo.find_commit(commit)
        .and_then(|c| c.tree())
        .and_then(|t| t.get_path(Path::new(FORMAT_PATH)))
        .and_then(|e| repo.find_blob(e.id()))
        .ok()
        .and_then(|b| serde_json::from_slice::<serde_json::Value>(b.content()).ok())
        .and_then(|v| v.get("version").and_then(|n| n.as_u64()))
        .unwrap_or(0)
}

pub(super) fn check_format(repo: &Repository, commit: Option<git2::Oid>) -> Result<(), String> {
    match commit {
        Some(oid) if format_version(repo, oid) > FORMAT_VERSION => {
            Err("These notes were saved by a newer version of Noetic. Update the app on this device to keep syncing.".to_string())
        }
        _ => Ok(()),
    }
}

/// Stages everything (`git add -A`) and commits it to the current branch, unless there is
/// nothing new to commit.
pub(super) fn commit_all(repo: &Repository, message: &str) -> Result<(), String> {
    let head = repo.head().ok().and_then(|h| h.target());
    check_format(repo, head)?;
    if let Some(root) = repo.workdir() {
        if head.is_none_or(|oid| format_version(repo, oid) < FORMAT_VERSION) || !root.join(FORMAT_PATH).exists() {
            let _ = std::fs::create_dir_all(root.join(".noetic"));
            std::fs::write(root.join(FORMAT_PATH), format!("{{\"version\":{}}}\n", FORMAT_VERSION))
                .map_err(|e| format!("Failed to save: {}", e))?;
        }
    }

    let mut index = repo.index().map_err(|e| format!("Failed to get repo index: {}", e))?;
    index
        .add_all(["*"].iter(), IndexAddOption::DEFAULT, None)
        .map_err(|e| format!("Failed to stage files: {}", e))?;
    index
        .update_all(["*"].iter(), None)
        .map_err(|e| format!("Failed to update staged index: {}", e))?;
    // Held notes keep their committed (cloud) version until they are brought together.
    if let Some(workspace) = current_workspace(repo) {
        for path in load_held(repo, &workspace).keys() {
            let result = match head_entry(repo, path) {
                Some((oid, mode)) => index.add(&index_entry(path, oid, mode)),
                None => index.remove_path(Path::new(path)).or(Ok(())),
            };
            result.map_err(|e| format!("Failed to stage files: {}", e))?;
        }
    }
    index.write().map_err(|e| format!("Failed to write index: {}", e))?;

    let tree_oid = index
        .write_tree()
        .map_err(|e| format!("Failed to write tree: {}", e))?;
    let tree = repo
        .find_tree(tree_oid)
        .map_err(|e| format!("Failed to find tree: {}", e))?;

    let parent_commit = repo
        .head()
        .ok()
        .and_then(|h| h.target())
        .and_then(|oid| repo.find_commit(oid).ok());

    if let Some(parent) = &parent_commit {
        if parent.tree_id() == tree_oid {
            return Ok(());
        }
    }

    let parents: Vec<&git2::Commit> = match &parent_commit {
        Some(c) => vec![c],
        None => vec![],
    };

    let sig = signature(repo);
    repo.commit(Some("HEAD"), &sig, &sig, message, &tree, &parents)
        .map_err(|e| format!("Failed to save: {}", e))?;
    Ok(())
}

/// A commit message with the time on this device.
pub(super) fn stamped(what: &str) -> String {
    format!("{}: {}", what, chrono::Local::now().format("%Y-%m-%d %H:%M:%S"))
}
