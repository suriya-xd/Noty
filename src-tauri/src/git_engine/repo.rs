//! The notes repository on this device: the one-at-a-time queue, and reading and
//! writing notes.

use std::collections::{BTreeMap};
use std::path::Path;

use git2::{Repository};

/// The branch that every notes repository keeps empty. Workspaces are the other branches.
pub(super) const STORAGE_BRANCH: &str = "main";

/// Every operation that changes the repository runs one at a time. The queue is for the whole
/// process; only public entry points take it, because it can't be taken twice.
static QUEUE: std::sync::Mutex<()> = std::sync::Mutex::new(());

pub(super) fn enter_queue(repo_path: &str) -> std::sync::MutexGuard<'static, ()> {
    let guard = QUEUE.lock().unwrap_or_else(|e| e.into_inner());
    remove_stale_locks(&Path::new(repo_path).join(".git"));
    guard
}

/// Removes lock files left behind when the app was killed half-way; git refuses to work until they
/// are gone. Nothing here holds one for long, so only those over a minute old are taken as stale.
pub(super) fn remove_stale_locks(git_dir: &Path) {
    fn clean(path: &Path) {
        let stale = std::fs::metadata(path)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|age| age > std::time::Duration::from_secs(60));
        if stale {
            let _ = std::fs::remove_file(path);
        }
    }
    fn clean_refs(dir: &Path) {
        for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let path = entry.path();
            if entry.file_type().is_ok_and(|t| t.is_dir()) {
                clean_refs(&path);
            } else if path.extension().is_some_and(|e| e == "lock") {
                clean(&path);
            }
        }
    }
    for name in ["index.lock", "HEAD.lock", "config.lock", "packed-refs.lock"] {
        clean(&git_dir.join(name));
    }
    clean_refs(&git_dir.join("refs"));
}

pub(super) fn signature(repo: &Repository) -> git2::Signature<'static> {
    repo.signature()
        .unwrap_or_else(|_| git2::Signature::now("Noetic User", "notes@noetic.local").unwrap())
}

/// A note's name as the user sees it.
pub(super) fn note_name(path: &str) -> &str {
    let name = path.rsplit('/').next().unwrap_or(path);
    name.strip_suffix(".md").unwrap_or(name)
}

pub(super) fn disk_path(repo: &Repository, path: &str) -> Result<std::path::PathBuf, String> {
    let root = repo.workdir().ok_or("The notes folder can't be found.")?;
    crate::fs_engine::resolve_in_vault(root, path)
}

/// A note's text on disk; `None` when it is missing or isn't text.
pub(super) fn read_disk(repo: &Repository, path: &str) -> Option<String> {
    disk_path(repo, path).ok().and_then(|p| std::fs::read_to_string(p).ok())
}

/// Writes a note, or deletes it for `None`.
pub(super) fn write_disk(repo: &Repository, path: &str, text: Option<&str>) -> Result<(), String> {
    let full = disk_path(repo, path)?;
    let failed = |e: std::io::Error| format!("Failed to update {}: {}", note_name(path), e);
    match text {
        Some(text) => {
            if let Some(dir) = full.parent() {
                std::fs::create_dir_all(dir).map_err(failed)?;
            }
            std::fs::write(&full, text).map_err(failed)
        }
        None if full.exists() => std::fs::remove_file(&full).map_err(failed),
        None => Ok(()),
    }
}

pub(super) fn head_entry(repo: &Repository, path: &str) -> Option<(git2::Oid, i32)> {
    let tree = repo.head().ok()?.peel_to_tree().ok()?;
    let entry = tree.get_path(Path::new(path)).ok()?;
    Some((entry.id(), entry.filemode()))
}

/// The committed (cloud) version of a note; `None` when there is none or it isn't text.
pub(super) fn head_text(repo: &Repository, path: &str) -> Option<String> {
    let (oid, _) = head_entry(repo, path)?;
    file_text(repo, Some(&(oid, 0)))
}

/// Identifies the committed version shown in the resolver; empty when there is none.
pub(super) fn head_id(repo: &Repository, path: &str) -> String {
    head_entry(repo, path).map(|(oid, _)| oid.to_string()).unwrap_or_default()
}

pub(super) type TreeFiles = BTreeMap<String, (git2::Oid, i32)>;

pub(super) fn tree_files(repo: &Repository, commit: Option<git2::Oid>) -> Result<TreeFiles, String> {
    let mut files = TreeFiles::new();
    let Some(oid) = commit else { return Ok(files) };
    let tree = repo
        .find_commit(oid)
        .and_then(|c| c.tree())
        .map_err(|e| format!("Failed to read saved notes: {}", e))?;
    let mut unreadable = false;
    tree.walk(git2::TreeWalkMode::PreOrder, |dir, entry| {
        if entry.kind() != Some(git2::ObjectType::Tree) {
            match entry.name() {
                Some(name) => {
                    files.insert(format!("{}{}", dir, name), (entry.id(), entry.filemode()));
                }
                None => unreadable = true,
            }
        }
        git2::TreeWalkResult::Ok
    })
    .map_err(|e| format!("Failed to read saved notes: {}", e))?;
    // Going on without it would look like the file had been deleted.
    if unreadable {
        return Err("A file has a name that can't be read, so nothing was synced.".to_string());
    }
    Ok(files)
}

/// The text of a file; empty when it doesn't exist, `None` when it isn't text.
pub(super) fn file_text(repo: &Repository, file: Option<&(git2::Oid, i32)>) -> Option<String> {
    match file {
        None => Some(String::new()),
        Some((oid, _)) => {
            let blob = repo.find_blob(*oid).ok()?;
            std::str::from_utf8(blob.content()).ok().map(str::to_string)
        }
    }
}

pub(super) fn index_entry(path: &str, oid: git2::Oid, mode: i32) -> git2::IndexEntry {
    git2::IndexEntry {
        ctime: git2::IndexTime::new(0, 0),
        mtime: git2::IndexTime::new(0, 0),
        dev: 0,
        ino: 0,
        mode: mode as u32,
        uid: 0,
        gid: 0,
        file_size: 0,
        id: oid,
        flags: 0,
        flags_extended: 0,
        path: path.as_bytes().to_vec(),
    }
}

fn get_current_branch_name(repo: &Repository) -> Option<String> {
    let head = repo.head().ok()?;
    if head.is_branch() {
        head.shorthand().map(|s| s.to_string())
    } else {
        None
    }
}

/// The workspace that is open: the checked-out branch, unless there are no saves on it yet or it
/// is the storage branch that is kept empty.
pub(super) fn current_workspace(repo: &Repository) -> Option<String> {
    get_current_branch_name(repo).filter(|b| b != STORAGE_BRANCH)
}

pub(super) fn open_repo(repo_path: &str) -> Result<Repository, String> {
    Repository::open(repo_path).map_err(|e| format!("Failed to open the notes folder: {}", e))
}

pub(super) fn require_workspace(repo: &Repository) -> Result<String, String> {
    current_workspace(repo).ok_or_else(|| "Choose or create a workspace first.".to_string())
}
