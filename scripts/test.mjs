// Runs tests/*.test.ts, or only those whose name contains an argument: `npm test -- links`.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

const wanted = process.argv.slice(2);
const files = readdirSync("tests")
  .filter((f) => f.endsWith(".test.ts") && (!wanted.length || wanted.some((w) => f.includes(w))))
  .map((f) => `tests/${f}`);
if (!files.length) {
  console.error(`No test matches ${wanted.join(", ")}`);
  process.exit(1);
}
process.exit(spawnSync(process.execPath, ["--import", "tsx", "--test", ...files], { stdio: "inherit" }).status ?? 1);
