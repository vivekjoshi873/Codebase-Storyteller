import ast
import os
import re
from pathlib import Path

SKIP_DIRS = {
    ".cache",
    ".git",
    ".hg",
    ".mypy_cache",
    ".next",
    ".nuxt",
    ".output",
    ".pytest_cache",
    ".ruff_cache",
    ".storybook",
    ".tox",
    ".turbo",
    ".venv",
    "__mocks__",
    "__pycache__",
    "__tests__",
    "build",
    "coverage",
    "cypress",
    "dist",
    "docs",
    "documentation",
    "e2e",
    "fixtures",
    "generated",
    "mocks",
    "node_modules",
    "out",
    "playwright",
    "public",
    "site-packages",
    "stories",
    "storybook",
    "test",
    "tests",
    "vendor",
    "venv",
}

CODE_EXTENSIONS = {".py", ".ts", ".tsx"}


# ---------------------------------------------------------------------------
# PART A — module map
# ---------------------------------------------------------------------------

def _build_module_map(repo_path: str) -> dict[str, str]:
    """Build a mapping from every importable Python module name to its
    relative file path inside the repository.

    For a file at  ``src/click/core.py``  the following entries are stored:

        ``"src.click.core"``  → ``"src/click/core.py"``
        ``"click.core"``      → ``"src/click/core.py"``
        ``"core"``            → ``"src/click/core.py"``

    For a package init file at  ``src/click/__init__.py``:

        ``"src.click"``  → ``"src/click/__init__.py"``
        ``"click"``      → ``"src/click/__init__.py"``

    The first assignment wins, so more-specific (longer) dot-paths take
    priority over shorter aliases when there are conflicts.

    Returns
    -------
    dict[str, str]
        Keys are dot-separated module name strings.
        Values are forward-slash relative file paths.
    """
    module_map: dict[str, str] = {}
    repo_root = Path(repo_path)

    for root, dirs, files in os.walk(repo_path):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        for filename in files:
            if not filename.endswith(".py"):
                continue

            full_path = Path(root) / filename
            try:
                rel_path = str(full_path.relative_to(repo_root)).replace("\\", "/")
            except ValueError:
                continue

            # Build the full dot-path for this file.
            # e.g. "src/click/core.py" → "src.click.core"
            # e.g. "src/click/__init__.py" → "src.click.__init__"
            parts = rel_path.replace("/", ".").removesuffix(".py")

            if filename == "__init__.py":
                # The package itself is importable without __init__
                # "src.click.__init__" → package key is "src.click"
                package_dot_path = parts.removesuffix(".__init__")
                # Store every suffix of the package path
                segments = package_dot_path.split(".")
                for i in range(len(segments)):
                    suffix = ".".join(segments[i:])
                    if suffix not in module_map:
                        module_map[suffix] = rel_path
            else:
                # Regular module file
                segments = parts.split(".")
                for i in range(len(segments)):
                    suffix = ".".join(segments[i:])
                    if suffix not in module_map:
                        module_map[suffix] = rel_path

    return module_map


# ---------------------------------------------------------------------------
# PART B — resolve a single Python import string → file path
# ---------------------------------------------------------------------------

def _resolve_python_import(
    module_name: str,
    current_file: str,
    module_map: dict[str, str],
    level: int = 0,
) -> str | None:
    """Resolve a Python import to a repository-relative file path.

    Three cases are handled:

    Case 1 — Absolute import (level == 0):
        ``import click.core``   →  look up ``"click.core"`` in module_map
        ``import os``           →  look up ``"os"`` → not found → None
        ``from click import x`` →  look up ``"click"`` in module_map

    Case 2 — Relative same-package (level == 1, leading single dot):
        ``from .utils import x``  inside ``src/click/core.py``
        current_dir = ``src/click``
        candidate   = ``src/click/utils.py``
        Check if that path appears as a value in module_map.

    Case 3 — Relative parent-package (level >= 2, two or more dots):
        ``from ..types import x``  inside ``src/click/parser.py``
        Go up *level* directory segments from the file's directory,
        then append module_name + ".py".

    Returns
    -------
    str | None
        A forward-slash relative file path, or None if unresolvable.
        Never returns current_file (no self-loops).
    """
    resolved: str | None = None

    if level == 0:
        # Absolute import — look up in the module map directly.
        resolved = module_map.get(module_name)

    else:
        # Relative import — navigate from the current file's directory.
        # Split the current file into directory segments.
        current_parts = current_file.split("/")
        # current_parts[-1] is the filename; everything before is the dir.
        dir_parts = current_parts[:-1]

        # Go up (level - 1) times from the current directory.
        # level=1 → stay in current dir (0 steps up)
        # level=2 → go up 1 dir
        go_up = level - 1
        if go_up > len(dir_parts):
            return None
        base_parts = dir_parts[: len(dir_parts) - go_up] if go_up else dir_parts

        if module_name:
            # e.g. from .utils import x  → base_parts + ["utils.py"]
            candidate = "/".join(base_parts) + "/" + module_name.replace(".", "/") + ".py"
        else:
            # e.g. from . import x  — caller handles per-name resolution
            # This function is not called in that form; see _python_edges.
            return None

        # Check whether the candidate path actually exists in the map values.
        all_values = set(module_map.values())
        if candidate in all_values:
            resolved = candidate
        else:
            # Try as a package __init__
            init_candidate = "/".join(base_parts) + "/" + module_name.replace(".", "/") + "/__init__.py"
            if init_candidate in all_values:
                resolved = init_candidate

    if resolved is None:
        return None
    if resolved == current_file:
        return None  # no self-loops
    return resolved


# ---------------------------------------------------------------------------
# PART C — resolve a single TypeScript/TSX import string → file path
# ---------------------------------------------------------------------------

def _resolve_typescript_import(
    target: str,
    current_file: str,
    all_file_paths: set[str],
) -> str | None:
    """Resolve a TypeScript import specifier to a repository-relative path.

    Only relative imports (starting with ``.`` or ``..``) are considered
    internal.  Everything else (``react``, ``lodash``, ``d3`` …) is
    returned as None and discarded.

    Resolution order for a target ``"./utils"``:
      1. ``<dir>/utils.ts``
      2. ``<dir>/utils.tsx``
      3. ``<dir>/utils.js``
      4. ``<dir>/utils.jsx``
      5. ``<dir>/utils/index.ts``
      6. ``<dir>/utils/index.tsx``

    Returns
    -------
    str | None
        Forward-slash relative path, or None if not found.
    """
    if not (target.startswith("./") or target.startswith("../")):
        return None

    current_dir = "/".join(current_file.split("/")[:-1])
    # Resolve the relative path using os.path (handles ".." correctly).
    joined = os.path.normpath(os.path.join(current_dir, target))
    normalized = joined.replace("\\", "/")

    # Try explicit extensions first.
    for ext in (".ts", ".tsx", ".js", ".jsx"):
        candidate = normalized + ext
        if candidate in all_file_paths:
            return candidate

    # Try index files.
    for ext in (".ts", ".tsx"):
        candidate = normalized + "/index" + ext
        if candidate in all_file_paths:
            return candidate

    return None


# ---------------------------------------------------------------------------
# Internal edge collectors
# ---------------------------------------------------------------------------

def _python_edges(
    filepath: str,
    content: str,
    module_map: dict[str, str],
) -> list[dict[str, str]]:
    """Parse *content* as Python source and return resolved import edges.

    Handles:
    - ``import foo``  /  ``import foo.bar``
    - ``from foo import x``  (absolute)
    - ``from .foo import x``  (relative, level=1)
    - ``from ..foo import x``  (relative, level=2)
    - ``from . import x, y``  (relative, no module name — resolve each name)

    Edges whose target cannot be resolved to a known file are silently
    discarded.
    """
    edges: list[dict[str, str]] = []
    try:
        tree = ast.parse(content)
    except SyntaxError:
        return edges

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            # ``import foo``  or  ``import foo.bar``
            for alias in node.names:
                resolved = _resolve_python_import(
                    alias.name, filepath, module_map, level=0
                )
                if resolved:
                    edges.append({"from": filepath, "to": resolved})

        elif isinstance(node, ast.ImportFrom):
            level = node.level or 0

            if node.module:
                # ``from foo import x``  /  ``from .foo import x``
                resolved = _resolve_python_import(
                    node.module, filepath, module_map, level=level
                )
                if resolved:
                    edges.append({"from": filepath, "to": resolved})
            elif level > 0:
                # ``from . import x, y``  — no module string, resolve each name
                current_parts = filepath.split("/")
                dir_parts = current_parts[:-1]
                go_up = level - 1
                if go_up <= len(dir_parts):
                    base_parts = dir_parts[: len(dir_parts) - go_up] if go_up else dir_parts
                    all_values = set(module_map.values())
                    for alias in node.names:
                        name = alias.name
                        candidate = "/".join(base_parts) + "/" + name + ".py"
                        if candidate in all_values:
                            if candidate != filepath:
                                edges.append({"from": filepath, "to": candidate})
                        else:
                            init_candidate = "/".join(base_parts) + "/" + name + "/__init__.py"
                            if init_candidate in all_values and init_candidate != filepath:
                                edges.append({"from": filepath, "to": init_candidate})

    return edges


def _typescript_edges(
    filepath: str,
    content: str,
    all_file_paths: set[str],
) -> list[dict[str, str]]:
    """Parse *content* for TypeScript/TSX import statements and return
    resolved edges.

    Only relative imports (``./foo``, ``../bar``) are considered; absolute
    specifiers (``react``, ``lodash`` …) are discarded immediately so they
    never reach D3.
    """
    edges: list[dict[str, str]] = []
    pattern = re.compile(
        r"""import\s+(?:[\w*{}\s,]+\s+from\s+)?['"]([^'"]+)['"]""",
        re.MULTILINE,
    )
    for match in pattern.finditer(content):
        target = match.group(1)
        # Discard external packages immediately.
        if not (target.startswith("./") or target.startswith("../")):
            continue
        resolved = _resolve_typescript_import(target, filepath, all_file_paths)
        if resolved and resolved != filepath:
            edges.append({"from": filepath, "to": resolved})

    return edges


# ---------------------------------------------------------------------------
# Deduplication helpers (unchanged from original)
# ---------------------------------------------------------------------------

def _dedupe_nodes(nodes: list[dict]) -> list[dict]:
    seen: set[str] = set()
    unique: list[dict] = []
    for node in nodes:
        if node["id"] not in seen:
            seen.add(node["id"])
            unique.append(node)
    return unique


def _dedupe_edges(edges: list[dict]) -> list[dict]:
    seen: set[tuple[str, str]] = set()
    unique: list[dict] = []
    for edge in edges:
        key = (edge["from"], edge["to"])
        if key not in seen:
            seen.add(key)
            unique.append(edge)
    return unique


# ---------------------------------------------------------------------------
# Public entry point
# ---------------------------------------------------------------------------

def build_graph(
    repo_path: str,
    preloaded_files: list[tuple[str, str]] | None = None,
) -> dict:
    """Walk *repo_path* and return a D3-compatible dependency graph.

    Nodes are every ``.py``, ``.ts``, and ``.tsx`` file found (excluding
    directories in SKIP_DIRS), or the optional *preloaded_files* list of
    ``(rel_path, content)`` pairs when callers already scanned the tree.

    Edges connect files through their import statements.  Both ends of
    every edge are guaranteed to be valid node IDs — edges pointing to
    unresolvable targets (stdlib, third-party packages, missing files) are
    filtered out before the data is returned.

    Returns
    -------
    dict
        ``{"nodes": [...], "edges": [...]}``
    """
    nodes: list[dict] = []
    raw_edges: list[dict] = []
    repo_root = Path(repo_path)

    # ------------------------------------------------------------------
    # Step 1 — build the Python module-name → file-path lookup table.
    # ------------------------------------------------------------------
    module_map = _build_module_map(repo_path)

    # ------------------------------------------------------------------
    # Step 2 — collect every code file path for TypeScript resolution.
    # ------------------------------------------------------------------
    file_entries: list[tuple[str, str]] = []
    if preloaded_files is not None:
        file_entries = list(preloaded_files)
    else:
        for root, dirs, files in os.walk(repo_path):
            dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
            for filename in files:
                full_path = Path(root) / filename
                if full_path.suffix.lower() not in CODE_EXTENSIONS:
                    continue
                try:
                    rel = str(full_path.relative_to(repo_root)).replace("\\", "/")
                except ValueError:
                    continue
                try:
                    content = full_path.read_text(encoding="utf-8", errors="ignore")
                except OSError:
                    continue
                file_entries.append((rel, content))

    all_file_paths: set[str] = {rel for rel, _content in file_entries}

    # ------------------------------------------------------------------
    # Step 3 — build nodes and edges from the selected files.
    # ------------------------------------------------------------------
    for rel_path, content in file_entries:
        filename = Path(rel_path).name
        ext = Path(rel_path).suffix.lower()
        nodes.append({"id": rel_path, "label": filename})

        if ext == ".py":
            raw_edges.extend(_python_edges(rel_path, content, module_map))
        else:
            raw_edges.extend(_typescript_edges(rel_path, content, all_file_paths))

    # ------------------------------------------------------------------
    # Step 4 — final safety filter: remove any edge whose source or
    # target is not a known node ID, and strip self-loops.
    # ------------------------------------------------------------------
    valid_ids = {node["id"] for node in nodes}
    edges = [
        e
        for e in raw_edges
        if e["from"] in valid_ids
        and e["to"] in valid_ids
        and e["from"] != e["to"]
    ]

    # ------------------------------------------------------------------
    # Step 5 — debug summary printed to stdout (visible in uvicorn log).
    # ------------------------------------------------------------------
    print(f"[graph_builder] {len(nodes)} nodes, {len(edges)} edges")
    if edges:
        print(f"[graph_builder] sample: {edges[0]}")
    else:
        print("[graph_builder] WARNING: zero edges after resolution")

    # ------------------------------------------------------------------
    # Step 6 — return deduplicated result.
    # ------------------------------------------------------------------
    return {
        "nodes": _dedupe_nodes(nodes),
        "edges": _dedupe_edges(edges),
    }
