"""Checks that restructured notes still have exactly the words their author wrote.

    python3 check_words.py --before before --after after \
        --sha "Trip.md=<sha GitHub gave for it>" [--moved "Old/Plan.md=New/Plan.md"]

--before  folder with the notes as they are on GitHub, --after as they would become. Both use the
          notes' paths in the repository, and hold only the notes this change touches.
--sha     GitHub's sha of each note in --before: proves the copy is exact.
--moved   a note that was moved or renamed, so links to it may follow.

Passes when no word was added, removed or changed, and every line of the result is a run of words
from the original. Headings, lists, tables, bold, order and links around existing words are free.
"""

import argparse
import hashlib
import re
import sys
from collections import Counter
from pathlib import Path

LINK = re.compile(r"\[\[([^\[\]#|\r\n]+)(#[^\[\]|\r\n]+)?(\\?\|[^\[\]\r\n]+)?\]\]")
FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})")
RULE = re.compile(r"^\s*([-*_])(\s*\1){2,}\s*$")
MARKER = re.compile(r"^\s*(?:>\s?|#{1,6}\s+|[-*+]\s+|\d{1,3}[.)]\s+)")
TASK = re.compile(r"^\s*\[([ xX])\]\s+")
SEPARATOR_ROW = re.compile(r"^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$")
DROPPABLE = ",;:"  # may go from the end of a line that becomes a list item, cell or heading


def sha_of(data):
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def title(path):
    return re.sub(r"\.md$", "", path.rsplit("/", 1)[-1], flags=re.I)


def without_md(path):
    return re.sub(r"\.md$", "", path, flags=re.I)


class Note:
    """A note taken apart: its pieces of text (lines and table cells) as words, and what must stay."""

    def __init__(self, text, rename=None, new_notes=()):
        self.pieces = []
        self.verbatim = Counter()  # code blocks and frontmatter
        self.links = Counter()
        self.tasks = Counter()
        self.rename = rename or (lambda target: target)
        self.new_notes = {n.lower() for n in new_notes}
        lines = text.replace("\r\n", "\n").split("\n")
        i = 0
        if lines[0].strip() == "---" and "---" in [l.strip() for l in lines[1:]]:
            end = 1 + [l.strip() for l in lines[1:]].index("---")
            self.verbatim["\n".join(lines[: end + 1])] += 1
            i = end + 1
        while i < len(lines):
            fence = FENCE.match(lines[i])
            if fence:
                mark = fence.group(1)
                end = i + 1
                while end < len(lines) and not re.match(rf"^ {{0,3}}{re.escape(mark[0])}{{{len(mark)},}}\s*$", lines[end]):
                    end += 1
                self.verbatim["\n".join(lines[i : end + 1])] += 1
                i = end + 1
                continue
            self.line(lines[i])
            i += 1

    def line(self, line):
        if not line.strip() or RULE.match(line) or re.match(r"^\s*=+\s*$", line):
            return
        if line.lstrip().startswith("|"):
            if not SEPARATOR_ROW.match(line):
                for cell in re.split(r"(?<!\\)\|", line):
                    self.piece(cell)
            return
        while MARKER.match(line):
            line = MARKER.sub("", line, count=1)
        task = TASK.match(line)
        if task:
            self.tasks["open" if task.group(1) == " " else "done"] += 1
            line = line[task.end() :]
        self.piece(line)

    def piece(self, text):
        alone = LINK.fullmatch(text.strip())
        if alone and alone.group(1).strip().lower() in self.new_notes:
            return  # a line that only points to a note this change created

        def link(m):
            target = self.rename(m.group(1).strip())
            self.links[(target, m.group(2) or "", (m.group(3) or "").lstrip("\\"))] += 1
            return target + (m.group(2) or "") + (m.group(3) or "").lstrip("\\")

        words = LINK.sub(link, text).replace("**", "").split()
        if words:
            self.pieces.append(words)


def renamer(moves):
    by_target = {}
    for old, new in moves:
        by_target[without_md(old).lower()] = without_md(new)
        by_target.setdefault(title(old).lower(), title(new))

    def rename(target):
        md = target.lower().endswith(".md")
        new = by_target.get(without_md(target).lower())
        return target if new is None else new + (".md" if md else "")

    return rename


def is_run_of(piece, stream):
    """Whether the words follow each other in the original; the last may have lost its comma."""
    n = len(piece)
    for at in range(len(stream) - n + 1):
        if stream[at : at + n - 1] == piece[:-1]:
            last = stream[at + n - 1]
            if last is not None and piece[-1] in (last, last.rstrip(DROPPABLE)):
                return True
    return False


def compare(before, after, moves):
    problems = []
    created = [p for p in after if p not in before]
    names = {title(p) for p in created} | {without_md(p) for p in created}
    old = [Note(t, rename=renamer(moves)) for t in before.values()]
    new = [Note(t, new_notes=names) for t in after.values()]

    def words(notes):
        return Counter(w.rstrip(DROPPABLE) or w for n in notes for p in n.pieces for w in p)

    lost, added = words(old) - words(new), words(new) - words(old)
    if lost:
        problems.append("Words missing or changed: " + ", ".join(repr(w) for w in sorted(lost.elements())))
    if added:
        problems.append("Words that weren't there: " + ", ".join(repr(w) for w in sorted(added.elements())))

    if not lost and not added:
        # None between notes: a line can't run from one note into another.
        stream = [w for n in old for w in [w for p in n.pieces for w in p] + [None]]
        for note in new:
            for piece in note.pieces:
                if not is_run_of(piece, stream):
                    problems.append("Reworded, reordered inside a line, or punctuation changed: " + " ".join(piece))

    total = lambda notes, what: sum((getattr(n, what) for n in notes), Counter())
    if total(old, "verbatim") != total(new, "verbatim"):
        problems.append("A code block or the properties at the top of a note changed.")
    for (target, _, _), _ in (total(old, "links") - total(new, "links")).items():
        problems.append(f"A link was removed or changed: [[{target}]]")
    was, now = total(old, "tasks"), total(new, "tasks")
    if was["done"] != now["done"] or now["open"] < was["open"]:
        problems.append("A task was ticked, unticked, or is no longer a task.")
    return problems


def load(folder):
    root = Path(folder)
    if not root.is_dir():
        sys.exit(f"FAILED: there is no folder {folder}")
    return {p.relative_to(root).as_posix(): p.read_bytes() for p in sorted(root.rglob("*")) if p.is_file()}


def pairs(values, what):
    for value in values:
        left, sep, right = value.rpartition("=")
        if not sep or not left or not right:
            sys.exit(f'FAILED: --{what} is written "path=value", not "{value}"')
        yield left, right


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--before", required=True)
    parser.add_argument("--after", required=True)
    parser.add_argument("--sha", action="append", default=[])
    parser.add_argument("--moved", action="append", default=[])
    args = parser.parse_args()

    before, after = load(args.before), load(args.after)
    shas, moves = dict(pairs(args.sha, "sha")), list(pairs(args.moved, "moved"))
    problems = [] if before else ["There are no notes in --before."]
    for path in [*before, *after]:
        if not path.lower().endswith(".md"):
            problems.append(f"Only notes (.md) can be restructured, not {path}")
    for path, data in before.items():
        if path not in shas:
            problems.append(f"No --sha for {path}")
        elif shas[path].lower() != sha_of(data):
            problems.append(f"The copy of {path} isn't exactly what is on GitHub. Copy it again, typos included.")
    if not problems:
        try:
            text = lambda files: {p: d.decode("utf-8") for p, d in files.items()}
            problems = compare(text(before), text(after), moves)
        except UnicodeDecodeError:
            problems = ["A note isn't plain UTF-8 text."]

    if problems:
        print("FAILED: do not save this.")
        for problem in problems:
            print(" -", problem)
        sys.exit(1)
    print("PASSED: every word is as the author wrote it.")
    print("After saving, GitHub must report these shas:")
    for path, data in after.items():
        print(f"  {sha_of(data)}  {path}")


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    main()
