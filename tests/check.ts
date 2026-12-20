import { isDeepStrictEqual } from "node:util";

/** Prints one check, and makes the test file fail when the values differ. */
export function eq(name: string, actual: unknown, expected: unknown): void {
  if (isDeepStrictEqual(actual, expected)) return console.log(`  ok   ${name}`);
  process.exitCode = 1;
  console.log(`  FAIL ${name}\n       expected ${JSON.stringify(expected)}\n       actual   ${JSON.stringify(actual)}`);
}
