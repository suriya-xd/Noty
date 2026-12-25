"""Tests the Noetic skill's word check: python3 tests/check_words_test.py"""
import hashlib
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).parent.parent / "skills/noetic/scripts/check_words.py"


def blob(text):
    data = text.encode()
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def check(before, after, moved=(), sha=None):
    """Runs the script on {path: text} dictionaries; returns (passed, output)."""
    with tempfile.TemporaryDirectory() as tmp:
        for side, files in (("before", before), ("after", after)):
            (Path(tmp) / side).mkdir()
            for path, text in files.items():
                full = Path(tmp) / side / path
                full.parent.mkdir(parents=True, exist_ok=True)
                full.write_bytes(text.encode())
        shas = {p: blob(t) for p, t in before.items()} if sha is None else sha
        args = [sys.executable, str(SCRIPT), "--before", f"{tmp}/before", "--after", f"{tmp}/after"]
        for path, value in shas.items():
            args += ["--sha", f"{path}={value}"]
        for old, new in moved:
            args += ["--moved", f"{old}={new}"]
        run = subprocess.run(args, capture_output=True, text=True, encoding="utf-8")
        return run.returncode == 0, run.stdout + run.stderr


class WordCheck(unittest.TestCase):
    def ok(self, before, after, **kw):
        passed, out = check(before, after, **kw)
        self.assertTrue(passed, out)
        return out

    def refused(self, before, after, **kw):
        passed, out = check(before, after, **kw)
        self.assertFalse(passed, out)
        self.assertNotIn("Traceback", out)
        return out

    def one(self, before, after):
        return {"n.md": before}, {"n.md": after}

    # Restructuring that must be possible
    def test_unchanged(self):
        self.ok(*self.one("teh plan\n", "teh plan\n"))

    def test_lines_to_heading_and_list(self):
        self.ok(*self.one("Trip\npasport\ncharger\n", "# Trip\n\n- pasport\n- charger\n"))

    def test_comma_list_to_bullets(self):
        self.ok(*self.one("milk, egs, bread\n", "- milk\n- egs\n- bread\n"))

    def test_sections_reordered(self):
        self.ok(*self.one("# A\none two\n# B\nthree\n", "# B\nthree\n\n# A\none two\n"))

    def test_table(self):
        self.ok(*self.one("rent 900\nfood 200\n", "| rent | 900 |\n|---|---|\n| food | 200 |\n"))

    def test_bold_and_tasks_added(self):
        self.ok(*self.one("call mum\n", "- [ ] **call mum**\n"))

    def test_split_with_link_to_new_note(self):
        self.ok({"n.md": "intro\nrecipe one\n"}, {"n.md": "intro\n\n- [[Recipe]]\n", "Recipe.md": "recipe one\n"})

    def test_merge(self):
        self.ok({"a.md": "one\n", "b.md": "two\n"}, {"a.md": "one\n\ntwo\n"})

    def test_move_updates_links(self):
        self.ok(
            {"i.md": "see [[Old/Plan#Goals|the plan]] and [[Plan]]\n", "Old/Plan.md": "x\n"},
            {"i.md": "see [[New/Scheme#Goals|the plan]] and [[Scheme]]\n", "New/Scheme.md": "x\n"},
            moved=[("Old/Plan.md", "New/Scheme.md")],
        )

    def test_existing_words_linked(self):
        self.ok(*self.one("ask Sam about it\n", "ask [[Sam]] about it\n"))

    # Corrections and rewording that must be refused
    def test_spelling_fixed(self):
        self.assertIn("teh", self.refused(*self.one("teh plan\n", "the plan\n")))

    def test_capital_fixed(self):
        self.refused(*self.one("monday tasks\n", "# Monday tasks\n"))

    def test_apostrophe_fixed(self):
        self.refused(*self.one("dont go\n", "don't go\n"))

    def test_punctuation_added(self):
        self.refused(*self.one("I went home\n", "I went home.\n"))

    def test_comma_removed_mid_sentence(self):
        self.refused(*self.one("no, stop it\n", "no stop it\n"))

    def test_number_fixed(self):
        self.refused(*self.one("2 + 2 = 5\n", "2 + 2 = 4\n"))

    def test_repeated_word_removed(self):
        self.refused(*self.one("go to to town\n", "go to town\n"))

    def test_words_swapped_in_sentence(self):
        self.refused(*self.one("I did not pay but she did\n", "I did pay but she did not\n"))

    def test_heading_added(self):
        self.refused(*self.one("milk\n", "# Shopping\nmilk\n"))

    def test_text_lost(self):
        self.refused({"a.md": "one\n", "b.md": "two\n"}, {"a.md": "one\n"})

    def test_everything_lost(self):
        self.refused({"a.md": "one\n"}, {})

    def test_link_removed(self):
        self.refused(*self.one("ask [[Sam]]\n", "ask Sam\n"))

    def test_broken_link_fixed(self):
        self.refused(*self.one("ask [[Smaa]]\n", "ask [[Sam]]\n"))

    def test_task_ticked_or_unticked(self):
        self.refused(*self.one("- [ ] call\n", "- [x] call\n"))
        self.refused(*self.one("- [x] call\n", "- [ ] call\n"))
        self.refused(*self.one("- [ ] call\n", "- call\n"))

    def test_code_changed(self):
        self.refused(*self.one("```\na  = 1\n```\n", "```\na = 1\n```\n"))

    def test_frontmatter_changed(self):
        self.refused(*self.one("---\ncreated: 2026\n---\nhi\n", "---\ncreated: 2025\n---\nhi\n"))

    def test_frontmatter_and_code_kept(self):
        self.ok(*self.one("---\na: 1\n---\nhi\n```\nx  y\n```\n", "---\na: 1\n---\n```\nx  y\n```\n\n# hi\n"))

    # The copy itself
    def test_typo_fixed_while_copying(self):
        self.assertIn("copy", self.refused(*self.one("the plan\n", "the plan\n"), sha={"n.md": blob("teh plan\n")}))

    def test_sha_missing(self):
        self.refused(*self.one("a\n", "a\n"), sha={})

    def test_canvas_refused(self):
        self.refused({"b.canvas": "{}"}, {"b.canvas": "{}"})

    def test_prints_sha_to_confirm_the_save(self):
        self.assertIn(blob("- teh\n"), self.ok(*self.one("teh\n", "- teh\n")))


if __name__ == "__main__":
    unittest.main()
