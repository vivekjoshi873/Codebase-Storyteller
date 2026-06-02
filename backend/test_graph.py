"""
Verification test for graph_builder.py
Run: python test_graph.py
"""
import sys
import tempfile
import subprocess

# Add backend dir to path so graph_builder can be imported directly.
sys.path.insert(0, ".")

from graph_builder import build_graph

TEST_REPO = "https://github.com/pallets/click"

with tempfile.TemporaryDirectory() as tmp:
    print(f"Cloning {TEST_REPO} ...")
    result = subprocess.run(
        ["git", "clone", "--depth=1", TEST_REPO, tmp],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        print("Clone failed:")
        print(result.stderr)
        sys.exit(1)

    print("Building graph...")
    graph = build_graph(tmp)

    nodes = graph["nodes"]
    edges = graph["edges"]

    print(f"\nResult: {len(nodes)} nodes, {len(edges)} edges")

    if edges:
        print("Sample edges:")
        for e in edges[:5]:
            print(f"  {e['from']} -> {e['to']}")

        print("\n✓ PASS: edges are resolved to file paths")

        node_ids = {n["id"] for n in nodes}
        bad = [e for e in edges if e["to"] not in node_ids]
        if bad:
            print(f"✗ FAIL: {len(bad)} edges still point to invalid targets")
            print(f"  Example bad edge: {bad[0]}")
            sys.exit(1)
        else:
            print("✓ PASS: all edge targets are valid node IDs")
    else:
        print("✗ FAIL: zero edges — resolution not working")
        sys.exit(1)
