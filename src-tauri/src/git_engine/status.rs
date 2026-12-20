//! What the sync status shows.

use std::collections::{HashMap, HashSet};

use git2::{Repository, Status, StatusOptions};

use super::commit::FORMAT_PATH;
use super::held::{Waiting, conflict_waiting, load_held, load_merged};
use super::remote::{cloud_commit, other_workspaces_waiting};
use super::repo::{current_workspace, open_repo, read_disk};
use crate::models::{FileStatus, RepoStatusPayload};

/// Paths that differ between two commits (`None` is an empty workspace).
fn changed_paths(repo: &Repository, from: Option<git2::Oid>, to: git2::Oid) -> HashSet<String> {
    let tree = |oid: git2::Oid| repo.find_commit(oid).and_then(|c| c.tree()).ok();
    let from_tree = from.and_then(tree);
    let mut paths = HashSet::new();
    if let Ok(diff) = repo.diff_tree_to_tree(from_tree.as_ref(), tree(to).as_ref(), None) {
        for delta in diff.deltas() {
            for file in [delta.old_file(), delta.new_file()] {
                if let Some(p) = file.path() {
                    paths.insert(p.to_string_lossy().replace('\\', "/"));
                }
            }
        }
    }
    paths
}

/// Get the current Git status of the repository, including worktree status
/// and ahead/behind counts against the workspace's own branch on origin.
pub fn get_repo_status(repo_path: &str) -> Result<RepoStatusPayload, String> {
    let repo = open_repo(repo_path)?;

    let branch_name = current_workspace(&repo).unwrap_or_default();

    let mut status_opts = StatusOptions::new();
    status_opts
        .include_untracked(true)
        .recurse_untracked_dirs(true)
        .include_ignored(false)
        .show(git2::StatusShow::IndexAndWorkdir);

    let statuses = repo
        .statuses(Some(&mut status_opts))
        .map_err(|e| format!("Failed to read git status: {}", e))?;

    // Held notes differ from what is committed on purpose; they are marked, not counted as edits.
    let held = load_held(&repo, &branch_name);
    let merged_notes = load_merged(&repo, &branch_name);

    let mut dirty_map: HashMap<String, (bool, bool)> = HashMap::new();
    for entry in statuses.iter() {
        if let Some(path) = entry.path() {
            let normalized = path.replace('\\', "/");
            let s = entry.status();

            let is_modified = s.contains(Status::WT_MODIFIED)
                || s.contains(Status::INDEX_MODIFIED)
                || s.contains(Status::WT_DELETED)
                || s.contains(Status::INDEX_DELETED)
                || s.contains(Status::WT_RENAMED)
                || s.contains(Status::INDEX_RENAMED);

            let is_untracked = s.contains(Status::WT_NEW) || s.contains(Status::INDEX_NEW);

            if (is_modified || is_untracked) && normalized != FORMAT_PATH && !held.contains_key(&normalized) {
                dirty_map.insert(normalized, (is_modified, is_untracked));
            }
        }
    }

    let head_oid = repo.head().ok().and_then(|h| h.target());
    let remote_oid = cloud_commit(&repo, &branch_name);
    let remote_url = repo.find_remote("origin").ok().and_then(|r| r.url().map(|s| s.to_string()));

    let mut ahead_count = 0usize;
    let mut behind_count = 0usize;
    let mut remote_diff_files: HashSet<String> = HashSet::new();
    let mut not_uploaded: HashSet<String> = HashSet::new();

    if let (Some(h_oid), Some(r_oid)) = (head_oid, remote_oid) {
        if let Ok((ahead, behind)) = repo.graph_ahead_behind(h_oid, r_oid) {
            ahead_count = ahead;
            behind_count = behind;
        }

        // Each side's changes since the last common save.
        let base_oid = repo.merge_base(h_oid, r_oid).ok();
        remote_diff_files = changed_paths(&repo, base_oid, r_oid);
        not_uploaded = changed_paths(&repo, base_oid, h_oid);
    } else if let Some(h_oid) = head_oid {
        // No remote branch yet, but local commits exist
        let mut revwalk = repo.revwalk().map_err(|e| e.to_string())?;
        revwalk.push(h_oid).ok();
        ahead_count = revwalk.count();
        not_uploaded = changed_paths(&repo, None, h_oid);
    }

    not_uploaded.retain(|p| !held.contains_key(p));

    let mut all_paths: HashSet<String> = held.keys().cloned().collect();
    all_paths.extend(dirty_map.keys().cloned());
    all_paths.extend(merged_notes.keys().cloned());
    all_paths.extend(remote_diff_files.iter().cloned());
    all_paths.extend(not_uploaded.iter().cloned());
    all_paths.remove(FORMAT_PATH);

    let mut file_statuses: Vec<FileStatus> = Vec::new();
    for path in all_paths {
        let (is_mod, is_untracked) = dirty_map.get(&path).copied().unwrap_or((false, false));
        let has_remote = remote_diff_files.contains(&path);
        let waiting = held.get(&path).map(|n| n.waiting);
        let merged = merged_notes
            .get(&path)
            .is_some_and(|m| read_disk(&repo, &path).as_deref() == Some(m.after.as_str()));

        file_statuses.push(FileStatus {
            conflict: waiting == Some(Waiting::Conflict),
            update_waiting: waiting == Some(Waiting::Update),
            merged,
            not_uploaded: is_mod || is_untracked || not_uploaded.contains(&path),
            path,
            is_modified: is_mod,
            is_untracked,
            has_remote_update: has_remote,
        });
    }

    file_statuses.sort_by(|a, b| a.path.cmp(&b.path));

    let dirty_count = dirty_map.len();

    Ok(RepoStatusPayload {
        dirty_count,
        behind_count,
        ahead_count,
        has_conflict: conflict_waiting(&repo, &branch_name),
        other_workspaces_not_uploaded: other_workspaces_waiting(&repo, &branch_name)
            .into_iter()
            .map(|(name, _)| name)
            .collect(),
        branch: branch_name,
        remote_url,
        files: file_statuses,
    })
}
