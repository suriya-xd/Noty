//! Linking the notes folder to its storage, and workspaces: one branch each; `main` stays empty.

use std::collections::BTreeSet;
use std::path::Path;

use git2::{BranchType, Repository};

use super::commit::{commit_all, stamped};
use super::held::{load_held, save_held};
use super::remote::{fetch_origin, push_ref, push_workspace};
use super::repo::{STORAGE_BRANCH, current_workspace, enter_queue, open_repo, read_disk, signature, write_disk};
use super::status::get_repo_status;
use super::sync::clean_up_rough_notes;
use crate::models::{RepoStatusPayload, WorkspaceList};

/// Links the open notes folder to the account's notes repository and makes sure that repository has
/// its empty `main` branch. No workspace is opened here: the caller lists them and the user
/// creates or picks one.
pub fn connect_vault(
    repo_path: &str,
    remote_url: &str,
    token: Option<String>,
    user_name: Option<String>,
    user_email: Option<String>,
) -> Result<WorkspaceList, String> {
    let _queue = enter_queue(repo_path);
    let repo = open_repo(repo_path)?;

    let clean_url = remote_url.trim();
    if repo.find_remote("origin").is_ok() {
        repo.remote_set_url("origin", clean_url)
            .map_err(|e| format!("Failed to link your cloud storage: {}", e))?;
    } else {
        repo.remote("origin", clean_url)
            .map_err(|e| format!("Failed to link your cloud storage: {}", e))?;
    }

    if let Ok(mut config) = repo.config() {
        if let Some(ref name) = user_name {
            let _ = config.set_str("user.name", name.trim());
        }
        if let Some(ref email) = user_email {
            let _ = config.set_str("user.email", email.trim());
        }
        if let Some(ref t) = token {
            let _ = config.set_str("noetic.token", t.trim());
        }
    }

    // Setting up needs the network: the list of workspaces comes from this fetch.
    fetch_origin(&repo)?;
    ensure_storage_branch(&repo)?;

    Ok(collect_workspaces(&repo))
}

/// A commit with no files and no parent.
fn empty_root_commit(repo: &Repository) -> Result<git2::Oid, String> {
    let tree_oid = repo
        .treebuilder(None)
        .and_then(|b| b.write())
        .map_err(|e| format!("Failed to prepare storage: {}", e))?;
    let tree = repo.find_tree(tree_oid).map_err(|e| e.to_string())?;
    let sig = signature(repo);
    repo.commit(None, &sig, &sig, "Noetic storage", &tree, &[])
        .map_err(|e| format!("Failed to prepare storage: {}", e))
}

fn storage_branch_commit(repo: &Repository) -> Option<git2::Commit<'_>> {
    repo.find_reference(&format!("refs/remotes/origin/{}", STORAGE_BRANCH))
        .ok()
        .and_then(|r| r.peel_to_commit().ok())
}

/// Creates the empty `main` branch on origin if the repository doesn't have one yet.
fn ensure_storage_branch(repo: &Repository) -> Result<(), String> {
    if storage_branch_commit(repo).is_some() {
        return Ok(());
    }
    // Pushed from a scratch reference so no local `main` branch is left behind.
    let scratch = "refs/noetic/storage";
    let oid = empty_root_commit(repo)?;
    repo.reference(scratch, oid, true, "Noetic storage")
        .map_err(|e| format!("Failed to prepare storage: {}", e))?;
    let pushed = push_ref(repo, scratch, STORAGE_BRANCH);
    if let Ok(mut r) = repo.find_reference(scratch) {
        let _ = r.delete();
    }
    pushed.map_err(|e| format!("Couldn't set up your cloud storage: {}", e))
}

/// Where a new workspace starts: the empty commit on `main`, so every workspace begins blank.
fn workspace_base(repo: &Repository) -> Result<git2::Oid, String> {
    if let Some(commit) = storage_branch_commit(repo) {
        if commit.tree().map(|t| t.is_empty()).unwrap_or(false) {
            return Ok(commit.id());
        }
    }
    empty_root_commit(repo)
}

/// Whether a branch holds changes an AI app is proposing (skills/noetic): `<workspace>-agent-draft`,
/// or that and a number. It isn't a workspace, though one that is already open is treated as one.
fn is_draft(branch: &str) -> bool {
    let name = branch.trim_end_matches(|c: char| c.is_ascii_digit());
    let name = if name.len() < branch.len() { name.strip_suffix('-').unwrap_or("") } else { name };
    name.ends_with("-agent-draft")
}

fn collect_workspaces(repo: &Repository) -> WorkspaceList {
    let current = current_workspace(repo);
    let mut names: BTreeSet<String> = BTreeSet::new();
    if let Ok(branches) = repo.branches(None) {
        for (branch, kind) in branches.flatten() {
            let Ok(Some(name)) = branch.name() else { continue };
            let name = match kind {
                BranchType::Local => name,
                BranchType::Remote => match name.strip_prefix("origin/") {
                    Some(n) => n,
                    None => continue,
                },
            };
            if name != STORAGE_BRANCH && name != "HEAD" && (!is_draft(name) || current.as_deref() == Some(name)) {
                names.insert(name.to_string());
            }
        }
    }
    let mut workspaces: Vec<String> = names.into_iter().collect();
    workspaces.sort_by_key(|n| n.to_lowercase());
    WorkspaceList {
        current,
        workspaces,
    }
}

/// Lists the workspaces known on this device and in the cloud. `refresh` checks the cloud first;
/// being offline is not an error, the list is then what this device last saw.
pub fn list_workspaces(repo_path: &str, refresh: bool) -> Result<WorkspaceList, String> {
    let repo = open_repo(repo_path)?;
    if refresh {
        let _queue = enter_queue(repo_path);
        let _ = fetch_origin(&repo);
    }
    Ok(collect_workspaces(&repo))
}

/// Turns what the user typed into a branch name: spaces become dashes, the rest must be valid.
fn workspace_branch_name(name: &str) -> Result<String, String> {
    let cleaned = name.split_whitespace().collect::<Vec<_>>().join("-");
    if cleaned.is_empty() {
        return Err("Give the workspace a name.".to_string());
    }
    if cleaned.eq_ignore_ascii_case(STORAGE_BRANCH) || cleaned.eq_ignore_ascii_case("HEAD") {
        return Err(format!("\"{}\" is reserved. Pick a different name.", cleaned));
    }
    if is_draft(&cleaned) {
        return Err("Names ending in \"agent draft\" are kept for AI apps. Pick a different name.".to_string());
    }
    let valid = !cleaned.starts_with('-')
        && !cleaned.contains('/')
        && git2::Branch::name_is_valid(&cleaned).unwrap_or(false);
    if !valid {
        return Err("Workspace names can use letters, numbers, spaces, dashes and underscores.".to_string());
    }
    Ok(cleaned)
}

/// Before leaving a workspace its unsaved changes are saved (and uploaded when possible), so
/// they are not carried into, or overwritten by, the workspace being opened. Updates waiting from
/// other devices don't prevent this: they are combined at the next save or sync of that workspace.
fn save_before_leaving(repo: &Repository, repo_path: &str, workspace: &str) -> Result<(), String> {
    // Held notes aren't committed, so this device's versions are kept aside until it comes back.
    let mut held = load_held(repo, workspace);
    if !held.is_empty() {
        for (path, note) in held.iter_mut() {
            note.local = read_disk(repo, path);
        }
        save_held(repo, workspace, &held)?;
    }
    let status = get_repo_status(repo_path)?;
    if status.dirty_count > 0 {
        commit_all(repo, &stamped("Saved before leaving workspace"))?;
        let _ = push_workspace(repo, workspace);
    }
    clean_up_rough_notes(repo, workspace);
    Ok(())
}

/// Puts a workspace's notes in the folder and makes it the open one. `force` replaces whatever
/// is in the folder; without it, a file that would be overwritten stops the switch.
fn checkout_workspace(repo: &Repository, workspace: &str, force: bool) -> Result<(), git2::Error> {
    let ref_name = format!("refs/heads/{}", workspace);
    let commit = repo.find_reference(&ref_name)?.peel_to_commit()?;
    let mut opts = git2::build::CheckoutBuilder::new();
    // Git for Windows turns on line-ending conversion for the whole computer. Notes are compared with
    // their saved version byte for byte, so they are written exactly as saved.
    opts.disable_filters(true);
    if force {
        opts.force();
    } else {
        opts.safe();
    }
    repo.checkout_tree(commit.as_object(), Some(&mut opts))?;
    repo.set_head(&ref_name)
}

/// Folders aren't part of a save, so empty ones would otherwise follow the user from one
/// workspace into the next.
fn remove_empty_folders(dir: &Path) -> bool {
    let Ok(entries) = std::fs::read_dir(dir) else { return false };
    let mut empty = true;
    for entry in entries.flatten() {
        let path = entry.path();
        let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
        if is_dir && entry.file_name() != ".git" && remove_empty_folders(&path) {
            let _ = std::fs::remove_dir(&path);
        } else {
            empty = false;
        }
    }
    empty
}

fn has_notes(dir: &Path) -> bool {
    walkdir_files(dir).iter().any(|p| {
        matches!(p.extension().and_then(|e| e.to_str()), Some("md") | Some("canvas"))
    })
}

fn walkdir_files(dir: &Path) -> Vec<std::path::PathBuf> {
    let mut out = Vec::new();
    let Ok(entries) = std::fs::read_dir(dir) else { return out };
    for entry in entries.flatten() {
        let path = entry.path();
        if entry.file_name().to_string_lossy().starts_with('.') {
            continue;
        }
        if path.is_dir() {
            out.extend(walkdir_files(&path));
        } else {
            out.push(path);
        }
    }
    out
}

const WELCOME_NOTE: &str = "Noetic keeps your notes as plain Markdown files on this device and backs them up to your account.\n\n- **Sync now** uploads your changes and brings in the ones made on your other devices.\n- **Workspaces** keep separate sets of notes apart, for example Personal and Work. Switch or add one from the workspace menu.\n";

/// Creates a workspace and opens it. A new workspace starts blank, except the first one on a
/// device: notes already in the folder (written before signing in) move into it.
pub fn create_workspace(repo_path: &str, name: &str) -> Result<RepoStatusPayload, String> {
    let _queue = enter_queue(repo_path);
    let repo = open_repo(repo_path)?;
    let workspace = workspace_branch_name(name)?;

    let existing = collect_workspaces(&repo);
    if existing.workspaces.iter().any(|w| w.eq_ignore_ascii_case(&workspace)) {
        return Err(format!("A workspace named \"{}\" already exists.", workspace));
    }

    let ref_name = format!("refs/heads/{}", workspace);
    let failed = |e: git2::Error| format!("Couldn't create the workspace: {}", e.message());

    match existing.current {
        Some(current) => {
            save_before_leaving(&repo, repo_path, &current)?;
            let base = workspace_base(&repo)?;
            repo.reference(&ref_name, base, false, "Noetic: new workspace").map_err(failed)?;
            checkout_workspace(&repo, &workspace, true).map_err(failed)?;
            if let Some(root) = repo.workdir() {
                remove_empty_folders(root);
            }
        }
        None => {
            let base = workspace_base(&repo)?;
            repo.reference(&ref_name, base, false, "Noetic: new workspace").map_err(failed)?;
            repo.set_head(&ref_name).map_err(failed)?;
            // Files stay where they are; only the record of what has been saved starts blank.
            let base_object = repo.find_object(base, None).map_err(failed)?;
            repo.reset(&base_object, git2::ResetType::Mixed, None).map_err(failed)?;

            let root = Path::new(repo_path);
            if !has_notes(root) {
                let _ = std::fs::write(root.join("Welcome.md"), WELCOME_NOTE);
            }
            commit_all(&repo, "First notes in this workspace")?;
        }
    }

    // Offline is fine: the workspace is uploaded with the next save.
    let _ = push_workspace(&repo, &workspace);
    get_repo_status(repo_path)
}

/// Opens another workspace: the notes in the folder are replaced with that workspace's notes.
pub fn switch_workspace(repo_path: &str, name: &str) -> Result<RepoStatusPayload, String> {
    let _queue = enter_queue(repo_path);
    let repo = open_repo(repo_path)?;
    let workspace = name.trim();
    let current = current_workspace(&repo);
    if current.as_deref() == Some(workspace) {
        return get_repo_status(repo_path);
    }

    let gone = || format!("The workspace \"{}\" no longer exists.", workspace);
    if workspace.is_empty() || workspace == STORAGE_BRANCH {
        return Err(gone());
    }
    let ref_name = format!("refs/heads/{}", workspace);
    let failed = |e: git2::Error| format!("Couldn't open the workspace: {}", e.message());

    if let Some(current) = &current {
        save_before_leaving(&repo, repo_path, current)?;
    }

    // A workspace made on another device exists only in the cloud copy until it is opened here.
    if repo.find_reference(&ref_name).is_err() {
        let remote_oid = repo
            .find_branch(&format!("origin/{}", workspace), BranchType::Remote)
            .ok()
            .and_then(|b| b.get().target())
            .ok_or_else(gone)?;
        repo.reference(&ref_name, remote_oid, false, "Noetic: open workspace").map_err(failed)?;
    }

    if current.is_some() {
        checkout_workspace(&repo, workspace, true).map_err(failed)?;
        // This device's versions of the workspace's held notes go back where they were.
        for (path, note) in load_held(&repo, workspace) {
            write_disk(&repo, &path, note.local.as_deref())?;
        }
        if let Some(root) = repo.workdir() {
            remove_empty_folders(root);
        }
    } else {
        // No workspace was open, so notes in the folder belong to none yet. They are kept and
        // join this workspace; one with the same name as a note already in it stops the switch.
        checkout_workspace(&repo, workspace, false).map_err(|_| {
            "Some notes on this device have the same names as notes in this workspace. Rename or move them, then try again."
                .to_string()
        })?;
    }

    get_repo_status(repo_path)
}

/// Saves the GitHub token that syncing this folder uses; empty when signed out.
pub fn set_github_token(repo_path: &str, token: &str) -> Result<(), String> {
    open_repo(repo_path)?
        .config()
        .and_then(|mut config| config.set_str("noetic.token", token.trim()))
        .map_err(|e| format!("Failed to save the sign-in: {}", e))
}
