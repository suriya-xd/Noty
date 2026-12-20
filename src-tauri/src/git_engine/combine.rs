//! Combining this device's notes with the cloud copy.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use git2::{Repository};

use super::commit::{FORMAT_PATH, check_format};
use super::held::{Held, HeldNote, MergedNote, Waiting, came_back, load_held, load_merged, save_held, save_merged};
use super::remote::cloud_commit;
use super::repo::{TreeFiles, disk_path, file_text, index_entry, signature, tree_files};

/// What bringing in the cloud copy did.
#[derive(Default)]
pub(super) struct Integration {
    pub(super) changed: bool,
    pub(super) notices: Vec<String>,
}

pub(super) fn integrate_remote(repo: &Repository, workspace: &str, open_note: Option<&str>) -> Result<Integration, String> {
    let Some(remote) = cloud_commit(repo, workspace) else {
        return Ok(Integration::default());
    };
    check_format(repo, Some(remote))?;
    integrate_commit(repo, workspace, remote, open_note)
}

/// A free name for the other device's copy of a file that can't be compared as text.
fn other_device_name(path: &str, taken: impl Fn(&str) -> bool) -> String {
    let name_start = path.rfind('/').map_or(0, |i| i + 1);
    let dot = path[name_start..].rfind('.').filter(|i| *i > 0).map_or(path.len(), |i| name_start + i);
    let (stem, ext) = path.split_at(dot);
    let mut n = 1;
    loop {
        let suffix = if n == 1 { String::new() } else { format!(" {}", n) };
        let candidate = format!("{} (other device{}){}", stem, suffix, ext);
        if !taken(&candidate) {
            return candidate;
        }
        n += 1;
    }
}

/// Files moved to a new name between two commits, found by similarity.
fn renamed(repo: &Repository, from: Option<git2::Oid>, to: git2::Oid) -> Vec<(String, String)> {
    let tree = |oid: git2::Oid| repo.find_commit(oid).and_then(|c| c.tree()).ok();
    let (Some(a), Some(b)) = (from.and_then(tree), tree(to)) else { return vec![] };
    let Ok(mut diff) = repo.diff_tree_to_tree(Some(&a), Some(&b), None) else { return vec![] };
    let mut opts = git2::DiffFindOptions::new();
    opts.renames(true);
    if diff.find_similar(Some(&mut opts)).is_err() {
        return vec![];
    }
    let name = |f: git2::DiffFile| f.path().map(|p| p.to_string_lossy().replace('\\', "/"));
    diff.deltas()
        .filter(|d| d.status() == git2::Delta::Renamed)
        .filter_map(|d| Some((name(d.old_file())?, name(d.new_file())?)))
        .collect()
}

type File = Option<(git2::Oid, i32)>;

/// A note renamed on one device and edited on the other: the edit follows it to the new name,
/// instead of the old name coming back with the edit.
#[allow(clippy::too_many_arguments)]
fn follow_renames(
    repo: &Repository,
    base: Option<git2::Oid>,
    (ours, theirs): (git2::Oid, git2::Oid),
    base_files: &TreeFiles,
    our_files: &TreeFiles,
    their_files: &TreeFiles,
    sides: &mut BTreeMap<String, [File; 3]>,
) {
    for (old, new) in renamed(repo, base, ours) {
        let (b, t) = (base_files.get(&old).copied(), their_files.get(&old).copied());
        if t.is_some() && t != b && !their_files.contains_key(&new) {
            sides.insert(new.clone(), [b, our_files.get(&new).copied(), t]);
            sides.insert(old, [b, None, None]);
        }
    }
    for (old, new) in renamed(repo, base, theirs) {
        let (b, o) = (base_files.get(&old).copied(), our_files.get(&old).copied());
        if o.is_some() && o != b && !our_files.contains_key(&new) {
            sides.insert(new.clone(), [b, o, their_files.get(&new).copied()]);
            sides.insert(old, [b, None, None]);
        }
    }
}

/// Brings `theirs` into the workspace. The caller has committed this device's edits.
/// - A file changed on one side takes that side.
/// - A text file changed on both is merged (by line, or by card for a canvas). Where both changed
///   the same part, the note is held: the commit takes the cloud version and this device's stays
///   on disk until the user chooses.
/// - Deleted on one side and changed on the other: the changed version is kept.
/// - Other files changed on both: both copies are kept.
/// - `open_note`, if it would change on disk, is held for the banner instead.
///
/// The result is a merge commit (or a plain fast-forward), so commits made here are always kept.
fn integrate_commit(repo: &Repository, workspace: &str, theirs: git2::Oid, open_note: Option<&str>) -> Result<Integration, String> {
    let failed = |e: git2::Error| format!("Failed to combine your notes: {}", e.message());
    let ours = repo.head().ok().and_then(|h| h.target()).ok_or("This workspace has no notes yet.")?;
    let base = repo.merge_base(ours, theirs).ok();
    let mut result = Integration::default();
    if base == Some(theirs) {
        return Ok(result);
    }
    let held_before = load_held(repo, workspace);
    let mut held = held_before.clone();
    let mut merged_notes = load_merged(repo, workspace);
    let our_files = tree_files(repo, Some(ours))?;

    let target = if base == Some(ours) {
        theirs
    } else {
        let base_files = tree_files(repo, base)?;
        let their_files = tree_files(repo, Some(theirs))?;
        let mut sides: BTreeMap<String, [File; 3]> = our_files
            .keys()
            .chain(their_files.keys())
            .map(|p| (p.clone(), [base_files.get(p).copied(), our_files.get(p).copied(), their_files.get(p).copied()]))
            .collect();
        follow_renames(repo, base, (ours, theirs), &base_files, &our_files, &their_files, &mut sides);

        let mut merged = TreeFiles::new();
        let mut extra_copies: Vec<(String, (git2::Oid, i32))> = Vec::new();
        for (path, [b, o, t]) in &sides {
            let picked = if o == t || t == b {
                *o
            } else if o == b {
                *t
            } else if path == FORMAT_PATH {
                // Never a question for the user. A newer one than this build's was refused already.
                t.or(*o)
            } else if o.is_none() || t.is_none() {
                result.notices.push(came_back(path));
                o.or(*t)
            } else if let (Some(base_text), Some(local), Some(remote)) =
                (file_text(repo, b.as_ref()), file_text(repo, o.as_ref()), file_text(repo, t.as_ref()))
            {
                match crate::merge::merge_text(path, &base_text, &local, &remote) {
                    Some(text) => {
                        if Some(path.as_str()) != open_note {
                            merged_notes.insert(path.clone(), MergedNote { before: Some(local), after: text.clone() });
                        }
                        let mode = o.map_or(0o100644, |f| f.1);
                        Some((repo.blob(text.as_bytes()).map_err(failed)?, mode))
                    }
                    None => {
                        held.insert(path.clone(), HeldNote { waiting: Waiting::Conflict, base: b.map(|_| base_text), local: None });
                        *t
                    }
                }
            } else {
                // An image or similar: there is no text to compare, so both copies are kept.
                if let Some(t) = t {
                    extra_copies.push((path.clone(), *t));
                }
                *o
            };
            if let Some(file) = picked {
                merged.insert(path.clone(), file);
            }
        }
        for (path, file) in extra_copies {
            let name = other_device_name(&path, |n| merged.contains_key(n));
            merged.insert(name, file);
        }

        // A file on one device and a folder of the same name on the other can't both exist.
        for path in merged.keys() {
            for (i, _) in path.match_indices('/') {
                if merged.contains_key(&path[..i]) {
                    return Err(format!(
                        "\"{}\" is a file on one device and a folder on the other. Rename it, then sync again.",
                        &path[..i]
                    ));
                }
            }
        }

        let mut index = git2::Index::new().map_err(failed)?;
        for (path, (oid, mode)) in &merged {
            index.add(&index_entry(path, *oid, *mode)).map_err(failed)?;
        }
        let tree = index.write_tree_to(repo).and_then(|oid| repo.find_tree(oid)).map_err(failed)?;
        let our_commit = repo.find_commit(ours).map_err(failed)?;
        let their_commit = repo.find_commit(theirs).map_err(failed)?;
        let sig = signature(repo);
        repo.commit(None, &sig, &sig, "Combined changes from your devices", &tree, &[&our_commit, &their_commit])
            .map_err(failed)?
    };

    // The open note isn't changed under the user's hands: the update waits for the banner.
    if let Some(note) = open_note.filter(|n| !held.contains_key(*n)) {
        let after = tree_files(repo, Some(target))?.get(note).copied();
        let before = our_files.get(note).copied();
        if before.is_some() && after.is_some() && before != after {
            if let Some(text) = file_text(repo, before.as_ref()) {
                held.insert(note.to_string(), HeldNote { waiting: Waiting::Update, base: Some(text), local: None });
                merged_notes.remove(note);
            }
        }
    }

    // Recorded first, so a held note is never taken for an ordinary edit and uploaded.
    save_held(repo, workspace, &held)?;
    if let Err(e) = advance_to(repo, workspace, target, &held) {
        let _ = save_held(repo, workspace, &held_before);
        return Err(e);
    }
    save_merged(repo, workspace, &merged_notes)?;
    result.changed = true;
    Ok(result)
}

/// Updates the folder and the workspace to a commit that contains everything already committed
/// here. Only files that differ are written, and held notes are left as they are on disk. Never
/// forced: if a file was edited since the last commit nothing is written at all.
fn advance_to(repo: &Repository, workspace: &str, target: git2::Oid, held: &Held) -> Result<(), String> {
    let head = repo.head().ok().and_then(|h| h.target());
    let (old_files, new_files) = (tree_files(repo, head)?, tree_files(repo, Some(target))?);
    let paths: BTreeSet<&String> = old_files
        .keys()
        .chain(new_files.keys())
        .filter(|p| old_files.get(*p) != new_files.get(*p) && !held.contains_key(*p))
        .collect();

    // `worthSaying` (syncStatus.ts) knows this one by its words.
    let edited = || "A note was being edited while syncing, so nothing was changed. Try again.".to_string();
    for path in &paths {
        let clean = match repo.status_file(Path::new(path.as_str())) {
            Ok(s) => s.is_empty(),
            Err(e) => e.code() == git2::ErrorCode::NotFound,
        };
        if !clean {
            return Err(edited());
        }
    }

    let root = repo.workdir().ok_or("The notes folder can't be found.")?.to_path_buf();
    let failed = |e: String| format!("Failed to update your notes: {}", e);
    let mut index = repo.index().map_err(|e| failed(e.to_string()))?;
    for path in &paths {
        let full = disk_path(repo, path)?;
        match new_files.get(*path) {
            Some((oid, _)) => {
                let blob = repo.find_blob(*oid).map_err(|e| failed(e.to_string()))?;
                if let Some(dir) = full.parent() {
                    std::fs::create_dir_all(dir).map_err(|e| failed(e.to_string()))?;
                }
                std::fs::write(&full, blob.content()).map_err(|e| failed(e.to_string()))?;
                index.add_path(Path::new(path.as_str())).map_err(|e| failed(e.to_string()))?;
            }
            None => {
                if full.exists() {
                    std::fs::remove_file(&full).map_err(|e| failed(e.to_string()))?;
                }
                let _ = index.remove_path(Path::new(path.as_str()));
                // Like git, a folder left empty goes too.
                let mut dir = full.parent();
                while let Some(d) = dir.filter(|d| *d != root.as_path()) {
                    if std::fs::remove_dir(d).is_err() {
                        break;
                    }
                    dir = d.parent();
                }
            }
        }
    }
    index.write().map_err(|e| failed(e.to_string()))?;

    let ref_name = format!("refs/heads/{}", workspace);
    repo.reference(&ref_name, target, true, "Noetic: synced")
        .map_err(|e| format!("Failed to update branch reference: {}", e))?;
    repo.set_head(&ref_name)
        .map_err(|e| format!("Failed to set HEAD: {}", e))
}
