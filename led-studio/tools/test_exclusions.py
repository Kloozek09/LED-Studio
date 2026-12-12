"""Run with python tools/test_exclusions.py. Temporary configuration and simulated controllers only."""

import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import Mock, patch

STUDIO = Path(__file__).resolve().parents[1]


class Exclusions(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        spec = importlib.util.spec_from_file_location("exclusion_scene", STUDIO / "engine.py")
        e = self.e = importlib.util.module_from_spec(spec)
        e.SCENE = {"id": "garden", "name": lambda: "Garden", "data": str(root),
                   "config": str(root / "config.json"), "layout": str(root / "layout.json")}
        with patch.object(sys, "path", [str(STUDIO), *sys.path]):
            spec.loader.exec_module(e)
        self.addCleanup(e.POOL.shutdown)
        self.addCleanup(e.stop_locator)
        self.devices = [{"name": "Arch", "ip": "127.0.0.2", "leds": 12, "bytes": 3, "offset": 0},
                        {"name": "Fence", "ip": "127.0.0.3", "leds": 100, "bytes": 4, "offset": 12}]
        self.setup = {"controllers": self.devices, "layout": {"devices": self.devices, "ledCount": 112,
                      "strings": [[0, 12], [12, 100]], "coords": [0.0, 0.5, 0.0] * 112}}
        e.setup_save(self.setup)
        self.c = e.CONTROLLERS[1]
        self.target = e.exclusion_devices()[1]["target"]
        for c in e.CONTROLLERS:
            c.mode = Mock(return_value="off")
            c.ready = Mock(return_value=True)
            c.go_live, c.end_live, c.set_mode, c.send = Mock(), Mock(), Mock(), Mock()
        e.socket = Mock()
        e.socket.socket.return_value = Mock(__enter__=Mock(return_value=None), __exit__=Mock(return_value=False))

    def edit(self, action, first=50, last=74, owner="test-owner"):
        return self.e.edit_exclusions(dict(action=action, owner=owner, target=self.target, first=first, last=last))

    def test_inclusive_rgbw_and_restart(self):
        e = self.e
        self.edit("exclude")
        original = bytes([255]) * 400
        expected = original[:196] + bytes(100) + original[296:]
        self.assertEqual(e.output_frame(self.c, original), expected)
        self.assertIs(e.output_frame(e.CONTROLLERS[0], original), original)
        self.assertEqual(original, bytes([255]) * 400)
        loaded = e.controllers_in(json.loads(Path(e.CONFIG_PATH).read_text()))[1]
        self.assertEqual(e.output_frame(loaded, original), expected)
        e.setup_save(self.setup)
        self.assertEqual(e.CONTROLLERS[1].excluded, ((50, 74),))

    def test_merge_split_and_boundaries(self):
        self.edit("exclude", 1, 1)
        self.edit("exclude", 100, 100)
        self.edit("exclude", 2, 80)
        self.edit("exclude", 70, 99)
        self.assertEqual(self.c.excluded, ((1, 100),))
        self.edit("restore", 65, 65)
        self.assertEqual(self.c.excluded, ((1, 64), (66, 100)))
        self.edit("restore", 1, 100)
        self.assertFalse(self.c.excluded)
        for first, last in ((True, 1), (0, 2), (1, 101), (50, 49), ("2", 2), (1.5, 2)):
            with self.assertRaises(self.e.StudioError):
                self.edit("exclude", first, last)
        self.e.CONTROLLERS.reverse()
        with self.assertRaises(self.e.StudioError):
            self.edit("exclude")
        self.assertFalse(self.c.excluded)

    def test_preview_isolated_and_released(self):
        e = self.e
        sent = threading.Event()
        self.c.send.side_effect = lambda *args: sent.set()
        self.edit("start")
        self.assertTrue(sent.wait(2))
        self.assertEqual(self.c.send.call_args[0][1], bytes(196) + bytes([0, 140, 140, 140]) * 25 + bytes(104))
        e.CONTROLLERS[0].go_live.assert_not_called()
        self.edit("stop", owner="another-owner")
        with self.assertRaises(e.StudioError):
            self.edit("move", owner="another-owner")
        self.edit("move", 60, 60)
        self.assertEqual(e.output_frame(self.c, bytes(400)), bytes(236) + bytes([0, 140, 140, 140]) + bytes(160))
        self.edit("exclude")
        self.assertEqual(e.output_frame(self.c, bytes(400)), bytes(400))
        self.edit("stop")
        self.c.end_live.assert_called_once()
        self.c.set_mode.assert_called_once_with("off")
        with self.assertRaises(e.StudioError):
            self.edit("keep")

    def test_existing_stream_and_timeout(self):
        e = self.e
        with patch.object(e.STREAMER, "feeding", return_value=True):
            self.edit("start", 100, 100)
            self.c.go_live.assert_not_called()
            frame = bytes([255]) * 400
            self.assertEqual(e.output_frame(self.c, frame), bytes(396) + bytes([0, 140, 140, 140]))
            e.LOCATOR["until"] = 0
            self.assertEqual(e.output_frame(self.c, frame), frame)
        self.edit("stop")
        self.c.end_live.assert_not_called()

    def test_grouped_strip(self):
        e = self.e
        strip = e.make_controller(dict(ip="127.0.0.5", name="Strip", kind="govee", leds=10, frame=3, excluded=[[2, 2]]))
        self.assertEqual(e.selectable_count(strip), 3)
        data = e.output_frame(strip, bytes([255]) * 30)
        self.assertEqual(data, bytes([255]) * 9 + bytes(9) + bytes([255]) * 12)
        self.assertEqual(strip.squeezed(data), bytes([255]) * 3 + bytes(3) + bytes([255]) * 3)
        strip.live, strip.level, strip.blend = True, 1, True
        with patch.object(e.govee, "frame", wraps=e.govee.frame) as frame:
            strip.send(Mock(), data)
            self.assertFalse(frame.call_args[0][1])


if __name__ == "__main__":
    unittest.main()
