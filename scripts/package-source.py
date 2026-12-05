"""Create a ZIP from the files needed to build and test NYVEX Launcher."""

import argparse
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parents[1]
ROOT_FILES = (
    ".gitignore", "CHANGELOG.md", "README.md", "eslint.config.js", "index.html",
    "package.json", "package-lock.json", "tsconfig.json", "vite.config.ts",
    "core/Cargo.toml", "core/Cargo.lock", "src-tauri/Cargo.toml",
    "src-tauri/Cargo.lock", "src-tauri/build.rs", "src-tauri/tauri.conf.json",
)
SOURCE_DIRS = (
    ".github/workflows", "docs", "scripts", "src", "core/src", "core/tests",
    "core/migrations", "src-tauri/src", "src-tauri/icons", "src-tauri/capabilities",
)
SOURCE_EXTENSIONS = {
    ".cjs", ".css", ".html", ".ico", ".js", ".json", ".lock", ".md", ".mjs",
    ".png", ".py", ".rs", ".sql", ".svg", ".toml", ".ts", ".tsx", ".yaml", ".yml",
}


def main() -> None:
    version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    archive = parser.parse_args().archive.resolve()
    archive.parent.mkdir(parents=True, exist_ok=True)

    files = {ROOT / name for name in ROOT_FILES}
    for directory in SOURCE_DIRS:
        files.update(
            path for path in (ROOT / directory).rglob("*")
            if path.is_file() and path.suffix in SOURCE_EXTENSIONS and not path.is_symlink()
        )
    if any(not path.is_file() for path in files):
        raise FileNotFoundError("A required source file is missing")

    with ZipFile(archive, "w", ZIP_DEFLATED, compresslevel=9) as zip_file:
        for path in sorted(files):
            zip_file.write(path, f"NYVEX-Launcher-{version}/{path.relative_to(ROOT).as_posix()}")
    with ZipFile(archive) as zip_file:
        corrupt_file = zip_file.testzip()
        if corrupt_file:
            raise OSError(f"Source ZIP failed CRC validation: {corrupt_file}")
    print(f"{archive} ({len(files)} files)")


if __name__ == "__main__":
    main()
