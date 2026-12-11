//! Rough notes: quick captures kept in a local inbox inside the notes folder, one per workspace,
//! at `.noetic/inbox/<workspace>/<timestamp>.md`. The inbox never syncs: its folder is listed in
//! the clone's own `.git/info/exclude`, which is never committed and applies to every workspace.
//! Only the inbox is left out: `.noetic/format.json` sits next to it and does sync.
//!
//! The page writes, files and undoes rough notes (src/utils/roughNotes.ts). This side lists them
//! and, after a sync, deletes the filed ones whose changes have reached the cloud.

use std::path::{Path, PathBuf};
use serde::{Deserialize, Serialize};

/// Where the inboxes live, relative to the notes folder.
pub const INBOX_DIR: &str = ".noetic/inbox";
/// The line in `.git/info/exclude` that keeps every inbox out of git.
const EXCLUDE_LINE: &str = "/.noetic/inbox/";

/// One rough note as the page reads it.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct RoughNoteFile {
    /// Relative to the notes folder, with `/` separators.
    pub path: String,
    pub content: String,
    pub modified_ms: u64,
}

/// The inbox folder name for a workspace. Kept to plain characters so any workspace name is a
/// safe folder name; "" (no workspace yet, e.g. before signing in) has its own inbox.
/// Must match `inboxFolder` in src/utils/roughNotes.ts.
pub fn inbox_folder(workspace: &str) -> String {
    let cleaned: String = workspace
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' { c } else { '_' })
        .collect();
    let cleaned = cleaned.trim_matches('.').to_string();
    if cleaned.is_empty() {
        "_local".to_string()
    } else {
        cleaned
    }
}

pub fn inbox_dir(root: &Path, workspace: &str) -> PathBuf {
    root.join(INBOX_DIR).join(inbox_folder(workspace))
}

/// Lists the inbox in `.git/info/exclude`, so `git status` never shows it and nothing commits it.
/// Running it again changes nothing.
pub fn ensure_excluded(root: &Path) -> Result<(), String> {
    let git_dir = root.join(".git");
    if !git_dir.is_dir() {
        return Ok(());
    }
    let file = git_dir.join("info").join("exclude");
    let existing = std::fs::read_to_string(&file).unwrap_or_default();
    if existing.lines().any(|l| l.trim() == EXCLUDE_LINE) {
        return Ok(());
    }
    let failed = |e: std::io::Error| format!("Couldn't set up the rough notes inbox: {}", e);
    std::fs::create_dir_all(git_dir.join("info")).map_err(failed)?;
    let mut text = existing;
    if !text.is_empty() && !text.ends_with('\n') {
        text.push('\n');
    }
    text.push_str("# Noetic: rough notes stay on this device\n");
    text.push_str(EXCLUDE_LINE);
    text.push('\n');
    std::fs::write(&file, text).map_err(failed)
}

/// The rough notes of a workspace's inbox, oldest first (the file names are timestamps).
pub fn list(root: &Path, workspace: &str) -> Result<Vec<RoughNoteFile>, String> {
    ensure_excluded(root)?;
    let dir = inbox_dir(root, workspace);
    let mut notes = Vec::new();
    let Ok(entries) = std::fs::read_dir(&dir) else { return Ok(notes) };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("md") || !path.is_file() {
            continue;
        }
        let Ok(content) = std::fs::read_to_string(&path) else { continue };
        let modified_ms = entry
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let rel = path
            .strip_prefix(root)
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        notes.push(RoughNoteFile { path: rel, content, modified_ms });
    }
    notes.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(notes)
}

/// The `key: value` lines of a note's frontmatter, and where its body starts.
fn frontmatter(text: &str) -> Option<(Vec<(String, String)>, usize)> {
    let rest = text.strip_prefix("---\n").or_else(|| text.strip_prefix("---\r\n"))?;
    let mut offset = text.len() - rest.len();
    let mut fields = Vec::new();
    for line in rest.split_inclusive('\n') {
        offset += line.len();
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed == "---" {
            return Some((fields, offset));
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            fields.push((k.trim().to_string(), v.trim().to_string()));
        }
    }
    None
}

fn field<'a>(fields: &'a [(String, String)], key: &str) -> Option<&'a str> {
    fields.iter().find(|(k, _)| k == key).map(|(_, v)| v.as_str())
}

/// Rewrites a note with `key` set to `value` (`None` removes it), keeping the other fields in order.
fn with_field(text: &str, key: &str, value: Option<&str>) -> Option<String> {
    let (mut fields, body_start) = frontmatter(text)?;
    match (fields.iter().position(|(k, _)| k == key), value) {
        (Some(i), Some(v)) => fields[i].1 = v.to_string(),
        (Some(i), None) => {
            fields.remove(i);
        }
        (None, Some(v)) => fields.push((key.to_string(), v.to_string())),
        (None, None) => return Some(text.to_string()),
    }
    let mut out = String::from("---\n");
    for (k, v) in &fields {
        out.push_str(&format!("{}: {}\n", k, v));
    }
    out.push_str("---\n");
    out.push_str(&text[body_start..]);
    Some(out)
}

/// What a filed rough note is waiting for, as seen after a sync.
#[derive(Debug, PartialEq, Eq)]
pub enum FiledState {
    /// Every file it changed is in the cloud as it is here: the rough note can go.
    Uploaded,
    /// Something isn't uploaded yet, or is held as a conflict: check again after the next sync.
    Waiting,
    /// A file it changed was renamed or deleted before it was uploaded: keep it, and say so.
    Missing,
}

/// What happened to the inbox after a sync.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct CleanUp {
    pub deleted: usize,
    pub flagged: usize,
}

/// Goes through a workspace's filed rough notes after a sync. `check` says, for one file a rough
/// note changed, whether it is uploaded. Pending rough notes are never touched.
pub fn clean_up(root: &Path, workspace: &str, check: impl Fn(&str) -> FiledState) -> CleanUp {
    let mut result = CleanUp::default();
    let Ok(notes) = list(root, workspace) else { return result };
    for note in notes {
        let Some((fields, _)) = frontmatter(&note.content) else { continue };
        if field(&fields, "status") != Some("filed") {
            continue;
        }
        let changed: Vec<String> = field(&fields, "changed")
            .and_then(|v| serde_json::from_str(v).ok())
            .unwrap_or_default();
        let states: Vec<FiledState> = changed.iter().map(|p| check(p)).collect();
        let full = root.join(&note.path);
        let flag = if states.contains(&FiledState::Missing) { Some("missing") } else { None };
        if flag.is_none() && !changed.is_empty() && states.iter().all(|s| *s == FiledState::Uploaded) {
            if std::fs::remove_file(&full).is_ok() {
                result.deleted += 1;
            }
            continue;
        }
        if field(&fields, "flag") != flag {
            if let Some(text) = with_field(&note.content, "flag", flag) {
                let _ = std::fs::write(&full, text);
            }
        }
        if flag.is_some() {
            result.flagged += 1;
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("noetic-rough-{}-{}", name, std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join(".git")).unwrap();
        dir
    }

    #[test]
    fn workspace_names_become_safe_folder_names() {
        assert_eq!(inbox_folder("Personal"), "Personal");
        assert_eq!(inbox_folder("my work"), "my_work");
        assert_eq!(inbox_folder(""), "_local");
        assert_eq!(inbox_folder(".."), "_local");
        assert_eq!(inbox_folder("a/../b"), "a_.._b");
    }

    #[test]
    fn the_inbox_is_excluded_once() {
        let root = temp("exclude");
        std::fs::create_dir_all(root.join(".git/info")).unwrap();
        std::fs::write(root.join(".git/info/exclude"), "# git's own comment").unwrap();
        ensure_excluded(&root).unwrap();
        ensure_excluded(&root).unwrap();
        let text = std::fs::read_to_string(root.join(".git/info/exclude")).unwrap();
        assert!(text.starts_with("# git's own comment\n"));
        assert_eq!(text.matches(EXCLUDE_LINE).count(), 1);
    }

    #[test]
    fn frontmatter_fields_are_read_and_changed() {
        let text = "---\nstatus: filed\nchanged: [\"a.md\"]\n---\nbody\n";
        let (fields, start) = frontmatter(text).unwrap();
        assert_eq!(field(&fields, "status"), Some("filed"));
        assert_eq!(&text[start..], "body\n");
        let flagged = with_field(text, "flag", Some("missing")).unwrap();
        assert_eq!(flagged, "---\nstatus: filed\nchanged: [\"a.md\"]\nflag: missing\n---\nbody\n");
        assert_eq!(with_field(&flagged, "flag", None).unwrap(), text);
    }

    #[test]
    fn filed_notes_go_only_once_everything_they_changed_is_uploaded() {
        let root = temp("clean");
        let dir = inbox_dir(&root, "Personal");
        std::fs::create_dir_all(&dir).unwrap();
        let note = |status: &str, changed: &str| format!("---\nstatus: {}\nchanged: {}\n---\ntext\n", status, changed);
        std::fs::write(dir.join("1.md"), note("filed", "[\"up.md\"]")).unwrap();
        std::fs::write(dir.join("2.md"), note("filed", "[\"up.md\", \"later.md\"]")).unwrap();
        std::fs::write(dir.join("3.md"), note("filed", "[\"gone.md\"]")).unwrap();
        std::fs::write(dir.join("4.md"), note("pending", "[\"up.md\"]")).unwrap();
        let check = |p: &str| match p {
            "up.md" => FiledState::Uploaded,
            "gone.md" => FiledState::Missing,
            _ => FiledState::Waiting,
        };
        assert_eq!(clean_up(&root, "Personal", check), CleanUp { deleted: 1, flagged: 1 });
        assert!(!dir.join("1.md").exists());
        assert!(dir.join("2.md").exists());
        assert!(std::fs::read_to_string(dir.join("3.md")).unwrap().contains("flag: missing"));
        assert!(dir.join("4.md").exists());

        // The renamed file came back: the flag goes.
        clean_up(&root, "Personal", |_| FiledState::Waiting);
        assert!(!std::fs::read_to_string(dir.join("3.md")).unwrap().contains("flag:"));
    }
}
