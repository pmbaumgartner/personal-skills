"""Measure cross-component cycles in a resolved dependency graph without modifying it."""

import argparse
import json
from pathlib import Path


def read_graph(path):
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("edges"), list):
        raise ValueError("expected an object with nodes and edges arrays")
    nodes = data.get("nodes")
    if not isinstance(nodes, list) or not nodes:
        raise ValueError("expected a nonempty nodes array")
    if any(not isinstance(n, str) or not n.strip() for n in nodes):
        raise ValueError("each node must be a nonempty name")
    if len(set(nodes)) != len(nodes):
        raise ValueError("duplicate node names")
    nodes = set(nodes)
    edges = set()
    for pair in data["edges"]:
        if not isinstance(pair, list) or len(pair) != 2 or not all(
            isinstance(n, str) and n in nodes for n in pair
        ):
            raise ValueError(f"expected a pair of known nodes, got {pair!r}")
        edges.add(tuple(pair))
    return nodes, edges


def finish_order(outgoing):
    """Iterative DFS also handles paths deeper than Python's recursion limit."""
    seen = set()
    order = []
    for start in outgoing:
        if start in seen:
            continue
        seen.add(start)
        stack = [(start, iter(outgoing[start]))]
        while stack:
            node, neighbors = stack[-1]
            other = next(neighbors, None)
            if other is None:
                order.append(node)
                stack.pop()
            elif other not in seen:
                seen.add(other)
                stack.append((other, iter(outgoing[other])))
    return order


def measure(nodes, edges):
    # Kosaraju's second pass finds each strongly connected component once.
    outgoing = {node: [] for node in nodes}
    incoming = {node: [] for node in nodes}
    for src, dst in edges:
        outgoing[src].append(dst)
        incoming[dst].append(src)

    groups = []
    for root in reversed(finish_order(outgoing)):
        if root not in incoming:
            continue
        group = []
        pending = [root]
        while pending:
            node = pending.pop()
            if node in incoming:
                group.append(node)
                pending.extend(incoming.pop(node))
        if len(group) > 1:
            groups.append(sorted(group))

    return {
        "nodes": len(nodes),
        "cross_component_edges": sum(src != dst for src, dst in edges),
        "self_loops": sorted(src for src, dst in edges if src == dst),
        "nodes_in_cycles": sum(map(len, groups)),
        "cyclic_groups": sorted(groups, key=lambda group: (-len(group), group)),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("graph", type=Path, help="JSON with nodes and [dependent, dependency] edges")
    parser.add_argument(
        "--remove", nargs=2, action="append", default=[], metavar=("FROM", "TO"),
        help="simulate removing this edge (repeatable)",
    )
    args = parser.parse_args()
    try:
        nodes, edges = read_graph(args.graph)
        remove = {tuple(pair) for pair in args.remove}
        if remove - edges:
            raise ValueError(f"cannot remove missing edges {sorted(remove - edges)}")
    except (ValueError, OSError) as error:
        parser.error(str(error))
    report = {"observed": measure(nodes, edges)}
    if remove:
        report["simulation"] = {"removed": sorted(remove), **measure(nodes, edges - remove)}
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
