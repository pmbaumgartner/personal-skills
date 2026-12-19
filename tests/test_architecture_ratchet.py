"""Integration tests for the architecture-ratchet graph helper."""

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "skills/architecture-ratchet/scripts/cycles.py"


class CycleAnalysis(unittest.TestCase):
    def run_graph(self, nodes, edges, *args):
        with tempfile.TemporaryDirectory() as folder:
            graph = Path(folder) / "graph.json"
            source = json.dumps({"nodes": nodes, "edges": edges})
            graph.write_text(source)
            result = subprocess.run(
                [sys.executable, str(SCRIPT), str(graph), *args], text=True, capture_output=True
            )
            self.assertEqual(graph.read_text(), source)
            return result

    def test_simulation_separates_groups_and_counts_only_cross_component_cycles(self):
        result = self.run_graph(
            ["a", "b", "c", "d", "e", "isolated"],
            [
                ["a", "b"], ["b", "a"], ["a", "b"], ["b", "c"],
                ["c", "d"], ["d", "c"], ["d", "a"], ["e", "e"],
            ],
            "--remove", "d", "a",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report["observed"], {
            "nodes": 6,
            "cross_component_edges": 6,
            "self_loops": ["e"],
            "nodes_in_cycles": 4,
            "cyclic_groups": [["a", "b", "c", "d"]],
        })
        self.assertEqual(report["simulation"]["cyclic_groups"], [["a", "b"], ["c", "d"]])
        self.assertEqual(report["simulation"]["nodes_in_cycles"], 4)

    def test_acyclic_long_chain(self):
        nodes = [str(n) for n in range(3000)]
        result = self.run_graph(nodes, list(zip(nodes, nodes[1:])))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["observed"]["nodes_in_cycles"], 0)

    def test_rejects_incomplete_graphs_and_impossible_simulations(self):
        for args in [
            ([], []),
            (["a"], [["a", "unknown"]]),
            (["a", "b"], [["a", "b"]], "--remove", "b", "a"),
        ]:
            with self.subTest(args=args):
                result = self.run_graph(*args)
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse(result.stdout)
