//! Notes kept apart from commits until their two versions are brought together, and the versions
//! replaced by automatic merges. Both are records on this device, in `.git/noetic`.

use std::collections::{BTreeMap};

use git2::{Repository};
use serde::{Deserialize, Serialize};

use super::repo::{head_id, head_text, note_name, read_disk, write_disk};
use crate::models::{ConflictFile};

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub(super) enum Waiting {
    /// Both devices changed the same lines: the user chooses a version.
    Conflict,
    /// The note was open: the update is brought in when the banner is tapped or the note is closed.
    Update,
}

/// A held note: the workspace's commits have the cloud version, while this device's version stays
/// on disk and is left out of commits until the two are brought together. Uploading it would
/// replace the other device's version unseen.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub(super) struct HeldNote {
    pub(super) waiting: Waiting,
    /// The version both started from (`None`: the note didn't exist).
    pub(super) base: Option<String>,
    /// This device's version, kept here while another workspace is open (`None`: deleted).
    #[serde(default)]
    pub(super) local: Option<String>,
}

pub(super) type Held = BTreeMap<String, HeldNote>;

/// This device's version of a note from before an automatic merge rewrote it.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub(super) struct MergedNote {
    /// `None`: the note didn't exist here.
    pub(super) before: Option<String>,
    /// What the merge wrote. Once the note is changed again, the merge can't be undone.
    pub(super) after: String,
}

type Merged = BTreeMap<String, MergedNote>;

/// Per-workspace records kept on this device only, inside `.git` so they never sync.
fn state_file(repo: &Repository, kind: &str, workspace: &str) -> std::path::PathBuf {
    repo.path().join("noetic").join(format!("{}-{}.json", kind, workspace))
}

fn load_state<T: serde::de::DeserializeOwned>(repo: &Repository, kind: &str, workspace: &str) -> BTreeMap<String, T> {
    std::fs::read(state_file(repo, kind, workspace))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn save_state<T: Serialize>(repo: &Repository, kind: &str, workspace: &str, value: &BTreeMap<String, T>) -> Result<(), String> {
    let file = state_file(repo, kind, workspace);
    if value.is_empty() {
        let _ = std::fs::remove_file(&file);
        return Ok(());
    }
    let failed = |e: std::io::Error| format!("Failed to keep track of held notes: {}", e);
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(failed)?;
    }
    let json = serde_json::to_vec_pretty(value).map_err(|e| format!("Failed to keep track of held notes: {}", e))?;
    let tmp = file.with_extension("tmp");
    std::fs::write(&tmp, json).map_err(failed)?;
    std::fs::rename(&tmp, &file).map_err(failed)
}

pub(super) fn load_held(repo: &Repository, workspace: &str) -> Held {
    load_state(repo, "held", workspace)
}

pub(super) fn save_held(repo: &Repository, workspace: &str, held: &Held) -> Result<(), String> {
    save_state(repo, "held", workspace, held)
}

pub(super) fn load_merged(repo: &Repository, workspace: &str) -> Merged {
    load_state(repo, "merged", workspace)
}

pub(super) fn save_merged(repo: &Repository, workspace: &str, merged: &Merged) -> Result<(), String> {
    save_state(repo, "merged", workspace, merged)
}

pub(super) fn conflict_waiting(repo: &Repository, workspace: &str) -> bool {
    !workspace.is_empty() && load_held(repo, workspace).values().any(|n| n.waiting == Waiting::Conflict)
}

pub(super) fn came_back(path: &str) -> String {
    format!("\"{}\" was deleted on one device and changed on another, so it was kept.", note_name(path))
}

/// The notes waiting for the user to choose a version, as the resolver shows them.
pub(super) fn conflict_files(repo: &Repository, workspace: &str) -> Vec<ConflictFile> {
    load_held(repo, workspace)
        .into_iter()
        .filter(|(_, note)| note.waiting == Waiting::Conflict)
        .map(|(path, note)| {
            let local = read_disk(repo, &path);
            let remote = head_text(repo, &path);
            ConflictFile {
                base_content: note.base.unwrap_or_default(),
                local_deleted: local.is_none(),
                remote_deleted: remote.is_none(),
                local_content: local.unwrap_or_default(),
                remote_content: remote.unwrap_or_default(),
                remote_id: head_id(repo, &path),
                path,
            }
        })
        .collect()
}

/// Brings a held update into the note on disk: what was typed meanwhile is merged with it. If
/// they changed the same lines, the note becomes a conflict for the user instead.
pub(super) fn release_update(repo: &Repository, workspace: &str, path: &str, held: &mut Held, notices: &mut Vec<String>) -> Result<(), String> {
    let Some(note) = held.get(path).cloned() else { return Ok(()) };
    let local = read_disk(repo, path);
    let remote = head_text(repo, path);
    let base = note.base.as_deref();
    let result: Option<Option<String>> = match (&local, &remote) {
        (None, None) => Some(None),
        // Deleted on the other device meanwhile: gone, unless it was changed here.
        (Some(l), None) if Some(l.as_str()) == base => Some(None),
        // Edits beat deletes, whichever side made them.
        (Some(_), None) | (None, Some(_)) => {
            notices.push(came_back(path));
            Some(local.clone().or_else(|| remote.clone()))
        }
        (Some(l), Some(r)) => crate::merge::merge_text(path, base.unwrap_or(""), l, r).map(Some),
    };
    match result {
        Some(text) => {
            write_disk(repo, path, text.as_deref())?;
            let typed_meanwhile = local.as_deref() != base;
            if let (true, Some(before), Some(after)) = (typed_meanwhile && text != remote, &local, &text) {
                let mut merged = load_merged(repo, workspace);
                merged.insert(path.to_string(), MergedNote { before: Some(before.clone()), after: after.clone() });
                save_merged(repo, workspace, &merged)?;
            }
            held.remove(path);
        }
        None => {
            if let Some(n) = held.get_mut(path) {
                n.waiting = Waiting::Conflict;
            }
        }
    }
    Ok(())
}

/// Lets go of held notes that no longer need waiting: updates to a note that isn't open any more,
/// and conflicts where both versions have become the same.
pub(super) fn settle_held(repo: &Repository, workspace: &str, open_note: Option<&str>, notices: &mut Vec<String>) -> Result<(), String> {
    let mut held = load_held(repo, workspace);
    let paths: Vec<(String, Waiting)> = held.iter().map(|(p, n)| (p.clone(), n.waiting)).collect();
    for (path, waiting) in paths {
        if read_disk(repo, &path) == head_text(repo, &path) {
            held.remove(&path);
        } else if waiting == Waiting::Update && Some(path.as_str()) != open_note {
            release_update(repo, workspace, &path, &mut held, notices)?;
        }
    }
    save_held(repo, workspace, &held)?;

    // A merge can only be undone while the note is as the merge left it.
    let mut merged = load_merged(repo, workspace);
    merged.retain(|path, m| read_disk(repo, path).as_deref() == Some(m.after.as_str()));
    save_merged(repo, workspace, &merged)
}
