// Downloads the embedding model that rough note suggestions use (all-MiniLM-L6-v2, quantized,
// about 23 MB) into src-tauri/models/, where the Rust build embeds it in the app
// (src-tauri/src/embeddings.rs). Files already there with the right checksum are kept.
// Run before building: `node scripts/fetch-model.mjs`. CI runs it too.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const DIR = "src-tauri/models/all-MiniLM-L6-v2";
const BASE = "https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main";
const FILES = [
  { name: "model_quantized.onnx", url: `${BASE}/onnx/model_quantized.onnx`, sha256: "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1" },
  { name: "vocab.txt", url: `${BASE}/vocab.txt`, sha256: "07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3" },
];

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
fs.mkdirSync(DIR, { recursive: true });
for (const file of FILES) {
  const target = path.join(DIR, file.name);
  if (fs.existsSync(target) && sha256(fs.readFileSync(target)) === file.sha256) {
    console.log(`${file.name}: already there`);
    continue;
  }
  console.log(`${file.name}: downloading`);
  const res = await fetch(file.url);
  if (!res.ok) throw new Error(`${file.url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha256(buf) !== file.sha256) throw new Error(`${file.name}: checksum doesn't match; not saved`);
  fs.writeFileSync(target, buf);
}
