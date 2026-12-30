import json
import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from build import catalog, check_patch


class LessonTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(os.chdir, Path.cwd())
        os.chdir(tmp.name)
        self.folder = Path("site/lessons/2026-01-02-dispatch")

    def lesson(self, folder, minutes=10):
        folder.mkdir(parents=True)
        (folder / "index.html").write_text("<p>Practice</p>")
        (folder / "lesson.json").write_text(json.dumps({
            "title": "<Dispatch>", "summary": "Choose a converter", "minutes": minutes
        }))
        return [f"A\t{file}" for file in folder.iterdir()]

    def test_empty_then_newest_first(self):
        self.assertEqual(list(catalog()), [])
        check_patch(self.lesson(self.folder))
        self.lesson(self.folder.with_name("2026-01-01-plugins"))
        cards = list(catalog())
        self.assertEqual(len(cards), 2)
        self.assertIn('href="lessons/2026-01-02-dispatch/"', cards[0])
        self.assertIn("&lt;Dispatch&gt;", cards[0])

    def test_repeated_topic(self):
        self.lesson(self.folder)
        self.lesson(self.folder.with_name("2026-01-03-dispatch"))
        with self.assertRaises(ValueError):
            list(catalog())

    def test_invalid_duration(self):
        self.lesson(self.folder, 16)
        with self.assertRaises(ValueError):
            list(catalog())

    def test_reject_mixed_or_partial_patch(self):
        patch = self.lesson(self.folder)
        for entries in [[], patch[:1], patch + ["A\tsite/index.html"],
                        patch + ["M\tscripts/build.py"], patch + ["D\tREADME.md"],
                        patch + self.lesson(self.folder.with_name("2026-01-03-extra"))]:
            with self.assertRaises(ValueError):
                check_patch(entries)

    def test_reject_symlink_and_invalid_extension(self):
        patch = self.lesson(self.folder)
        file = self.folder / "style.css"
        file.symlink_to("index.html")
        with self.assertRaises(ValueError):
            check_patch(patch + [f"A\t{file}"])
        file.unlink()
        (self.folder / "bad.py").touch()
        with self.assertRaises(ValueError):
            list(catalog())


if __name__ == "__main__":
    unittest.main()
