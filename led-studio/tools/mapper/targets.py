"""Run with Python 3. Check mapping choices with a temporary scene and no network."""

import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest


STUDIO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(STUDIO))


class MappingTargets(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        spec = importlib.util.spec_from_file_location("test_scene", STUDIO / "engine.py")
        engine = self.engine = importlib.util.module_from_spec(spec)
        engine.SCENE = {"id": "test", "name": lambda: "Garden", "data": str(root),
                        "config": str(root / "config.json"), "layout": str(root / "layout.json")}
        spec.loader.exec_module(engine)
        self.addCleanup(engine.POOL.shutdown)
        # The middle device takes three colors for twelve LEDs. Two devices share a name.
        devices = [{"name": "Arch", "ip": "127.0.0.2", "leds": 4, "offset": 0},
                   {"name": "Arch", "ip": "127.0.0.3", "leds": 12, "offset": 4, "kind": "govee", "frame": 3},
                   {"name": "Path", "ip": "127.0.0.4", "leds": 6, "offset": 16}]
        engine.CONTROLLERS = [engine.make_controller(d) for d in devices]
        self.original = {"devices": devices, "ledCount": 22, "tall": 1.5, "strings": [[0, 4], [4, 12], [16, 6]],
                         "coords": [v for i in range(22) for v in (i / 11 - 1, i / 22, 0)]}
        Path(engine.LAYOUT).write_text(json.dumps(self.original), encoding="utf-8")
        self.scene = engine.map_about()
        self.device = self.scene["devices"][1]
        self.selected = engine.map_selected(self.device["target"])

    def test_device_selection_and_frames(self):
        e = self.engine
        self.assertEqual(self.selected, (e.CONTROLLERS[1],))
        self.assertEqual((self.device["first"], self.device["parts"], self.scene["parts"]), (4, 3, 13))
        frame = e.map_blocks(self.selected, [1, 2, 4], 1)
        self.assertEqual(frame, [b"\xff\0\0" * 4 + b"\0\xff\0" * 4 + b"\0\0\xff" * 4])
        self.assertEqual(e.map_selected(self.scene["target"]), tuple(e.CONTROLLERS))
        e.CONTROLLERS.reverse()
        for target in (self.scene["target"], self.device["target"], ""):
            with self.assertRaises(e.StudioError):
                e.map_selected(target)

    def test_partial_save_preserves_neighbors_and_backup(self):
        e = self.engine
        coords = [v for i in range(12) for v in (i / 6 - 1, 1 - i / 11, 0)]
        e.map_save({"coords": coords, "tall": 2}, self.selected)
        saved, before = e.map_now(), self.original["coords"]
        self.assertEqual(saved["coords"][:12], before[:12])
        self.assertEqual(saved["coords"][48:], before[48:])
        self.assertNotEqual(saved["coords"][12:48], before[12:48])
        self.assertGreater(saved["coords"][13], saved["coords"][46])
        self.assertEqual(saved["tall"], self.original["tall"])
        self.assertEqual(e.map_kept("controller", saved)["coords"], before)

    def test_whole_scene_and_wrong_size(self):
        e = self.engine
        whole = e.map_selected(self.scene["target"])
        with self.assertRaises(e.StudioError):
            e.map_save({"coords": [0] * 36}, whole)
        with self.assertRaises(e.StudioError):
            e.map_save({"coords": [0] * 66}, self.selected)
        self.assertEqual(json.loads(Path(e.LAYOUT).read_text(encoding="utf-8")), self.original)
        self.assertEqual([d["member"] for d in e.map_now()["devices"]], [e.member_key(c) for c in e.CONTROLLERS])
        e.map_save({"coords": [0, 1, 0] * 22, "tall": 2}, whole)
        saved = e.map_now()
        self.assertEqual(saved["coords"], [0, 1, 0] * 22)
        self.assertEqual(saved["tall"], 2)


if __name__ == "__main__":
    unittest.main()
