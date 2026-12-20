import { findFences } from "../src/notes/codeFences";
import { eq } from "./check";

console.log("\nfenced code blocks");
eq("both fences and what is between them", findFences(["a", "```js", "x", "```", "b"]), [{ from: 1, to: 3 }]);
eq("an indented block, as under a list item", findFences(["- item", "    ```", "    x", "    ```"]), [{ from: 1, to: 3 }]);
eq("tildes, which the other kind of fence doesn't close", findFences(["~~~", "```", "~~~", "b"]), [{ from: 0, to: 2 }]);
eq("backticks around words on one line are not a fence", findFences(["```a```", "b"]), []);
eq("a longer fence holds a shorter one", findFences(["````md", "```", "x", "```", "````", "b"]), [{ from: 0, to: 4 }]);
eq("one left open runs to the end", findFences(["a", "```", "x", ""]), [{ from: 1, to: 3 }]);
