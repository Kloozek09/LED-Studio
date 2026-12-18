"""Use disposable scenes to check older recordings and exchanged Twinkly leases."""

import hashlib
import json
from pathlib import Path
import unittest
from unittest.mock import Mock, patch

import test_setup_safety as fixtures
from test_setup_safety import A, B, group


class UpgradeRecovery(unittest.TestCase):
    scene = fixtures.SetupSafety.scene
    setUp = fixtures.SetupSafety.setUp

    def legacy(self, verified=True):
        self.server.save_setup(self.left, group(A, B, n=1))
        e = self.e
        layout = e.map_now()
        for d in layout["devices"]:
            d.pop("member")
        Path(e.LAYOUT).write_text(json.dumps(layout))
        for key in ("tall", "from", "read"):
            layout.pop(key, None)
        raw = json.dumps(layout, sort_keys=True, separators=(",", ":")).encode()
        mark = hashlib.sha1(raw).hexdigest()[:16] if verified else "0123456789abcdef"
        uid = e.design_id("Example")
        path = Path(e.LIBRARY) / uid
        meta = dict(id=uid, name="Example", map=mark, fps=12, frames=1, scene="")
        path.with_suffix(".json").write_text(json.dumps(meta))
        path.with_suffix(".bin").write_bytes(bytes([255, 0, 0, 0, 255, 0]))
        path.with_suffix(".js").write_text("// Example")
        path.with_suffix(".settings").write_text('[{"defaultValue":4}]')
        return uid

    def check_held(self, uid):
        e = self.e
        self.assertFalse(e.library_designs())
        self.assertEqual(e.read_design(uid)["settings"][0]["defaultValue"], 4)
        self.assertTrue(e.get_state(redraw_only=True)["effects"][0]["old"])
        with self.assertRaises(ValueError):
            e.Streamer.load(uid)
        self.assertIsNone(e.STREAMER._next_available(["other", uid], "other"))
        with patch.object(e, "map_give_way", side_effect=AssertionError("Started playing")), \
                patch.object(e.time, "sleep"), patch.object(e.CONTROLLERS[0], "mode", return_value="movie"):
            self.assertIn("unavailable", e.STREAMER.play(uid)[0])
            e.remember(library=uid, playing=True)
            e.resume()
            self.assertFalse(e.STREAMER.alive())

    def test_upgrade_binds_equal_blocks_before_reorder(self):
        uid = self.legacy()
        e = self.e
        e.adopt_marks()
        self.assertEqual(list(e.Streamer.load(uid)["data"]), [255, 0, 0, 0, 255, 0])
        self.server.save_setup(self.left, group(B, A, n=1))
        e.adopt_marks()
        self.check_held(uid)

    def test_unknown_legacy_order_needs_redraw_even_at_the_right_size(self):
        uid = self.legacy(verified=False)
        self.e.adopt_marks()
        self.check_held(uid)

    def test_restored_unbound_recording_cannot_bypass_membership_check(self):
        uid = self.legacy()
        e = self.e
        e.HERE = e.DATA
        backup = e.make_backup()
        self.server.save_setup(self.left, group(B, A, n=1))
        with patch.object(e.STREAMER, "stop"):
            self.assertEqual(e.restore_backup(backup), 1)
        self.check_held(uid)

    def exchanged(self, separate=False):
        parts = [(self.left, [A]), (self.right, [B])] if separate else [(self.left, [A, B])]
        devices = []
        for scene, ips in parts:
            body = group(*ips, n=2)
            for entry in body["controllers"]:
                entry["hardware"] = self.e.twinkly_identity("first" if entry["ip"] == A else "second")
            self.server.save_setup(scene, body)
            devices.extend(scene["engine"].CONTROLLERS)
        for c, uid in zip(devices, ("second", "first")):
            c.down = True
            c.token = b"stale"
            c._http = Mock(return_value={"mac": uid})
        return devices

    def test_swapped_leases_preserve_active_and_unsigned_alternate_maps(self):
        e = self.e
        first, second = self.exchanged()
        before = e.map_now()
        keys = [d["member"] for d in before["devices"]]
        alternate = e.map_now()
        for d in alternate["devices"]:
            d.pop("member")
        alternate["coords"].reverse()
        folder = Path(e.LAYOUT_BACKUPS)
        folder.mkdir(exist_ok=True)
        for name in ("layout-original.json", "map-studio.json"):
            (folder / name).write_text(json.dumps(alternate))
        with patch.object(e, "look_for", side_effect=AssertionError("Unexpected discovery")):
            self.assertTrue(e.follow(first))
        self.assertEqual([first.ip, second.ip], [B, A])
        self.assertEqual(e.map_now()["coords"], before["coords"])
        for which in ("studio", "original"):
            self.assertEqual(e.map_kept(which, e.map_now())["coords"], alternate["coords"])
            preserved, = folder.glob("map-%s-legacy-*.json" % which)
            self.assertEqual(preserved.read_bytes(), json.dumps(alternate).encode())
        saved = e.controllers_in(json.loads(Path(e.CONFIG_PATH).read_bytes()))
        self.assertEqual([e.member_key(c) for c in saved], keys)
        self.assertEqual([c.ip for c in saved], [B, A])
        for c in (first, second):
            self.assertIsNone(c.token)
            self.assertTrue(c.down)
            c._http.assert_called_once_with("GET", "gestalt")

    def test_verified_pair_can_span_two_scenes(self):
        first, second = self.exchanged(separate=True)
        self.assertTrue(self.e.recover_swapped_addresses(first))
        for scene, address in ((self.left, B), (self.right, A)):
            e = scene["engine"]
            self.assertEqual(e.map_now()["devices"][0]["ip"], address)
            self.assertEqual(e.CONFIG["controllers"][0]["ip"], address)

    def test_refuse_one_sided_change_or_unavailable_identity(self):
        first, second = self.exchanged()
        for uid in ("other", "", "second"):
            second._http.return_value = {"mac": uid}
            self.assertFalse(self.e.recover_swapped_addresses(first))
        second.down = False
        second._http.return_value = {"mac": "first"}
        self.assertFalse(self.e.recover_swapped_addresses(first))
        self.assertEqual([first.ip, second.ip], [A, B])

    def test_write_failure_restores_both_scenes(self):
        first, second = self.exchanged(separate=True)
        e, other = self.e, self.right["engine"]
        paths = [Path(file) for engine in (e, other) for file in (engine.CONFIG_PATH, engine.LAYOUT)]
        before = [p.read_bytes() for p in paths]
        write = e.swap_in

        def fail(src, dest):
            if dest == other.LAYOUT:
                raise OSError("simulated error")
            write(src, dest)

        with patch.object(e, "swap_in", fail), self.assertRaises(OSError):
            e.recover_swapped_addresses(first)
        self.assertEqual([p.read_bytes() for p in paths], before)
        self.assertEqual([first.ip, second.ip], [A, B])
        self.assertTrue(e.map_now() and other.map_now())


if __name__ == "__main__":
    unittest.main()
