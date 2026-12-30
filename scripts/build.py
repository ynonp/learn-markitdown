"""Build the Pages catalog from lesson metadata without executing lesson code."""

import json
import re
import shutil
import sys
from datetime import date
from html import escape
from pathlib import Path

ROOT = Path("site/lessons")
SLUG = r"[a-z0-9]+(?:-[a-z0-9]+)*"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def check_patch(entries):
    """Accept only new regular files in one previously absent lesson directory."""
    folders = set()
    for entry in entries:
        status, path = entry.split("\t")
        require(status == "A", f"Expected addition: {entry}")
        file = Path(path)
        require(file.is_relative_to(ROOT) and len(file.parts) == 4, path)
        folders.add(file.parent)
        require(file.is_file() and not file.is_symlink(), path)
    require(len(folders) == 1, "Expected exactly one lesson")
    folder = folders.pop()
    require(set(folder.iterdir()) == {Path(e.split("\t")[1]) for e in entries},
            "Cannot extend an existing lesson")


def catalog():
    topics = set()
    for folder in sorted(ROOT.glob("*"), reverse=True):
        require(not folder.is_symlink() and folder.is_dir(), folder)
        match = re.fullmatch(rf"(\d{{4}}-\d{{2}}-\d{{2}})-({SLUG})", folder.name)
        require(match, folder)
        day, topic = match.groups()
        date.fromisoformat(day)
        require(topic not in topics, f"Repeated topic: {topic}")
        topics.add(topic)
        for file in folder.iterdir():
            require(not file.is_symlink() and file.is_file() and
                    re.fullmatch(rf"{SLUG}\.(html|css|js|json)", file.name), file)
        require((folder / "index.html").read_text().strip(), "Empty lesson")
        data = json.loads((folder / "lesson.json").read_text())
        minutes = data["minutes"]
        require(type(minutes) is int and 5 <= minutes <= 15, "Expected 5–15 minutes")
        title, summary = (escape(data[key].strip()) for key in ("title", "summary"))
        require(title and summary, "Missing title or summary")
        yield f"""<li><a href="lessons/{folder.name}/">
          <small>{day} · {minutes} min</small>
          <h2>{title}</h2><p>{summary}</p><strong>Practice →</strong>
        </a></li>"""


if __name__ == "__main__":
    if "--check-patch" in sys.argv:
        check_patch(sys.stdin.read().splitlines())
    cards = "\n".join(catalog())
    content = f"<ul>{cards}</ul>" if cards else "<p>No lessons yet. Check back after the first tutor run.</p>"
    template = Path("site/index.html").read_text()
    shutil.copytree("site", "_site", dirs_exist_ok=True)
    Path("_site/index.html").write_text(template.replace("<!-- lessons -->", content))
