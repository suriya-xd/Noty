use std::path::{Path, PathBuf};

use git2::{IndexAddOption, Repository};

use super::combine::integrate_remote;
use super::commit::*;
use super::remote::*;
use super::repo::*;
use super::sync::*;
use super::workspaces::*;
use super::*;
use crate::fs_engine::init_or_open_vault;
use crate::models::{ConflictResolution, RepoStatusPayload};

/// Two devices opened on the same workspace, with a bare repository standing in for the cloud.
struct Devices {
    mac: PathBuf,
    phone: PathBuf,
}

fn write(dir: &Path, name: &str, text: &str) {
    std::fs::write(dir.join(name), text).unwrap();
}

fn read(dir: &Path, name: &str) -> String {
    std::fs::read_to_string(dir.join(name)).unwrap()
}

fn path(dir: &Path) -> &str {
    dir.to_str().unwrap()
}

fn devices(name: &str) -> Devices {
    let root = std::env::temp_dir().join(format!("noetic-sync-{}-{}", name, std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let cloud = root.join("cloud.git");
    Repository::init_bare(&cloud).unwrap();
    let (mac, phone) = (root.join("mac"), root.join("phone"));
    init_or_open_vault(Some(path(&mac).to_string())).unwrap();
    connect_vault(path(&mac), path(&cloud), None, None, None).unwrap();
    create_workspace(path(&mac), "Personal").unwrap();
    write(&mac, "a.md", "a\n");
    write(&mac, "b.md", "b\n");
    sync_now(path(&mac), None).unwrap();
    init_or_open_vault(Some(path(&phone).to_string())).unwrap();
    connect_vault(path(&phone), path(&cloud), None, None, None).unwrap();
    switch_workspace(path(&phone), "Personal").unwrap();
    assert_eq!(read(&phone, "b.md"), "b\n");
    Devices { mac, phone }
}

/// Edits waiting here, saves waiting in the cloud, and saves not uploaded.
fn counts(s: &RepoStatusPayload) -> (usize, usize, usize) {
    (s.dirty_count, s.behind_count, s.ahead_count)
}

#[test]
fn different_notes_changed_on_two_devices_are_both_kept() {
    let d = devices("different");
    write(&d.mac, "a.md", "a from mac\n");
    sync_now(path(&d.mac), None).unwrap();

    // The phone hasn't checked the cloud since, so it doesn't know it is behind.
    write(&d.phone, "b.md", "b from phone\n");
    let _ = sync_now(path(&d.phone), None);
    let _ = sync_now(path(&d.phone), None).unwrap();
    assert_eq!(read(&d.phone, "a.md"), "a from mac\n");
    assert_eq!(read(&d.phone, "b.md"), "b from phone\n");
}

/// The same line of a note edited on both devices. The phone syncs second: its version is
/// held on disk, the rest syncs, and the cloud keeps the Mac's version until a choice is made.
fn conflicted(name: &str) -> Devices {
    let d = devices(name);
    write(&d.mac, "a.md", "a from mac\n");
    write(&d.mac, "b.md", "b from mac\n");
    sync_now(path(&d.mac), None).unwrap();
    write(&d.phone, "a.md", "a from phone\n");
    write(&d.phone, "c.md", "c from phone\n");
    let result = sync_now(path(&d.phone), None).unwrap();
    assert!(result.success);
    assert_eq!(result.conflicts.len(), 1);
    let c = &result.conflicts[0];
    assert_eq!(
        (c.base_content.as_str(), c.local_content.as_str(), c.remote_content.as_str()),
        ("a\n", "a from phone\n", "a from mac\n")
    );
    assert_eq!(read(&d.phone, "a.md"), "a from phone\n");
    assert_eq!(read(&d.phone, "b.md"), "b from mac\n");
    let status = get_repo_status(path(&d.phone)).unwrap();
    assert!(status.has_conflict);
    assert_eq!(counts(&status), (0, 0, 0));
    assert!(status.files.iter().any(|f| f.path == "a.md" && f.conflict && !f.not_uploaded));
    sync_now(path(&d.mac), None).unwrap();
    assert_eq!(read(&d.mac, "a.md"), "a from mac\n");
    assert_eq!(read(&d.mac, "c.md"), "c from phone\n");
    d
}

fn choose(note: &str, kind: &str, text: Option<&str>) -> Vec<ConflictResolution> {
    vec![ConflictResolution {
        path: note.into(),
        resolution_type: kind.into(),
        custom_content: text.map(Into::into),
        remote_id: None,
    }]
}

#[test]
fn edits_to_different_lines_of_a_note_are_merged_and_can_be_undone() {
    let d = devices("lines");
    write(&d.mac, "a.md", "one\ntwo\nthree\n");
    sync_now(path(&d.mac), None).unwrap();
    sync_now(path(&d.phone), None).unwrap();
    write(&d.mac, "a.md", "ONE\ntwo\nthree\n");
    sync_now(path(&d.mac), None).unwrap();
    write(&d.phone, "a.md", "one\ntwo\nTHREE\n");
    let result = sync_now(path(&d.phone), None).unwrap();
    assert!(result.conflicts.is_empty());
    assert_eq!(read(&d.phone, "a.md"), "ONE\ntwo\nTHREE\n");
    sync_now(path(&d.mac), None).unwrap();
    assert_eq!(read(&d.mac, "a.md"), "ONE\ntwo\nTHREE\n");

    let merged = |dir: &Path| get_repo_status(path(dir)).unwrap().files.iter().any(|f| f.path == "a.md" && f.merged);
    assert!(merged(&d.phone) && !merged(&d.mac));
    settle_merge(path(&d.phone), "a.md", true).unwrap();
    assert_eq!(read(&d.phone, "a.md"), "one\ntwo\nTHREE\n");
    assert!(!merged(&d.phone));
}

#[test]
fn a_held_note_is_left_out_until_a_version_is_chosen() {
    let d = conflicted("held");
    write(&d.phone, "a.md", "a from phone, more\n");
    write(&d.phone, "b.md", "b from phone\n");
    assert!(sync_now(path(&d.phone), None).unwrap().success);
    sync_now(path(&d.mac), None).unwrap();
    assert_eq!(read(&d.mac, "a.md"), "a from mac\n");
    assert_eq!(read(&d.mac, "b.md"), "b from phone\n");
    assert_eq!(get_conflicts(path(&d.phone)).unwrap()[0].local_content, "a from phone, more\n");
}

#[test]
fn the_chosen_version_is_kept() {
    for (kind, text, expected) in [
        ("local", None, "a from phone\n"),
        ("remote", None, "a from mac\n"),
        ("custom", Some("both\n"), "both\n"),
    ] {
        let d = conflicted(&format!("choose-{}", kind));
        resolve_conflicts(path(&d.phone), choose("a.md", kind, text)).unwrap();
        assert_eq!(read(&d.phone, "a.md"), expected);
        assert!(!get_repo_status(path(&d.phone)).unwrap().has_conflict);
        assert!(sync_now(path(&d.phone), None).unwrap().success);
        sync_now(path(&d.mac), None).unwrap();
        assert_eq!(read(&d.mac, "a.md"), expected);
    }
}

#[test]
fn closing_the_resolver_loses_nothing() {
    let d = conflicted("cancel");
    assert_eq!(sync_now(path(&d.phone), None).unwrap().conflicts.len(), 1);
    resolve_conflicts(path(&d.phone), vec![]).unwrap();
    assert_eq!(read(&d.phone, "a.md"), "a from phone\n");
    assert!(get_repo_status(path(&d.phone)).unwrap().has_conflict);
}

#[test]
fn a_newer_update_than_the_one_shown_is_not_resolved_unseen() {
    let d = conflicted("newer");
    let shown = get_conflicts(path(&d.phone)).unwrap()[0].remote_id.clone();
    write(&d.mac, "a.md", "a from mac again\n");
    sync_now(path(&d.mac), None).unwrap();
    sync_now(path(&d.phone), None).unwrap();
    let mut res = choose("a.md", "local", None);
    res[0].remote_id = Some(shown);
    assert!(resolve_conflicts(path(&d.phone), res).unwrap_err().contains("changed again"));
    let now = &get_conflicts(path(&d.phone)).unwrap()[0];
    assert_eq!((now.local_content.as_str(), now.remote_content.as_str()), ("a from phone\n", "a from mac again\n"));
}

#[test]
fn a_note_deleted_on_one_device_and_edited_on_the_other_is_kept() {
    let d = devices("delete");
    write(&d.mac, "a.md", "a from mac\n");
    std::fs::remove_file(d.mac.join("b.md")).unwrap();
    sync_now(path(&d.mac), None).unwrap();
    std::fs::remove_file(d.phone.join("a.md")).unwrap();
    write(&d.phone, "b.md", "b from phone\n");
    let result = sync_now(path(&d.phone), None).unwrap();
    assert_eq!(result.notices.len(), 2);
    assert_eq!(read(&d.phone, "a.md"), "a from mac\n");
    sync_now(path(&d.mac), None).unwrap();
    assert_eq!(read(&d.mac, "b.md"), "b from phone\n");
}

#[test]
fn an_edit_follows_a_rename_made_on_the_other_device() {
    let d = devices("rename");
    write(&d.mac, "a.md", "a longer note\nwith a few lines\nso it can be recognised\n");
    sync_now(path(&d.mac), None).unwrap();
    sync_now(path(&d.phone), None).unwrap();
    std::fs::rename(d.mac.join("a.md"), d.mac.join("renamed.md")).unwrap();
    sync_now(path(&d.mac), None).unwrap();
    write(&d.phone, "a.md", "a longer note\nwith a few lines\nso it can be recognised\nand an edit\n");
    sync_now(path(&d.phone), None).unwrap();
    assert!(!d.phone.join("a.md").exists());
    assert!(read(&d.phone, "renamed.md").ends_with("and an edit\n"));
}

#[test]
fn canvas_cards_changed_on_two_devices_are_merged() {
    let d = devices("canvas");
    let board = |a: &str, b: &str| format!("{{\"nodes\":[{{\"id\":\"a\",\"text\":\"{}\"}},{{\"id\":\"b\",\"text\":\"{}\"}}],\"edges\":[]}}", a, b);
    write(&d.mac, "board.canvas", &board("a", "b"));
    sync_now(path(&d.mac), None).unwrap();
    sync_now(path(&d.phone), None).unwrap();
    write(&d.mac, "board.canvas", &board("a mac", "b"));
    sync_now(path(&d.mac), None).unwrap();
    write(&d.phone, "board.canvas", &board("a", "b phone"));
    assert!(sync_now(path(&d.phone), None).unwrap().conflicts.is_empty());
    let merged: serde_json::Value = serde_json::from_str(&read(&d.phone, "board.canvas")).unwrap();
    assert_eq!((merged["nodes"][0]["text"].as_str(), merged["nodes"][1]["text"].as_str()), (Some("a mac"), Some("b phone")));
}

#[test]
fn an_update_to_the_open_note_waits_for_the_banner() {
    let d = devices("banner");
    write(&d.mac, "a.md", "a\nmac\n");
    write(&d.mac, "b.md", "b from mac\n");
    sync_now(path(&d.mac), None).unwrap();
    sync_now(path(&d.phone), Some("a.md")).unwrap();
    assert_eq!(read(&d.phone, "a.md"), "a\n");
    assert_eq!(read(&d.phone, "b.md"), "b from mac\n");
    let waiting = |dir: &Path| get_repo_status(path(dir)).unwrap().files.iter().any(|f| f.path == "a.md" && f.update_waiting);
    assert!(waiting(&d.phone));

    // Typed meanwhile: kept on this device, then merged with the update.
    write(&d.phone, "a.md", "phone\na\n");
    sync_now(path(&d.phone), Some("a.md")).unwrap();
    sync_now(path(&d.mac), None).unwrap();
    assert_eq!(read(&d.mac, "a.md"), "a\nmac\n");
    assert!(apply_update(path(&d.phone), "a.md").unwrap().success);
    assert_eq!(read(&d.phone, "a.md"), "phone\na\nmac\n");
    assert!(!waiting(&d.phone));
    sync_now(path(&d.phone), None).unwrap();
    sync_now(path(&d.mac), None).unwrap();
    assert_eq!(read(&d.mac, "a.md"), "phone\na\nmac\n");
}

#[test]
fn closing_the_note_brings_in_its_update() {
    let d = devices("closed");
    write(&d.mac, "a.md", "a from mac\n");
    sync_now(path(&d.mac), None).unwrap();
    sync_now(path(&d.phone), Some("a.md")).unwrap();
    assert_eq!(read(&d.phone, "a.md"), "a\n");
    sync_now(path(&d.phone), Some("b.md")).unwrap();
    assert_eq!(read(&d.phone, "a.md"), "a from mac\n");
    assert_eq!(counts(&get_repo_status(path(&d.phone)).unwrap()), (0, 0, 0));
}

#[test]
fn held_notes_survive_a_workspace_switch() {
    let d = conflicted("held-switch");
    create_workspace(path(&d.phone), "Work").unwrap();
    assert!(!d.phone.join("a.md").exists());
    switch_workspace(path(&d.phone), "Personal").unwrap();
    assert_eq!(read(&d.phone, "a.md"), "a from phone\n");
    assert!(get_repo_status(path(&d.phone)).unwrap().has_conflict);
}

#[test]
fn images_changed_on_both_devices_are_both_kept() {
    let d = devices("images");
    std::fs::write(d.mac.join("p.png"), [0xff, 1]).unwrap();
    sync_now(path(&d.mac), None).unwrap();
    std::fs::write(d.phone.join("p.png"), [0xff, 2]).unwrap();
    assert!(sync_now(path(&d.phone), None).unwrap().success);
    assert_eq!(std::fs::read(d.phone.join("p.png")).unwrap(), [0xff, 2]);
    assert_eq!(std::fs::read(d.phone.join("p (other device).png")).unwrap(), [0xff, 1]);
}

#[test]
fn an_edit_made_while_syncing_is_not_overwritten() {
    let d = devices("race");
    write(&d.mac, "a.md", "a from mac\n");
    sync_now(path(&d.mac), None).unwrap();
    let phone = Repository::open(&d.phone).unwrap();
    fetch_origin(&phone).unwrap();
    write(&d.phone, "a.md", "typed just now\n");
    assert!(integrate_remote(&phone, "Personal", None).is_err());
    assert_eq!(read(&d.phone, "a.md"), "typed just now\n");
}

#[test]
fn switching_workspace_saves_into_the_one_being_left() {
    let d = devices("switch");
    create_workspace(path(&d.mac), "Work").unwrap();
    write(&d.mac, "w.md", "work\n");
    switch_workspace(path(&d.mac), "Personal").unwrap();
    assert!(!d.mac.join("w.md").exists());
    write(&d.mac, "a.md", "a from mac\n");
    switch_workspace(path(&d.mac), "Work").unwrap();
    assert_eq!(read(&d.mac, "w.md"), "work\n");
    assert!(!d.mac.join("a.md").exists());

    // The phone has edits and knows updates are waiting: it can still switch, and back.
    write(&d.phone, "b.md", "b from phone\n");
    list_workspaces(path(&d.phone), true).unwrap();
    assert_eq!(counts(&get_repo_status(path(&d.phone)).unwrap()), (1, 1, 0));
    switch_workspace(path(&d.phone), "Work").unwrap();
    assert_eq!(read(&d.phone, "w.md"), "work\n");
    let back = switch_workspace(path(&d.phone), "Personal").unwrap();
    assert_eq!((back.dirty_count, back.ahead_count), (0, 1));
    assert!(sync_now(path(&d.phone), None).unwrap().success);
    assert_eq!(read(&d.phone, "a.md"), "a from mac\n");
    assert_eq!(read(&d.phone, "b.md"), "b from phone\n");
}

#[test]
fn notes_stay_marked_until_they_are_uploaded() {
    let d = devices("marks");
    let marked = || -> Vec<String> {
        let files = get_repo_status(path(&d.phone)).unwrap().files;
        files.into_iter().filter(|f| f.not_uploaded).map(|f| f.path).collect()
    };
    write(&d.phone, "b.md", "edited\n");
    assert_eq!(marked(), ["b.md"]);
    commit_all(&Repository::open(&d.phone).unwrap(), "offline").unwrap();
    assert_eq!(marked(), ["b.md"]);
    sync_now(path(&d.phone), None).unwrap();
    assert!(marked().is_empty());
}

#[test]
fn syncing_with_nothing_new_makes_no_commits() {
    let d = devices("idle");
    let head = || Repository::open(&d.mac).unwrap().head().unwrap().target();
    let before = head();
    sync_now(path(&d.mac), None).unwrap();
    assert_eq!(head(), before);
}

#[test]
fn offline_edits_are_committed_and_uploaded_later() {
    let d = devices("later");
    let cloud = d.mac.parent().unwrap().join("cloud.git");
    let away = d.mac.parent().unwrap().join("away.git");
    std::fs::rename(&cloud, &away).unwrap();
    write(&d.phone, "b.md", "offline\n");
    assert!(sync_now(path(&d.phone), None).is_err());
    assert_eq!(counts(&get_repo_status(path(&d.phone)).unwrap()), (0, 0, 1));
    std::fs::rename(&away, &cloud).unwrap();
    sync_now(path(&d.phone), None).unwrap();
    sync_now(path(&d.mac), None).unwrap();
    assert_eq!(read(&d.mac, "b.md"), "offline\n");
}

#[test]
fn commits_waiting_in_other_workspaces_are_uploaded_too() {
    let d = devices("others");
    let cloud = d.mac.parent().unwrap().join("cloud.git");
    let away = d.mac.parent().unwrap().join("away.git");
    create_workspace(path(&d.mac), "Work").unwrap();
    std::fs::rename(&cloud, &away).unwrap();
    write(&d.mac, "w.md", "written offline\n");
    switch_workspace(path(&d.mac), "Personal").unwrap();
    assert_eq!(get_repo_status(path(&d.mac)).unwrap().other_workspaces_not_uploaded, ["Work"]);
    std::fs::rename(&away, &cloud).unwrap();
    sync_now(path(&d.mac), None).unwrap();
    assert!(get_repo_status(path(&d.mac)).unwrap().other_workspaces_not_uploaded.is_empty());
    list_workspaces(path(&d.phone), true).unwrap();
    switch_workspace(path(&d.phone), "Work").unwrap();
    assert_eq!(read(&d.phone, "w.md"), "written offline\n");
}

#[test]
fn the_background_job_uploads_only_when_something_is_waiting() {
    let d = devices("background");
    let cloud = d.mac.parent().unwrap().join("cloud.git");
    let away = d.mac.parent().unwrap().join("away.git");
    std::fs::rename(&cloud, &away).unwrap();
    // Nothing waiting: done without trying to reach the (missing) cloud.
    upload_waiting(path(&d.phone), None).unwrap();
    write(&d.phone, "b.md", "offline\n");
    let offline = upload_waiting(path(&d.phone), None).unwrap_err();
    assert!(worth_retrying(&offline));
    std::fs::rename(&away, &cloud).unwrap();
    upload_waiting(path(&d.phone), None).unwrap();
    sync_now(path(&d.mac), None).unwrap();
    assert_eq!(read(&d.mac, "b.md"), "offline\n");
    assert!(!worth_retrying("Your sign-in was not accepted. It may have expired or been revoked: sign in again from Settings."));
}

#[test]
fn notes_from_a_newer_version_are_left_alone() {
    let d = devices("format");
    let mac = Repository::open(&d.mac).unwrap();
    write(&d.mac, ".noetic/format.json", "{\"version\":99}");
    write(&d.mac, "a.md", "from the future\n");
    let mut index = mac.index().unwrap();
    index.add_all(["*"].iter(), IndexAddOption::DEFAULT, None).unwrap();
    index.write().unwrap();
    let tree = mac.find_tree(index.write_tree().unwrap()).unwrap();
    let parent = mac.head().unwrap().peel_to_commit().unwrap();
    let sig = signature(&mac);
    mac.commit(Some("HEAD"), &sig, &sig, "newer", &tree, &[&parent]).unwrap();
    push_workspace(&mac, "Personal").unwrap();

    write(&d.phone, "b.md", "b from phone\n");
    assert!(sync_now(path(&d.phone), None).unwrap_err().contains("newer version"));
    assert_eq!(read(&d.phone, "a.md"), "a\n");
    assert_eq!(read(&d.phone, "b.md"), "b from phone\n");
}

#[test]
fn only_old_lock_files_are_removed() {
    let d = devices("locks");
    let (old, fresh) = (d.mac.join(".git/index.lock"), d.mac.join(".git/HEAD.lock"));
    std::fs::write(&old, "").unwrap();
    std::fs::write(&fresh, "").unwrap();
    let hour_ago = std::time::SystemTime::now() - std::time::Duration::from_secs(3600);
    std::fs::File::options().write(true).open(&old).unwrap().set_modified(hour_ago).unwrap();
    remove_stale_locks(&d.mac.join(".git"));
    assert!(!old.exists() && fresh.exists());
}

#[test]
fn syncs_started_together_wait_for_each_other() {
    let d = devices("queue");
    write(&d.phone, "b.md", "once\n");
    let runs: Vec<_> = (0..4)
        .map(|_| {
            let p = d.phone.clone();
            std::thread::spawn(move || sync_now(path(&p), None).map(|r| r.success))
        })
        .collect();
    for run in runs {
        assert!(run.join().unwrap().unwrap());
    }
}

/// Files a rough note the way the page does: writes the target note and marks the rough note.
fn file_rough_note(dir: &Path, workspace: &str, name: &str, changed: &[&str]) -> PathBuf {
    let inbox = crate::rough_notes::inbox_dir(dir, workspace);
    std::fs::create_dir_all(&inbox).unwrap();
    let list = serde_json::to_string(changed).unwrap();
    let note = inbox.join(name);
    std::fs::write(&note, format!("---\nstatus: filed\nchanged: {}\n---\nidea\n", list)).unwrap();
    note
}

#[test]
fn rough_notes_are_never_committed() {
    let d = devices("rough-private");
    let inbox = crate::rough_notes::inbox_dir(&d.mac, "Personal");
    std::fs::create_dir_all(&inbox).unwrap();
    std::fs::write(inbox.join("1.md"), "---\nstatus: pending\n---\nsecret\n").unwrap();
    assert_eq!(get_repo_status(path(&d.mac)).unwrap().dirty_count, 0);
    write(&d.mac, "a.md", "a2\n");
    sync_now(path(&d.mac), None).unwrap();
    let repo = Repository::open(&d.mac).unwrap();
    let tree = repo.head().unwrap().peel_to_tree().unwrap();
    assert!(tree.get_path(Path::new(".noetic/inbox")).is_err());
    // The format file next to it still syncs.
    assert!(tree.get_path(Path::new(FORMAT_PATH)).is_ok());
    assert!(inbox.join("1.md").exists());
}

#[test]
fn a_filed_rough_note_goes_once_its_note_is_uploaded() {
    let d = devices("rough-clean");
    write(&d.mac, "Idea.md", "idea\n");
    let note = file_rough_note(&d.mac, "Personal", "1.md", &["Idea.md"]);
    // Not synced yet: kept.
    clean_up_rough_notes(&Repository::open(&d.mac).unwrap(), "Personal");
    assert!(note.exists());
    sync_now(path(&d.mac), None).unwrap();
    assert!(!note.exists());
}

#[test]
fn a_filed_rough_note_stays_while_its_note_is_held() {
    let d = conflicted("rough-held");
    let note = file_rough_note(&d.phone, "Personal", "1.md", &["a.md"]);
    sync_now(path(&d.phone), None).unwrap();
    assert!(note.exists());
    resolve_conflicts(path(&d.phone), choose("a.md", "local", None)).unwrap();
    sync_now(path(&d.phone), None).unwrap();
    assert!(!note.exists());
}

#[test]
fn a_filed_rough_note_whose_note_was_renamed_is_flagged() {
    let d = devices("rough-renamed");
    write(&d.mac, "Idea.md", "idea\n");
    let note = file_rough_note(&d.mac, "Personal", "1.md", &["Idea.md"]);
    std::fs::rename(d.mac.join("Idea.md"), d.mac.join("Renamed.md")).unwrap();
    sync_now(path(&d.mac), None).unwrap();
    assert!(read(&d.mac, ".noetic/inbox/Personal/1.md").contains("flag: missing"));
    assert!(note.exists());
}

#[test]
fn switching_workspace_clears_uploaded_rough_notes() {
    let d = devices("rough-switch");
    write(&d.mac, "Idea.md", "idea\n");
    let note = file_rough_note(&d.mac, "Personal", "1.md", &["Idea.md"]);
    create_workspace(path(&d.mac), "Work").unwrap();
    assert!(!note.exists());
}

#[test]
fn the_background_upload_clears_uploaded_rough_notes() {
    let d = devices("rough-background");
    write(&d.mac, "Idea.md", "idea\n");
    let note = file_rough_note(&d.mac, "Personal", "1.md", &["Idea.md"]);
    upload_waiting(path(&d.mac), None).unwrap();
    assert!(!note.exists());
}

#[test]
fn drafts_from_an_ai_app_are_not_workspaces() {
    let d = devices("drafts");
    let cloud = Repository::open(d.mac.parent().unwrap().join("cloud.git")).unwrap();
    let commit = cloud.find_reference("refs/heads/Personal").unwrap().peel_to_commit().unwrap();
    for name in ["Personal-agent-draft", "Personal-agent-draft-2", "agent-drafts"] {
        cloud.branch(name, &commit, false).unwrap();
    }
    let list = list_workspaces(path(&d.mac), true).unwrap();
    assert_eq!(list.workspaces, ["agent-drafts", "Personal"]);
    assert!(create_workspace(path(&d.mac), "Trip agent draft").is_err());

    // One opened by an earlier version of the app stays listed while it is open.
    switch_workspace(path(&d.mac), "Personal-agent-draft").unwrap();
    let list = list_workspaces(path(&d.mac), false).unwrap();
    assert_eq!(list.workspaces, ["agent-drafts", "Personal", "Personal-agent-draft"]);
}
