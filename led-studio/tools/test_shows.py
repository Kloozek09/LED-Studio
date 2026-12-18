"""Isolated playlist and timer tests. No server threads, discovery or real devices."""
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

STUDIO = Path(__file__).resolve().parents[1]
COPY = "ABCDEFAB-1234-5678-90AB-ABCDEF123456"


class Shows(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        spec = importlib.util.spec_from_file_location("test_front", STUDIO / "server.py")
        front = self.front = importlib.util.module_from_spec(spec)
        args = ["server.py", "--data", str(root), "--config", str(root / "config.json"), "--layout", str(root / "layout.json")]
        with patch.object(sys, "path", [str(STUDIO), *sys.path]), patch.object(sys, "argv", args):
            spec.loader.exec_module(front)
            for name in ("first", "second"):
                scene = {"id": name, "name": name}
                front.load_engine(scene, start=False)
                engine = scene["engine"]
                self.addCleanup(engine.POOL.shutdown)
                engine.CONTROLLERS = [Mock()]
                engine.FRAME_SIZES = [3]
                front.SCENES.append(scene)
        front.KEPT.update(ready=True, lists=[])
        self.a, self.b = (s["engine"] for s in front.SCENES)
        self.event = {"time": "18:00", "action": "on", "what": COPY}
        self.a.remember(schedule=[self.event], level=54)
        self.b.remember(schedule=[], level=78)
        self.design(self.a, COPY)

    def design(self, engine, uid, name="Mobile copy"):
        folder = Path(engine.LIBRARY)
        (folder / (uid + ".json")).write_text(json.dumps(dict(id=uid, frames=1, fps=12, name=name)), encoding="utf-8")
        (folder / (uid + ".bin")).write_bytes(bytes([1, 2, 3]))

    def move(self):
        versions = self.front.schedule_page()["revisions"]
        return {"changes": [{"scene": "first", "revision": versions["first"], "entries": []},
                            {"scene": "second", "revision": versions["second"], "entries": self.b.saved_schedule() + [self.event]}]}

    def test_move_checks_destination_first(self):
        self.assertIn("destination", self.front.save_schedule(self.move()))
        self.design(self.b, COPY)
        self.b.remember(schedule=[self.event] * 20)
        self.assertIn("20", self.front.save_schedule(self.move()))
        self.assertEqual(len(self.a.saved_schedule()), 1)
        self.assertEqual(len(self.b.saved_schedule()), 20)
        changes = self.move()
        self.front.SCENES.pop()
        self.assertTrue(self.front.save_schedule(changes))
        self.assertEqual(len(self.a.saved_schedule()), 1)

    def test_move_rejects_stale_edit(self):
        self.design(self.b, COPY)
        changes = self.move()
        self.a.set_schedule([dict(self.event, paused=True)])
        self.assertIn("changed", self.front.save_schedule(changes))
        self.assertTrue(self.a.saved_schedule()[0]["paused"])
        self.assertFalse(self.b.saved_schedule())

    def test_destination_requires_playable_design(self):
        self.design(self.b, COPY)
        self.b.FRAME_SIZES = [6]
        self.assertIn("destination", self.front.save_schedule(self.move()))
        self.b.FRAME_SIZES = [3]
        path = Path(self.b.LIBRARY, COPY + ".json")
        path.write_text(json.dumps(dict(id=COPY, name="Room", frames=1, fps=12, room=True)), encoding="utf-8")
        with patch.object(self.b, "in_room", return_value=False):
            self.assertIn("destination", self.front.save_schedule(self.move()))
        self.assertEqual(self.a.saved_schedule()[0]["what"], COPY)

    def test_move_failure_rolls_back(self):
        self.design(self.b, COPY)
        write = self.front.write_json
        def fail_source(path, value):
            if path == self.a.MEMORY:
                raise OSError("write error")
            write(path, value)
        with patch.object(self.front, "write_json", side_effect=fail_source):
            self.assertIn("saved", self.front.save_schedule(self.move()))
        self.assertEqual(self.a.saved_schedule()[0]["what"], COPY)
        self.assertEqual(self.b.saved_schedule(), [])
        self.assertEqual(self.b.recall()["level"], 78)

    def test_timer_preserves_copy_on_edit_and_move(self):
        page = self.front.schedule_page()
        timer = page["timers"][0]
        self.assertEqual(timer["effect"], "Mobile copy")
        timer["paused"] = True
        self.assertIsNone(self.front.save_schedule({"scene": "first", "entries": [timer]}))
        self.assertEqual(self.a.saved_schedule()[0]["what"], COPY)
        self.event["paused"] = True
        self.design(self.b, COPY)
        self.assertIsNone(self.front.save_schedule(self.move()))
        self.assertFalse(self.a.saved_schedule())
        self.assertEqual(self.b.saved_schedule()[0]["what"], COPY)
        self.assertEqual(self.a.recall()["level"], 54)

    def test_missing_design_does_not_power_on_different_effect(self):
        with patch.object(self.b, "apply_action") as action:
            self.b.run_scheduled(self.event)
            self.b.run_scheduled(dict(self.event, what="list:missing"))
            self.b.run_scheduled(dict(self.event, what="playlist"))
            action.assert_not_called()

    def test_mobile_copy_and_studio_design_survive_reload(self):
        front = self.front
        problem, key = front.change_playlists({"save": {"name": "Mixed", "effects": ["Mobile copy", "Studio"], "ids": [COPY]}})
        self.assertIsNone(problem)
        front.KEPT["lists"] = None
        self.assertEqual(front.playlist_named(key)["ids"], [COPY, self.a.design_id("Studio")])
        self.assertEqual(front.playlists_shown()[0]["ids"], front.playlist_named(key)["ids"])
        self.assertEqual(front.playlists_page()["playlists"][0]["copies"], [True, False])
        with patch.object(self.a.STREAMER, "play", return_value=[]) as play:
            self.assertEqual(self.a.apply_action("/api/playlist", {"on": True, "list": key}), [])
            play.assert_called_once_with(COPY, [COPY], 300, reclaim=True, save={
                "library": COPY, "playlist": {"ids": [COPY], "seconds": 300, "on": True, "list": key}})

    def test_legacy_name_only_playlists_recover_unique_copy(self):
        front = self.front
        front.write_json(front.PLAYLISTS, {"playlists": [{"id": "legacy", "name": "Old", "effects": ["Mobile copy"]}]})
        front.KEPT["lists"] = None
        self.assertEqual(front.playlist_named("legacy")["ids"], [COPY])

    def test_unreadable_slot_skips_to_next_and_scan_is_bounded(self):
        stream = self.a.STREAMER
        self.assertEqual(stream._next_available(["A", "B", COPY], "A")["id"], COPY)
        with patch.object(stream, "load", side_effect=ValueError) as load:
            self.assertIsNone(stream._next_available(["A", "B", "C"], "B"))
            self.assertEqual([args[0][0] for args in load.call_args_list], ["C", "A"])


if __name__ == "__main__":
    unittest.main()
