use std::path::Path;

fn main() {
    // Rough note suggestions build the embedding model into the app (src/embeddings.rs). It is
    // downloaded by `node scripts/fetch-model.mjs`. Without it the app still builds, with
    // suggestions turned off, except a release build, which must not ship without them.
    println!("cargo::rustc-check-cfg=cfg(noetic_model)");
    println!("cargo::rerun-if-changed=models/all-MiniLM-L6-v2");
    let dir = Path::new("models/all-MiniLM-L6-v2");
    if dir.join("model_quantized.onnx").is_file() && dir.join("vocab.txt").is_file() {
        println!("cargo::rustc-cfg=noetic_model");
    } else if std::env::var("PROFILE").as_deref() == Ok("release") {
        panic!("The suggestions model is missing. Run `node scripts/fetch-model.mjs` first.");
    } else {
        println!("cargo::warning=The suggestions model is missing, so suggestions are off in this build. Run `node scripts/fetch-model.mjs`.");
    }
    link_clang_runtime();
    tauri_build::build()
}

/// ONNX Runtime's prebuilt macOS library uses `@available`, which calls
/// `__isPlatformVersionAtLeast` from clang's runtime. Rust links that only through its own
/// compiler-builtins, and a release build (LTO) leaves it out, so link clang's runtime directly.
fn link_clang_runtime() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("macos") {
        return;
    }
    let Ok(out) = std::process::Command::new("xcrun").args(["clang", "-print-resource-dir"]).output() else {
        return;
    };
    let dir = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let lib = Path::new(&dir).join("lib/darwin/libclang_rt.osx.a");
    if lib.is_file() {
        println!("cargo::rustc-link-arg={}", lib.display());
    }
}
