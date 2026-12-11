//! Rough note suggestions: which notes a rough note belongs to, found by similarity search with a
//! small embedding model that runs on the device (all-MiniLM-L6-v2, quantized, run with ONNX
//! Runtime). There is no classifier and no training.
//!
//! - The model and its vocabulary are built into the app (`scripts/fetch-model.mjs` downloads
//!   them; build.rs sets `noetic_model` when they are there).
//! - One index per workspace, in the app's data folder, never synced. Each Markdown note is split
//!   into chunks by heading section, and a note is embedded again only when its content hash
//!   changes. A different model rebuilds the whole index. Canvases, images and the inbox are left out.
//! - A note's score is its best-matching chunk. The page ranks notes with the links hierarchy
//!   (src/utils/roughSuggestions.ts).
//! - Each filing choice is logged locally (rough note vector → chosen note) for later re-ranking.

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Mutex, OnceLock};

use base64::Engine as _;
use serde::{Deserialize, Serialize};

/// Changing the model or how notes are chunked changes this, which rebuilds every index.
pub const MODEL_ID: &str = "all-MiniLM-L6-v2-quantized/chunks-1";
const DIM: usize = 384;
/// The model was trained on up to 256 tokens; longer input is cut off.
const MAX_TOKENS: usize = 256;
/// Sections longer than this are split, so their end isn't lost to the token limit.
const MAX_CHUNK_CHARS: usize = 1200;
/// Texts embedded in one run of the model. One: the quantized model scales its numbers across a
/// whole batch, so padding a text next to others would change its vector slightly, and the same
/// vault would rank differently depending on what was embedded with what.
const BATCH: usize = 1;

// ---------------------------------------------------------------------------
// Tokenizer: BERT's uncased WordPiece, as the model was trained with
// ---------------------------------------------------------------------------

pub struct Tokenizer {
    vocab: HashMap<String, i64>,
    unk: i64,
    cls: i64,
    sep: i64,
}

fn is_cjk(c: char) -> bool {
    matches!(c as u32,
        0x4E00..=0x9FFF | 0x3400..=0x4DBF | 0x20000..=0x2A6DF | 0x2A700..=0x2B73F |
        0x2B740..=0x2B81F | 0x2B820..=0x2CEAF | 0xF900..=0xFAFF | 0x2F800..=0x2FA1F)
}

fn is_punctuation(c: char) -> bool {
    c.is_ascii_punctuation() || (!c.is_alphanumeric() && !c.is_whitespace() && !c.is_control())
}

impl Tokenizer {
    pub fn new(vocab_txt: &str) -> Self {
        let vocab: HashMap<String, i64> = vocab_txt.lines().enumerate().map(|(i, t)| (t.to_string(), i as i64)).collect();
        let id = |t: &str| vocab.get(t).copied().unwrap_or(0);
        Tokenizer { unk: id("[UNK]"), cls: id("[CLS]"), sep: id("[SEP]"), vocab }
    }

    /// Words and punctuation, lowercased with accents removed (BERT's basic tokenizer).
    fn basic(&self, text: &str) -> Vec<String> {
        use unicode_normalization::UnicodeNormalization;
        let mut spaced = String::with_capacity(text.len());
        for c in text.chars() {
            if c == '\0' || c == '\u{fffd}' || (c.is_control() && !c.is_whitespace()) {
                continue;
            }
            if is_cjk(c) {
                spaced.push(' ');
                spaced.push(c);
                spaced.push(' ');
            } else {
                spaced.push(c);
            }
        }
        let mut out = Vec::new();
        for word in spaced.split_whitespace() {
            let plain: String = word
                .to_lowercase()
                .nfd()
                .filter(|c| !unicode_normalization::char::is_combining_mark(*c))
                .collect();
            let mut current = String::new();
            for c in plain.chars() {
                if is_punctuation(c) {
                    if !current.is_empty() {
                        out.push(std::mem::take(&mut current));
                    }
                    out.push(c.to_string());
                } else {
                    current.push(c);
                }
            }
            if !current.is_empty() {
                out.push(current);
            }
        }
        out
    }

    /// Longest-match-first WordPiece; a word with no match is `[UNK]`.
    fn wordpiece(&self, word: &str, ids: &mut Vec<i64>) {
        let chars: Vec<char> = word.chars().collect();
        if chars.len() > 100 {
            ids.push(self.unk);
            return;
        }
        let mut pieces = Vec::new();
        let mut start = 0;
        while start < chars.len() {
            let mut end = chars.len();
            let mut found = None;
            while start < end {
                let mut piece: String = chars[start..end].iter().collect();
                if start > 0 {
                    piece.insert_str(0, "##");
                }
                if let Some(&id) = self.vocab.get(&piece) {
                    found = Some(id);
                    break;
                }
                end -= 1;
            }
            match found {
                Some(id) => {
                    pieces.push(id);
                    start = end;
                }
                None => {
                    ids.push(self.unk);
                    return;
                }
            }
        }
        ids.extend(pieces);
    }

    /// `[CLS] tokens [SEP]`, cut to the model's limit.
    pub fn encode(&self, text: &str) -> Vec<i64> {
        let mut ids = vec![self.cls];
        for word in self.basic(text) {
            self.wordpiece(&word, &mut ids);
            if ids.len() >= MAX_TOKENS - 1 {
                break;
            }
        }
        ids.truncate(MAX_TOKENS - 1);
        ids.push(self.sep);
        ids
    }
}

// ---------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------

#[cfg(noetic_model)]
static MODEL: &[u8] = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/models/all-MiniLM-L6-v2/model_quantized.onnx"));
#[cfg(noetic_model)]
static VOCAB: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/models/all-MiniLM-L6-v2/vocab.txt"));

struct Engine {
    session: ort::session::Session,
    tokenizer: Tokenizer,
    inputs: Vec<String>,
    _env: ort::environment::Environment,
}

static ENGINE: OnceLock<Result<Mutex<Engine>, String>> = OnceLock::new();

/// Whether this build carries the model.
pub fn available() -> bool {
    cfg!(noetic_model)
}

#[cfg(noetic_model)]
fn start_engine() -> Result<Mutex<Engine>, String> {
    let failed = |e: &dyn std::fmt::Display| format!("The suggestions model couldn't start: {}", e);
    // Android: the library shipped in the app for this CPU (jniLibs), found by name.
    #[cfg(target_os = "android")]
    let builder = ort::init_from("libonnxruntime.so").map_err(|e| failed(&e))?;
    #[cfg(not(target_os = "android"))]
    let builder = ort::init();
    let env = builder.with_name("noetic").build().map_err(|e| failed(&e))?;
    let threads = std::thread::available_parallelism().map_or(2, |n| n.get().clamp(1, 4));
    let builder = ort::session::Session::builder(&env)
        .map_err(|e| failed(&e))?
        .with_intra_threads(threads)
        .map_err(|e| failed(&e))?;
    // Android: ONNX Runtime's Arm (KleidiAI) kernels use SME whenever the CPU reports it, and
    // some devices report SME without being able to run it (the emulator on Apple M4 Macs),
    // which kills the app with SIGILL. The model is small, so the plain kernels are fast enough.
    #[cfg(target_os = "android")]
    let builder = builder.with_config_entry("mlas.disable_kleidiai", "1").map_err(|e| failed(&e))?;
    let mut builder = builder;
    let session = builder
        .commit_from_memory(MODEL)
        .map_err(|e| failed(&e))?;
    let inputs = session.inputs().iter().map(|i| i.name().to_string()).collect();
    Ok(Mutex::new(Engine { session, tokenizer: Tokenizer::new(VOCAB), inputs, _env: env }))
}

#[cfg(not(noetic_model))]
fn start_engine() -> Result<Mutex<Engine>, String> {
    Err("Suggestions aren't included in this build of Noetic.".to_string())
}

fn engine() -> Result<&'static Mutex<Engine>, String> {
    ENGINE.get_or_init(start_engine).as_ref().map_err(|e| e.clone())
}

/// One unit-length vector per text: the mean of the model's token outputs.
pub fn embed(texts: &[String]) -> Result<Vec<Vec<f32>>, String> {
    use ort::value::Tensor;
    let mut engine = engine()?.lock().unwrap_or_else(|e| e.into_inner());
    let failed = |e: ort::Error| format!("The suggestions model failed: {}", e);
    let mut out = Vec::with_capacity(texts.len());
    for batch in texts.chunks(BATCH) {
        let encoded: Vec<Vec<i64>> = batch.iter().map(|t| engine.tokenizer.encode(t)).collect();
        let len = encoded.iter().map(Vec::len).max().unwrap_or(2);
        let rows = encoded.len();
        let mut ids = vec![0i64; rows * len];
        let mut mask = vec![0i64; rows * len];
        for (r, e) in encoded.iter().enumerate() {
            ids[r * len..r * len + e.len()].copy_from_slice(e);
            mask[r * len..r * len + e.len()].iter_mut().for_each(|m| *m = 1);
        }
        let shape = [rows as i64, len as i64];
        let mut feed: Vec<(std::borrow::Cow<str>, ort::session::SessionInputValue)> = Vec::new();
        for name in engine.inputs.clone() {
            let data = match name.as_str() {
                "input_ids" => ids.clone(),
                "attention_mask" => mask.clone(),
                _ => vec![0i64; rows * len], // token_type_ids
            };
            feed.push((name.into(), Tensor::from_array((shape, data)).map_err(failed)?.into()));
        }
        let outputs = engine.session.run(feed).map_err(failed)?;
        let (out_shape, values) = outputs[0].try_extract_tensor::<f32>().map_err(failed)?;
        let dim = *out_shape.last().unwrap_or(&(DIM as i64)) as usize;
        for (r, e) in encoded.iter().enumerate() {
            let mut v = vec![0f32; dim];
            for t in 0..e.len() {
                let row = &values[(r * len + t) * dim..(r * len + t + 1) * dim];
                v.iter_mut().zip(row).for_each(|(a, b)| *a += b);
            }
            let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-12);
            v.iter_mut().for_each(|x| *x /= norm);
            out.push(v);
        }
    }
    Ok(out)
}

// ---------------------------------------------------------------------------
// Chunks
// ---------------------------------------------------------------------------

/// Note text as plain words: frontmatter left out, `[[links]]` and `[text](url)` turned into
/// their text.
fn plain(text: &str) -> String {
    let text = text.replace("\r\n", "\n");
    let body = match text.strip_prefix("---\n").and_then(|rest| rest.find("\n---").map(|end| (rest, end))) {
        Some((rest, end)) => rest[end + 4..].trim_start_matches(|c| c != '\n').to_string(),
        None => text,
    };
    let mut out = String::with_capacity(body.len());
    let mut rest = body.as_str();
    while let Some(start) = rest.find("[[") {
        out.push_str(&rest[..start]);
        let after = &rest[start + 2..];
        match after.find("]]") {
            Some(end) => {
                let inner = &after[..end];
                out.push_str(inner.rsplit('|').next().unwrap_or(inner).rsplit('/').next().unwrap_or(inner));
                rest = &after[end + 2..];
            }
            None => {
                out.push_str(&rest[start..]);
                rest = "";
            }
        }
    }
    out.push_str(rest);
    // [text](url) → text
    let mut cleaned = String::with_capacity(out.len());
    let mut chars = out.as_str();
    while let Some(open) = chars.find("](") {
        let close = chars[open..].find(')').map(|c| open + c);
        match close {
            Some(close) => {
                cleaned.push_str(&chars[..open]);
                chars = &chars[close + 1..];
            }
            None => break,
        }
    }
    cleaned.push_str(chars);
    cleaned.replace(['[', '!'], "")
}

/// A note split by heading section, each chunk carrying the note's title and its heading.
pub fn chunks(title: &str, text: &str) -> Vec<String> {
    let mut sections: Vec<(String, String)> = vec![(String::new(), String::new())];
    let mut fence = false;
    for line in plain(text).lines() {
        let t = line.trim_start();
        if t.starts_with("```") || t.starts_with("~~~") {
            fence = !fence;
        }
        let heading = !fence && t.starts_with('#') && t.trim_start_matches('#').starts_with(' ');
        if heading {
            sections.push((t.trim_start_matches('#').trim().to_string(), String::new()));
        } else if let Some(last) = sections.last_mut() {
            last.1.push_str(line);
            last.1.push('\n');
        }
    }
    let mut out = Vec::new();
    for (heading, body) in sections {
        let body = body.trim();
        if body.is_empty() && heading.is_empty() {
            continue;
        }
        let lead = if heading.is_empty() { title.to_string() } else { format!("{} — {}", title, heading) };
        // Long sections go in pieces, split at paragraph (else line) breaks.
        let mut piece = String::new();
        for para in body.split("\n\n") {
            if !piece.is_empty() && piece.len() + para.len() > MAX_CHUNK_CHARS {
                out.push(format!("{}\n{}", lead, piece.trim()));
                piece.clear();
            }
            piece.push_str(para);
            piece.push_str("\n\n");
        }
        out.push(format!("{}\n{}", lead, piece.trim()).trim().to_string());
    }
    if out.is_empty() {
        out.push(title.to_string());
    }
    out
}

// ---------------------------------------------------------------------------
// The index
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Default)]
struct StoredIndex {
    model: String,
    /// Note path → content hash and its chunks' vectors (little-endian f32, base64).
    notes: BTreeMap<String, StoredNote>,
}

#[derive(Serialize, Deserialize, Clone)]
struct StoredNote {
    hash: String,
    vectors: Vec<String>,
}

struct LoadedNote {
    hash: String,
    vectors: Vec<Vec<f32>>,
}

/// Indexes in memory, by file, so a suggestion doesn't read the index from disk each time.
static LOADED: Mutex<Option<HashMap<PathBuf, BTreeMap<String, LoadedNote>>>> = Mutex::new(None);
/// One index update at a time.
static UPDATING: Mutex<()> = Mutex::new(());
static PROGRESS_DONE: AtomicUsize = AtomicUsize::new(0);
static PROGRESS_TOTAL: AtomicUsize = AtomicUsize::new(0);
static BUILDING: AtomicBool = AtomicBool::new(false);

/// While notes are being embedded: how many of how many.
pub fn progress() -> Option<(usize, usize)> {
    BUILDING
        .load(Ordering::SeqCst)
        .then(|| (PROGRESS_DONE.load(Ordering::SeqCst), PROGRESS_TOTAL.load(Ordering::SeqCst)))
}

fn index_file(data_dir: &Path, workspace: &str) -> PathBuf {
    data_dir.join("rough-notes").join(format!("index-{}.json", crate::rough_notes::inbox_folder(workspace)))
}

fn encode_vector(v: &[f32]) -> String {
    let bytes: Vec<u8> = v.iter().flat_map(|x| x.to_le_bytes()).collect();
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

fn decode_vector(s: &str) -> Option<Vec<f32>> {
    let bytes = base64::engine::general_purpose::STANDARD.decode(s).ok()?;
    Some(bytes.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect())
}

/// FNV-1a: stable across builds and platforms, unlike std's hasher.
fn content_hash(text: &str) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in text.as_bytes() {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{:016x}", h)
}

fn load(file: &Path) -> BTreeMap<String, LoadedNote> {
    let stored: StoredIndex = std::fs::read(file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    if stored.model != MODEL_ID {
        return BTreeMap::new();
    }
    stored
        .notes
        .into_iter()
        .filter_map(|(path, n)| {
            let vectors: Option<Vec<Vec<f32>>> = n.vectors.iter().map(|v| decode_vector(v)).collect();
            Some((path, LoadedNote { hash: n.hash, vectors: vectors? }))
        })
        .collect()
}

fn save(file: &Path, notes: &BTreeMap<String, LoadedNote>) -> Result<(), String> {
    let stored = StoredIndex {
        model: MODEL_ID.to_string(),
        notes: notes
            .iter()
            .map(|(p, n)| (p.clone(), StoredNote { hash: n.hash.clone(), vectors: n.vectors.iter().map(|v| encode_vector(v)).collect() }))
            .collect(),
    };
    let failed = |e: std::io::Error| format!("Couldn't save the suggestions index: {}", e);
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(failed)?;
    }
    let tmp = file.with_extension("tmp");
    std::fs::write(&tmp, serde_json::to_vec(&stored).map_err(|e| e.to_string())?).map_err(failed)?;
    std::fs::rename(&tmp, file).map_err(failed)
}

/// The Markdown notes of the folder (relative paths), as the notes list shows them: hidden
/// folders (the inbox, git) and the assets folder left out.
fn markdown_notes(root: &Path) -> Vec<String> {
    walkdir::WalkDir::new(root)
        .into_iter()
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            e.depth() == 0 || !(name.starts_with('.') || name == "node_modules" || (e.depth() == 1 && name.eq_ignore_ascii_case("assets")))
        })
        .flatten()
        .filter(|e| e.file_type().is_file() && e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case("md")))
        .filter_map(|e| e.path().strip_prefix(root).ok().map(|p| p.to_string_lossy().replace('\\', "/")))
        .collect()
}

fn note_title(path: &str) -> &str {
    let name = path.rsplit('/').next().unwrap_or(path);
    name.strip_suffix(".md").unwrap_or(name)
}

/// Brings a workspace's index up to date: notes whose content changed are embedded again, new
/// ones added and deleted ones dropped. The first run (or a new model) embeds every note.
/// `wait`: false returns at once if an update is already running.
pub fn refresh(root: &Path, workspace: &str, data_dir: &Path, wait: bool) -> Result<(), String> {
    let _updating = if wait {
        UPDATING.lock().unwrap_or_else(|e| e.into_inner())
    } else {
        match UPDATING.try_lock() {
            Ok(g) => g,
            Err(_) => return Ok(()),
        }
    };
    let file = index_file(data_dir, workspace);
    let mut loaded = LOADED.lock().unwrap_or_else(|e| e.into_inner());
    let cache = loaded.get_or_insert_with(HashMap::new);
    let mut notes = cache.remove(&file).unwrap_or_else(|| load(&file));
    drop(loaded);

    let mut changed = false;
    let present = markdown_notes(root);
    let before = notes.len();
    notes.retain(|p, _| present.contains(p));
    changed |= notes.len() != before;

    let mut todo = Vec::new();
    for path in &present {
        let Ok(text) = std::fs::read_to_string(root.join(path)) else { continue };
        let hash = content_hash(&text);
        if notes.get(path).is_some_and(|n| n.hash == hash) {
            continue;
        }
        todo.push((path.clone(), hash, text));
    }

    let result = (|| {
        if todo.is_empty() {
            return Ok(());
        }
        PROGRESS_DONE.store(0, Ordering::SeqCst);
        PROGRESS_TOTAL.store(todo.len(), Ordering::SeqCst);
        BUILDING.store(true, Ordering::SeqCst);
        for (path, hash, text) in &todo {
            let vectors = embed(&chunks(note_title(path), text))?;
            notes.insert(path.clone(), LoadedNote { hash: hash.clone(), vectors });
            changed = true;
            PROGRESS_DONE.fetch_add(1, Ordering::SeqCst);
        }
        Ok(())
    })();
    BUILDING.store(false, Ordering::SeqCst);
    // What was embedded before a failure is kept.
    if changed {
        save(&file, &notes)?;
    }
    LOADED.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashMap::new).insert(file, notes);
    result
}

/// Each note's best chunk similarity to `text`. Call `refresh` first.
pub fn score(workspace: &str, data_dir: &Path, text: &str) -> Result<Vec<(String, f32)>, String> {
    let query = embed(&[text.to_string()])?.pop().unwrap_or_default();
    let file = index_file(data_dir, workspace);
    let mut loaded = LOADED.lock().unwrap_or_else(|e| e.into_inner());
    let cache = loaded.get_or_insert_with(HashMap::new);
    let notes = cache.entry(file.clone()).or_insert_with(|| load(&file));
    Ok(notes
        .iter()
        .map(|(path, n)| {
            let best = n
                .vectors
                .iter()
                .map(|v| v.iter().zip(&query).map(|(a, b)| a * b).sum::<f32>())
                .fold(f32::MIN, f32::max);
            (path.clone(), best)
        })
        .filter(|(_, s)| s.is_finite())
        .collect())
}

/// Logs a filing choice on this device: the rough note's vector and the note it went into.
pub fn log_choice(workspace: &str, data_dir: &Path, text: &str, chosen: &str, action: &str) -> Result<(), String> {
    use std::io::Write;
    let vector = embed(&[text.to_string()])?.pop().unwrap_or_default();
    let line = serde_json::json!({
        "at": chrono::Local::now().format("%Y-%m-%dT%H:%M:%S").to_string(),
        "model": MODEL_ID,
        "chosen": chosen,
        "action": action,
        "vector": encode_vector(&vector),
    });
    let file = data_dir
        .join("rough-notes")
        .join(format!("choices-{}.jsonl", crate::rough_notes::inbox_folder(workspace)));
    let failed = |e: std::io::Error| format!("Couldn't log the filing choice: {}", e);
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(failed)?;
    }
    let mut f = std::fs::OpenOptions::new().create(true).append(true).open(&file).map_err(failed)?;
    writeln!(f, "{}", line).map_err(failed)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("noetic-embed-{}-{}", name, std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn notes_are_split_by_heading_section() {
        let text = "---\ncreated: x\n---\nintro\n\n# Plan\nstep one\n\n## Later\n- [[Ideas|my ideas]]\n```\n# not a heading\n```\n";
        let c = chunks("Note", text);
        assert_eq!(c[0], "Note\nintro");
        assert_eq!(c[1], "Note — Plan\nstep one");
        assert!(c[2].starts_with("Note — Later\n- my ideas"));
        assert!(c[2].contains("# not a heading"));
        assert_eq!(chunks("Empty", ""), vec!["Empty".to_string()]);
        assert_eq!(chunks("Long", &"word ".repeat(600)).len(), 1);
        let paragraphs = vec!["word ".repeat(100); 6].join("\n\n");
        assert!(chunks("Long", &paragraphs).len() > 1);
    }

    #[test]
    fn vectors_survive_storage() {
        let v = vec![0.5f32, -1.25, 3.0];
        assert_eq!(decode_vector(&encode_vector(&v)).unwrap(), v);
        assert_eq!(content_hash("abc"), content_hash("abc"));
        assert_ne!(content_hash("abc"), content_hash("abd"));
    }

    #[test]
    fn the_notes_list_leaves_out_hidden_folders_assets_and_canvases() {
        let root = temp("list");
        for p in ["a.md", "f/b.md", ".noetic/inbox/x/c.md", "assets/d.md", "e.canvas", "img.png"] {
            std::fs::create_dir_all(root.join(p).parent().unwrap()).unwrap();
            std::fs::write(root.join(p), "x").unwrap();
        }
        let mut notes = markdown_notes(&root);
        notes.sort();
        assert_eq!(notes, vec!["a.md", "f/b.md"]);
    }

    #[cfg(noetic_model)]
    fn tokenizer() -> Tokenizer {
        Tokenizer::new(VOCAB)
    }

    #[cfg(noetic_model)]
    #[test]
    fn text_is_tokenized_as_bert_does() {
        let t = tokenizer();
        let id = |s: &str| t.vocab[s];
        // "Hello, wörld! unaffable" → hello , world ! una ##ffa ##ble
        assert_eq!(
            t.encode("Hello, wörld! unaffable"),
            vec![id("[CLS]"), id("hello"), id(","), id("world"), id("!"), id("una"), id("##ffa"), id("##ble"), id("[SEP]")]
        );
        assert_eq!(t.encode(&"word ".repeat(1000)).len(), MAX_TOKENS);
    }

    #[cfg(noetic_model)]
    #[test]
    fn similar_texts_score_higher() {
        let v = embed(&[
            "Buy milk, eggs and bread at the shop".to_string(),
            "Groceries to get from the supermarket".to_string(),
            "Rust borrow checker lifetimes explained".to_string(),
        ])
        .unwrap();
        assert_eq!(v[0].len(), DIM);
        let dot = |a: &[f32], b: &[f32]| a.iter().zip(b).map(|(x, y)| x * y).sum::<f32>();
        assert!((dot(&v[0], &v[0]) - 1.0).abs() < 1e-4);
        assert!(dot(&v[0], &v[1]) > dot(&v[0], &v[2]) + 0.2, "{} vs {}", dot(&v[0], &v[1]), dot(&v[0], &v[2]));
        // The same text always gets the same vector, whatever it is embedded with.
        let alone = embed(&["Groceries to get from the supermarket".to_string()]).unwrap();
        assert_eq!(alone[0], v[1]);
    }

    #[cfg(noetic_model)]
    #[test]
    fn the_index_embeds_only_changed_notes_and_finds_the_closest() {
        let root = temp("index");
        let data = temp("index-data");
        std::fs::write(root.join("Cooking.md"), "# Pasta\nBoil water, add salt and spaghetti.\n").unwrap();
        std::fs::write(root.join("Rust.md"), "# Ownership\nThe borrow checker enforces lifetimes.\n").unwrap();
        refresh(&root, "W", &data, true).unwrap();
        let scores: HashMap<String, f32> = score("W", &data, "how long should spaghetti boil").unwrap().into_iter().collect();
        assert!(scores["Cooking.md"] > scores["Rust.md"]);

        // Unchanged notes aren't embedded again: their stored vectors stay byte for byte.
        let before = std::fs::read_to_string(index_file(&data, "W")).unwrap();
        refresh(&root, "W", &data, true).unwrap();
        assert_eq!(std::fs::read_to_string(index_file(&data, "W")).unwrap(), before);
        std::fs::remove_file(root.join("Rust.md")).unwrap();
        refresh(&root, "W", &data, true).unwrap();
        assert_eq!(score("W", &data, "anything").unwrap().len(), 1);

        log_choice("W", &data, "spaghetti", "Cooking.md", "append").unwrap();
        let log = std::fs::read_to_string(data.join("rough-notes/choices-W.jsonl")).unwrap();
        assert!(log.contains("\"chosen\":\"Cooking.md\""));
    }
}
