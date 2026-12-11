// Puts ONNX Runtime's Android library (libonnxruntime.so) in the Android app, for rough note
// suggestions (src-tauri/src/embeddings.rs loads it by name at run time). Taken from Microsoft's
// onnxruntime-android package on Maven Central, checked against a pinned checksum.
//
// Run after `tauri android init` (src-tauri/gen/android is generated):
//   node scripts/fetch-onnxruntime-android.mjs [abi ...]     default: arm64-v8a, what the app ships for
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const VERSION = "1.31.1";
const URL = `https://repo1.maven.org/maven2/com/microsoft/onnxruntime/onnxruntime-android/${VERSION}/onnxruntime-android-${VERSION}.aar`;
const SHA256 = "d4d50660300ed2c4f38ffdfd5ab5bfa3a22f995f282dda24f42ea3ea55467b49";
const JNI_LIBS = "src-tauri/gen/android/app/src/main/jniLibs";
const CACHE = path.join("src-tauri", "models", `onnxruntime-android-${VERSION}.aar`);
const abis = process.argv.slice(2).length ? process.argv.slice(2) : ["arm64-v8a"];

if (!fs.existsSync("src-tauri/gen/android/app")) {
  console.error("src-tauri/gen/android isn't there yet: run `npx tauri android init` first.");
  process.exit(1);
}

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
let aar = fs.existsSync(CACHE) ? fs.readFileSync(CACHE) : null;
if (!aar || sha256(aar) !== SHA256) {
  console.log(`Downloading onnxruntime-android ${VERSION}…`);
  const res = await fetch(URL);
  if (!res.ok) throw new Error(`${URL}: HTTP ${res.status}`);
  aar = Buffer.from(await res.arrayBuffer());
  if (sha256(aar) !== SHA256) throw new Error("The ONNX Runtime package doesn't match its checksum; not used.");
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  fs.writeFileSync(CACHE, aar);
}

/** One file out of a zip archive (an .aar is a zip), from its central directory. */
function unzipEntry(zip, name) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let at = zip.readUInt32LE(end + 16);
  const count = zip.readUInt16LE(end + 10);
  for (let i = 0; i < count; i++) {
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLen = zip.readUInt16LE(at + 28);
    const extraLen = zip.readUInt16LE(at + 30);
    const commentLen = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const entry = zip.toString("utf8", at + 46, at + 46 + nameLen);
    if (entry === name) {
      const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(dataAt, dataAt + size);
      return method === 0 ? data : zlib.inflateRawSync(data);
    }
    at += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error(`${name} isn't in the ONNX Runtime package.`);
}

for (const abi of abis) {
  const lib = unzipEntry(aar, `jni/${abi}/libonnxruntime.so`);
  const dir = path.join(JNI_LIBS, abi);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "libonnxruntime.so"), lib);
  console.log(`Added libonnxruntime.so for ${abi} (${(lib.length / 1048576).toFixed(1)} MB).`);
}
