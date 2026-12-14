#!/usr/bin/env python3
"""Fail if anything that could be people's data is about to enter git.

Blocks images, spreadsheets, CSV, ONNX models and JSON/JSONL files anywhere except an allow-list of
code config. Run by CI on every push and by pre-commit before every commit.
Usage: guard_no_data.py [files...]   (no args = every tracked file)
"""
import subprocess
import sys
from pathlib import PurePosixPath

BLOCK_EXT = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif", ".avif", ".gif", ".bmp", ".tif", ".tiff",
             ".csv", ".tsv", ".xlsx", ".xls", ".ods", ".json", ".jsonl", ".onnx", ".traineddata", ".zip", ".pdf", ".docx"}
ALLOW = {"config.example.json", "web/manifest.json", ".vscode/settings.json"}
ALLOW_PREFIX = ("web/icons/",)  # app icons, drawn in code — not photos of people
BLOCK_DIRS = {"faces", "photos", "data", "_people_work", "People", "canva pics", "_duplicates", "_requested"}
MAX_BYTES = 300_000


def bad(path: str, size: int | None):
    p = PurePosixPath(path)
    if path in ALLOW or path.startswith(ALLOW_PREFIX):
        return None
    if p.suffix.lower() in BLOCK_EXT:
        return f"data-like file type {p.suffix}"
    if any(part in BLOCK_DIRS for part in p.parts[:-1]):
        return "inside a data folder"
    if size is not None and size > MAX_BYTES and p.suffix not in {".html", ".js", ".py", ".md"}:
        return f"large file ({size // 1000} KB)"
    return None


def main(argv):
    files = argv or subprocess.run(["git", "ls-files"], capture_output=True, text=True, check=True).stdout.split()
    problems = []
    for f in files:
        try:
            import os
            size = os.path.getsize(f)
        except OSError:
            size = None
        why = bad(f.replace("\\", "/"), size)
        if why:
            problems.append(f"  {f}: {why}")
    if problems:
        print("Refusing: these look like people's data, which belongs in Google Drive, not git:\n" + "\n".join(problems))
        print("If a file is really code config, add it to ALLOW in scripts/guard_no_data.py.")
        return 1
    print(f"guard: {len(files)} files checked, no data found")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
