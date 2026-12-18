"""Run with python tools/test_exclusions.py. Temporary configuration and simulated controllers only."""

import importlib.util
import io
import zipfile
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
        e.SCENE = {"id": "garden", "name": lambda: "Garden", "data": str(root), "synced": lambda: False,
                   "config": str(root / "config.json"), "layout": str(root / "layout.json")}
        with patch.object(sys, "path", [str(STUDIO), *sys.path]):
            spec.loader.exec_module(e)
        # Backup restores program-relative files too. Never point it at the checkout.
        e.HERE = str(root)
        e.STUDIO = str(root / "studio")
        effects = root / "studio" / "my-effects"
        effects.mkdir(parents=True)
        e.MY_EFFECTS, e.DELETED = str(effects), str(effects / ".deleted")
        self.script = effects / "Fixture.js"
        self.script.write_text("// Test", encoding="utf-8")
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

    def test_backup_merges_only_matching_devices(self):
        e = self.e
        self.c.uid = "strand-a"
        self.edit("exclude")
        raw = e.make_backup()
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            self.assertNotIn("config.json", archive.namelist())
            self.assertNotIn(b"strand-a", archive.read("exclusions.json"))
            self.assertEqual([n for n in archive.namelist() if n.endswith(".js")], ["studio/my-effects/Fixture.js"])
        self.script.write_text("// Changed", encoding="utf-8")
        e.note_deleted("Fixture")
        self.edit("restore")
        self.edit("exclude", 5, 6)
        self.c.uid = "another-controller"
        self.assertEqual(e.restore_backup(raw), 0)
        self.assertEqual(self.script.read_text(encoding="utf-8"), "// Test")
        self.assertNotIn("Fixture", e.deleted_effects())
        self.assertEqual(self.c.excluded, ((5, 6),))
        self.c.uid = "strand-a"
        self.assertEqual(e.restore_backup(raw), 0)
        self.assertEqual(self.c.excluded, ((5, 6), (50, 74)))
        self.assertEqual(e.controllers_in(json.loads(Path(e.CONFIG_PATH).read_text()))[1].excluded, self.c.excluded)

    def test_native_playback_cannot_bypass_mask(self):
        e = self.e
        self.c.play_stored = Mock()
        e.SCENE.update(playlists=lambda: [])
        self.edit("exclude")
        self.assertTrue(e.power(True))
        self.assertTrue(e.play("ABCDEF01"))
        self.c.play_stored.assert_not_called()
        self.c.set_mode.assert_not_called()
        e.return_tree()
        self.c.set_mode.assert_called_once_with("off")
        self.edit("restore")
        self.assertFalse(e.power(True))
        self.c.set_mode.assert_called_with("movie")

    def test_duplicate_names(self):
        e = self.e
        e.SCENE.update(categories=lambda: dict(effects={}, categories=[]), scenes=lambda: [],
                       playlists=lambda: [], synced=lambda: False)
        a, b = e.CONTROLLERS
        a.name = b.name = "Garden"
        e.TREE = e.tree_devices()
        for online, offline in ((a, b), (b, a)):
            online.status = Mock(return_value={"mode": {"mode": "rt"}, "movies": []})
            offline.status = Mock(side_effect=e.ControllerError("offline"))
            self.assertEqual([d["online"] for d in e.get_state()["devices"]], [online is a, online is b])

    def test_mapping_ignores_exclusions(self):
        e = self.e
        old = e.map_about()["target"]
        self.edit("exclude")
        with self.assertRaises(e.StudioError):
            e.map_selected(old)
        device = e.map_about()["devices"][1]
        self.assertEqual((device["parts"], device["slots"]), (75, 100))
        self.assertEqual(device["indices"][48:50], [48, 74])
        block, = e.map_blocks((self.c,), [7] * 75, 1)
        self.assertEqual(block[196:296], bytes(100))
        self.assertNotEqual(block[296:300], bytes(4))

    def test_partial_flash_releases_online_device(self):
        e = self.e
        a, b = e.CONTROLLERS
        b.go_live.side_effect = e.ControllerError("offline")
        with self.assertRaisesRegex(e.StudioError, "Fence"):
            e.map_start((a, b), [(0.1, [1] * 112)], 1, "flash")
        a.end_live.assert_called_once()
        a.send.assert_not_called()
        self.assertIsNone(e.MAPPING["thread"])

    def test_delayed_close_does_not_stop_next_phone(self):
        e = self.e
        selected = (self.c,)
        e.map_start(selected, [(0.5, [1] * 100)], 1, "flash", owner="next")
        try:
            e.map_flash(dict(stop=True, session="first"), selected)
            self.assertFalse(e.MAPPING["stop"].is_set())
        finally:
            e.map_flash(dict(stop=True, session="next"), selected)
            e.MAPPING["thread"].join(3)
        self.assertTrue(e.MAPPING["stop"].is_set())

    def test_stale_writes_rejected_at_commit(self):
        e = self.e
        uid = "ABCDEF01"
        h = object.__new__(e.Handler)
        old = e.map_mark()
        def post(path, data):
            h.path, h.headers = path, {"X-Map-Mark": old, "X-Scene": e.SCENE["id"]}
            h._upload = lambda size: data
            h._send = Mock()
            h.do_POST()
            return h._send.call_args.args[0]
        claim = dict(id=uid, by="phone1")
        self.assertEqual(post("/api/redraw", json.dumps(claim).encode()), 200)
        waiting = threading.Event()
        real = e.save_design
        def pause(*args):
            waiting.set()
            return real(*args)
        response = []
        with patch.object(e, "save_design", pause), e.DESIGN_LOCK:
            worker = threading.Thread(target=lambda: response.append(post(
                "/api/library/" + uid + "?frames=1&fps=10", bytes(sum(e.FRAME_SIZES)))))
            worker.start()
            self.assertTrue(waiting.wait(3))
            e.map_save(dict(coords=[i / 336 for i in range(336)]), tuple(e.CONTROLLERS))
        worker.join(3)
        self.assertEqual(response, [409])
        self.assertFalse(Path(e.LIBRARY, uid + ".bin").exists())
        preview = json.dumps(dict(xy=[0, 0], rgb="AAAA", count=1, frames=1)).encode()
        self.assertEqual(post("/api/preview/" + uid, preview), 409)
        self.assertEqual(post("/api/redraw", json.dumps(dict(claim, failed=True)).encode()), 409)
        self.assertNotIn(uid, e.REDRAW["failed"])
        self.assertTrue(e.redraw_claim(dict(id=uid, by="phone2"))["ok"])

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
