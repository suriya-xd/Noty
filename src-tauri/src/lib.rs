// Command arguments: the frontend (src/services/noeticBridge.ts) sends snake_case keys, while
// Tauri 2 expects camelCase by default, so every command pins `rename_all = "snake_case"`.
// Commands marked `async` do network I/O and run off the main thread, so a slow or stuck
// connection can't freeze the UI (on Android that would be an "app not responding" dialog).
pub mod embeddings;
pub mod fs_engine;
pub mod git_engine;
pub mod merge;
#[cfg(target_os = "android")]
mod background;
pub mod github_auth;
pub mod models;
pub mod rough_notes;

use github_auth::{DeviceCodeResponse, DeviceTokenResponse};
use models::{
    ConflictFile, ConflictResolution, RepoStatusPayload, SyncResult, VaultConfig, VaultConfigInput, VaultEntry, VaultInfo, WorkspaceList,
};

/// The notes folder this run of the app opened (`init_or_open_vault`). Every command names the
/// folder it works on; the name has to be this one. The page can't point a command at another
/// folder, so nothing it does (or is tricked into doing) reaches files outside the notes.
#[derive(Default)]
struct OpenVault(std::sync::Mutex<Option<String>>);

type Vault<'a> = tauri::State<'a, OpenVault>;

/// Checks `path` is the open notes folder and hands it back.
fn opened<'p>(vault: &Vault, path: &'p str) -> Result<&'p str, String> {
    let open = vault.0.lock().map_err(|_| "The notes folder isn't available.".to_string())?;
    match open.as_deref() {
        Some(root) if std::path::Path::new(root) == std::path::Path::new(path) => Ok(path),
        _ => Err("That isn't the open notes folder.".to_string()),
    }
}

/// The open notes folder.
fn open_vault(vault: &Vault) -> Result<String, String> {
    vault
        .0
        .lock()
        .ok()
        .and_then(|open| open.clone())
        .ok_or_else(|| "The notes folder isn't open yet.".to_string())
}

// Commands that scan the folder or read whole files are `async` too: they run off the main thread
// so a large folder can't stall the window. The small writes stay on the main thread, which runs
// them one at a time in the order the page sent them.

#[tauri::command(async, rename_all = "snake_case")]
fn get_repo_status(vault: Vault, repo_path: String) -> Result<RepoStatusPayload, String> {
    git_engine::get_repo_status(opened(&vault, &repo_path)?)
}

#[tauri::command(async, rename_all = "snake_case")]
fn fetch_remote(vault: Vault, repo_path: String) -> Result<RepoStatusPayload, String> {
    git_engine::fetch_remote(opened(&vault, &repo_path)?)
}

#[tauri::command(async, rename_all = "snake_case")]
fn sync_now(vault: Vault, repo_path: String, open_note: Option<String>) -> Result<SyncResult, String> {
    #[cfg(target_os = "android")]
    background::remember_open_note(open_note.as_deref());
    git_engine::sync_now(opened(&vault, &repo_path)?, open_note.as_deref())
}

#[tauri::command(rename_all = "snake_case")]
fn get_conflicts(vault: Vault, repo_path: String) -> Result<Vec<ConflictFile>, String> {
    git_engine::get_conflicts(opened(&vault, &repo_path)?)
}

#[tauri::command(async, rename_all = "snake_case")]
fn apply_update(vault: Vault, repo_path: String, path: String) -> Result<SyncResult, String> {
    git_engine::apply_update(opened(&vault, &repo_path)?, &path)
}

#[tauri::command(async, rename_all = "snake_case")]
fn settle_merge(vault: Vault, repo_path: String, path: String, undo: bool) -> Result<RepoStatusPayload, String> {
    git_engine::settle_merge(opened(&vault, &repo_path)?, &path, undo)
}

#[tauri::command(async, rename_all = "snake_case")]
fn resolve_conflicts(
    vault: Vault,
    repo_path: String,
    resolutions: Vec<ConflictResolution>,
) -> Result<RepoStatusPayload, String> {
    git_engine::resolve_conflicts(opened(&vault, &repo_path)?, resolutions)
}

#[tauri::command(rename_all = "snake_case")]
fn get_vault_config(vault: Vault, repo_path: String) -> Result<VaultConfig, String> {
    git_engine::get_vault_config(opened(&vault, &repo_path)?)
}

#[tauri::command(rename_all = "snake_case")]
fn set_vault_config(vault: Vault, repo_path: String, config: VaultConfigInput) -> Result<VaultConfig, String> {
    git_engine::set_vault_config(opened(&vault, &repo_path)?, config)
}

#[tauri::command(async, rename_all = "snake_case")]
fn connect_vault(
    vault: Vault,
    vault_path: String,
    remote_url: String,
    github_token: Option<String>,
    user_name: Option<String>,
    user_email: Option<String>,
) -> Result<WorkspaceList, String> {
    git_engine::connect_vault(opened(&vault, &vault_path)?, &remote_url, github_token, user_name, user_email)
}

#[tauri::command(async, rename_all = "snake_case")]
fn list_workspaces(vault: Vault, repo_path: String, refresh: Option<bool>) -> Result<WorkspaceList, String> {
    git_engine::list_workspaces(opened(&vault, &repo_path)?, refresh.unwrap_or(false))
}

#[tauri::command(async, rename_all = "snake_case")]
fn create_workspace(vault: Vault, repo_path: String, name: String) -> Result<RepoStatusPayload, String> {
    git_engine::create_workspace(opened(&vault, &repo_path)?, &name)
}

#[tauri::command(async, rename_all = "snake_case")]
fn switch_workspace(vault: Vault, repo_path: String, name: String) -> Result<RepoStatusPayload, String> {
    git_engine::switch_workspace(opened(&vault, &repo_path)?, &name)
}

#[tauri::command(async, rename_all = "snake_case")]
fn list_vault_files(vault: Vault, vault_path: String) -> Result<Vec<VaultEntry>, String> {
    fs_engine::list_vault_files(opened(&vault, &vault_path)?)
}

#[tauri::command(async, rename_all = "snake_case")]
fn read_file_content(vault: Vault, full_path: String) -> Result<String, String> {
    fs_engine::read_file_content(&open_vault(&vault)?, &full_path)
}

#[tauri::command(rename_all = "snake_case")]
fn write_file_content(vault: Vault, full_path: String, content: String) -> Result<(), String> {
    fs_engine::write_file_content(&open_vault(&vault)?, &full_path, &content)
}

/// The rough notes in a workspace's inbox (src/rough_notes.rs).
#[tauri::command(async, rename_all = "snake_case")]
fn list_rough_notes(vault: Vault, vault_path: String, workspace: String) -> Result<Vec<rough_notes::RoughNoteFile>, String> {
    rough_notes::list(std::path::Path::new(opened(&vault, &vault_path)?), &workspace)
}

/// The app's own data folder: the suggestions index and filing log live here, never in the notes.
fn data_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    use tauri::Manager;
    app.path().app_data_dir().map_err(|e| format!("The app's data folder can't be found: {}", e))
}

#[derive(serde::Serialize)]
struct NoteScore {
    path: String,
    score: f32,
}

/// Each note's best-matching section for a rough note, after bringing the index up to date.
#[tauri::command(async, rename_all = "snake_case")]
fn score_notes(app: tauri::AppHandle, vault: Vault, vault_path: String, workspace: String, text: String) -> Result<Vec<NoteScore>, String> {
    let root = std::path::PathBuf::from(opened(&vault, &vault_path)?);
    let data = data_dir(&app)?;
    embeddings::refresh(&root, &workspace, &data, true)?;
    Ok(embeddings::score(&workspace, &data, &text)?
        .into_iter()
        .map(|(path, score)| NoteScore { path, score })
        .collect())
}

/// Embeds notes that changed since the last time (after a save or a sync). Returns at once if an
/// update is already running.
#[tauri::command(async, rename_all = "snake_case")]
fn refresh_note_index(app: tauri::AppHandle, vault: Vault, vault_path: String, workspace: String) -> Result<(), String> {
    if !embeddings::available() {
        return Ok(());
    }
    let root = std::path::PathBuf::from(opened(&vault, &vault_path)?);
    embeddings::refresh(&root, &workspace, &data_dir(&app)?, false)
}

#[derive(serde::Serialize)]
struct IndexProgress {
    done: usize,
    total: usize,
}

#[tauri::command(rename_all = "snake_case")]
fn index_progress() -> Option<IndexProgress> {
    embeddings::progress().map(|(done, total)| IndexProgress { done, total })
}

#[tauri::command(rename_all = "snake_case")]
fn suggestions_available() -> bool {
    embeddings::available()
}

#[tauri::command(async, rename_all = "snake_case")]
fn log_filing_choice(app: tauri::AppHandle, workspace: String, text: String, chosen: String, action: String) -> Result<(), String> {
    embeddings::log_choice(&workspace, &data_dir(&app)?, &text, &chosen, &action)
}

#[tauri::command(rename_all = "snake_case")]
fn create_file(vault: Vault, vault_path: String, rel_path: String) -> Result<(), String> {
    fs_engine::create_file(opened(&vault, &vault_path)?, &rel_path)
}

#[tauri::command(rename_all = "snake_case")]
fn create_folder(vault: Vault, vault_path: String, rel_path: String) -> Result<(), String> {
    fs_engine::create_folder(opened(&vault, &vault_path)?, &rel_path)
}

#[tauri::command(rename_all = "snake_case")]
fn delete_file(vault: Vault, vault_path: String, rel_path: String) -> Result<(), String> {
    fs_engine::delete_file(opened(&vault, &vault_path)?, &rel_path)
}

#[tauri::command(rename_all = "snake_case")]
fn rename_file(vault: Vault, vault_path: String, old_path: String, new_path: String) -> Result<(), String> {
    fs_engine::rename_file(opened(&vault, &vault_path)?, &old_path, &new_path)
}

/// Where the notes folder lives when the user hasn't chosen a place. On phones that is the app's own
/// storage folder: there is no home directory there (HOME is unset), and the fallback of a
/// relative `./Noetic` lands on the read-only filesystem root. `None` means "use the desktop
/// default" (a Noetic folder in the user's home), which fs_engine works out itself.
#[cfg(any(target_os = "android", target_os = "ios"))]
fn default_vault_dir(app: &tauri::AppHandle) -> Option<String> {
    use tauri::Manager;
    app.path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join("Noetic").to_string_lossy().to_string())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn default_vault_dir(_app: &tauri::AppHandle) -> Option<String> {
    None
}

/// Opens the notes folder, creating it on first run. Where it lives is decided here, not by the
/// page: this is what every other command is then held to (see `OpenVault`).
#[tauri::command(rename_all = "snake_case")]
fn init_or_open_vault(app: tauri::AppHandle, vault: Vault) -> Result<VaultInfo, String> {
    use tauri::Manager;
    let info = fs_engine::init_or_open_vault(default_vault_dir(&app))?;
    rough_notes::ensure_excluded(std::path::Path::new(&info.path))?;
    // Let the webview load files from the notes folder (and only there) through the asset
    // protocol, so images saved as `assets/x.png` are shown from this device's copy. The folder
    // isn't known until now (it is inside the app's storage on phones), so the static scope in
    // tauri.conf.json is empty and access is granted here. Git's own folder is kept out of it:
    // it holds the saved sign-in.
    let scope = app.asset_protocol_scope();
    scope
        .allow_directory(&info.path, true)
        .and_then(|_| scope.forbid_directory(std::path::Path::new(&info.path).join(".git"), true))
        .map_err(|e| format!("Failed to allow image access to the notes folder: {}", e))?;
    if let Ok(mut open) = vault.0.lock() {
        *open = Some(info.path.clone());
    }
    #[cfg(target_os = "android")]
    background::remember_vault(&info.path);
    Ok(info)
}

#[tauri::command(async, rename_all = "snake_case")]
fn github_start_device_flow(client_id: Option<String>) -> Result<DeviceCodeResponse, String> {
    github_auth::start_device_flow(client_id)
}

#[tauri::command(async, rename_all = "snake_case")]
fn github_poll_device_token(
    client_id: Option<String>,
    device_code: String,
) -> Result<DeviceTokenResponse, String> {
    github_auth::poll_device_token(client_id, device_code)
}

#[tauri::command(async, rename_all = "snake_case")]
fn github_refresh_token(
    client_id: Option<String>,
    refresh_token: String,
) -> Result<DeviceTokenResponse, String> {
    github_auth::refresh_access_token(client_id, refresh_token)
}

#[tauri::command(async, rename_all = "snake_case")]
fn save_image_file(vault: Vault, vault_path: String, rel_path: String, data_base64: String) -> Result<(), String> {
    fs_engine::save_image_file(opened(&vault, &vault_path)?, &rel_path, &data_base64)
}

#[cfg(target_os = "android")]
#[allow(non_upper_case_globals)]
extern "C" {
    /// libgit2's single OpenSSL context, from which every https connection git makes is created
    /// (libgit2 src/libgit2/streams/openssl.c). It is made when libgit2 starts and never replaced.
    static git__ssl_ctx: *mut openssl_sys::SSL_CTX;
}

/// Makes https work for git on Android. The OpenSSL bundled with the app trusts no certificates
/// there, so every fetch and push fails with "the SSL certificate is invalid".
///
/// OpenSSL can't be pointed at a certificate file or folder on Android: openssl-src builds it for
/// Android with `no-stdio`, which leaves it unable to open any file (SSL_CERT_FILE, SSL_CERT_DIR
/// and git's own certificate-location setting all fail, the last with "x509 certificate
/// routines::BIO lib"). So Rust reads Android's system certificates, and each one is parsed in
/// memory and added straight to the trusted store of git's OpenSSL context.
///
/// Returns what was done, or the step that failed. It is shown with any certificate error (see
/// `git_engine::CERT_SETUP`), so a failure on a phone says why instead of failing silently.
#[cfg(target_os = "android")]
fn trust_android_system_certificates() -> Result<String, String> {
    use std::os::raw::c_int;
    use std::ptr;

    // Newer Android versions keep the up-to-date set in the first folder; the second is the
    // older location. One complete set is enough.
    let mut certs: Vec<Vec<u8>> = Vec::new();
    let mut source = "";
    let mut read_errors: Vec<String> = Vec::new();
    for dir in ["/apex/com.android.conscrypt/cacerts", "/system/etc/security/cacerts"] {
        let entries = match std::fs::read_dir(dir) {
            Ok(entries) => entries,
            Err(e) => {
                read_errors.push(format!("{}: {}", dir, e));
                continue;
            }
        };
        certs.extend(entries.flatten().filter_map(|entry| std::fs::read(entry.path()).ok()));
        if !certs.is_empty() {
            source = dir;
            break;
        }
    }
    if certs.is_empty() {
        return Err(format!("no system certificates could be read ({})", read_errors.join("; ")));
    }

    // Safety: runs once per process (`certificates_ready`), before any git connection is made.
    // libgit2_sys::init starts libgit2, which creates git__ssl_ctx; libgit2 is never shut down, so
    // the context lives as long as the app. The store keeps its own reference to each certificate
    // added, so ours is freed straight after.
    let added = unsafe {
        libgit2_sys::init();
        let ctx = git__ssl_ctx;
        if ctx.is_null() {
            return Err("git's https support didn't start".to_string());
        }
        let store = openssl_sys::SSL_CTX_get_cert_store(ctx);
        let mut added = 0;
        for pem in &certs {
            // Each Android file holds one certificate in PEM form, followed by a text description.
            let bio = openssl_sys::BIO_new_mem_buf(pem.as_ptr().cast(), pem.len() as c_int);
            if bio.is_null() {
                continue;
            }
            let cert = openssl_sys::PEM_read_bio_X509(bio, ptr::null_mut(), None, ptr::null_mut());
            if !cert.is_null() {
                if openssl_sys::X509_STORE_add_cert(store, cert) == 1 {
                    added += 1;
                }
                openssl_sys::X509_free(cert);
            }
            openssl_sys::BIO_free_all(bio);
        }
        // Don't leave parse errors queued, where they'd be reported with a later, unrelated error.
        openssl_sys::ERR_clear_error();
        added
    };

    if added == 0 {
        return Err(format!("none of the {} certificates in {} could be added", certs.len(), source));
    }
    Ok(format!("{} of {} certificates added from {}", added, certs.len(), source))
}

/// Sets up https certificates once per process: at start-up, or first in a background job when
/// Android started the process just for that. Whichever comes second waits for the first.
#[cfg(target_os = "android")]
pub(crate) fn certificates_ready() {
    git_engine::CERT_SETUP.get_or_init(|| trust_android_system_certificates().unwrap_or_else(|e| format!("failed, {}", e)));
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(OpenVault::default())
        .plugin(tauri_plugin_opener::init())
        .setup(|_app| {
            #[cfg(target_os = "android")]
            certificates_ready();
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_repo_status,
            fetch_remote,
            sync_now,
            get_conflicts,
            apply_update,
            settle_merge,
            resolve_conflicts,
            get_vault_config,
            set_vault_config,
            connect_vault,
            list_workspaces,
            create_workspace,
            switch_workspace,
            list_vault_files,
            list_rough_notes,
            score_notes,
            refresh_note_index,
            index_progress,
            suggestions_available,
            log_filing_choice,
            read_file_content,
            write_file_content,
            create_file,
            create_folder,
            delete_file,
            rename_file,
            init_or_open_vault,
            github_start_device_flow,
            github_poll_device_token,
            github_refresh_token,
            save_image_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running Noetic application");
}
