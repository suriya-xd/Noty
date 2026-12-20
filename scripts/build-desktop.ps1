# ============================================================================
# Noetic - Build Desktop Release Bundle (Windows / Desktop)
# ============================================================================
Write-Host ">>> Building Noetic Desktop Production Release..." -ForegroundColor Cyan

# 1. Fetch what is built into the app
Write-Host ">>> Fetching the suggestions model..." -ForegroundColor Cyan
node scripts/fetch-model.mjs
if ($LASTEXITCODE -ne 0) {
    Write-Host "[!] Couldn't fetch the model." -ForegroundColor Red
    exit 1
}

# 2. Check Rust & Cargo Prerequisites
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    Write-Host "`n[!] Rust toolchain ('cargo') was not found in your PATH." -ForegroundColor Red
    Write-Host "    Tauri requires Rust to compile native Windows desktop binaries." -ForegroundColor Yellow
    Write-Host "    Please download and run the official Rust installer: https://win.rustup.rs/" -ForegroundColor Cyan
    Write-Host "    After installation, restart your terminal and re-run this command." -ForegroundColor Gray
    exit 1
}

# 3. Build Tauri desktop bundle
Write-Host "`n>>> Building Tauri native desktop installer..." -ForegroundColor Cyan
npx tauri build
if ($LASTEXITCODE -ne 0) {
    Write-Host "[!] Tauri build failed. Check cargo/MSVC errors above." -ForegroundColor Red
    exit 1
}

Write-Host "`n[OK] Desktop production build succeeded!" -ForegroundColor Green
Write-Host "Installer output located in: src-tauri/target/release/bundle/" -ForegroundColor Cyan
