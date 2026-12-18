"""Two identical strings with changing addresses. Temporary files and no controller I/O."""

import io
import json
from pathlib import Path
import unittest
from unittest.mock import patch
import zipfile

import test_publishing
import test_upgrade_recovery as fixtures
from test_setup_safety import A, B, C


class DeviceIdentity(unittest.TestCase):
    scene = fixtures.UpgradeRecovery.scene
    request = test_publishing.Publishing.request

    def setUp(self):
        fixtures.UpgradeRecovery.setUp(self)
        self.a, self.b = fixtures.UpgradeRecovery.exchanged(self)
        # A ZIP restore may replace effects. Give it an empty gallery outside the checkout.
        e = self.e
        e.HERE = e.DATA
        e.MY_EFFECTS = str(Path(e.DATA) / "studio" / "my-effects")
        e.DELETED = str(Path(e.MY_EFFECTS) / ".deleted")

    def unsigned_maps(self):
        e = self.e
        layout = e.map_now()
        for d in layout["devices"]:
            d.pop("member")
        Path(e.LAYOUT).write_text(json.dumps(layout))
        Path(e.LAYOUT_BACKUPS).mkdir(exist_ok=True)
        saved = {}
        for i, which in enumerate(("studio", "controller", "original")):
            layout["coords"] = [0.1 + i / 10, 0.3, 0] * 2 + [0.9, 0.8, 0] * 2
            saved[which] = json.dumps(layout).encode()
            Path(e.saved_map_path(which)).write_bytes(saved[which])
        return saved

    def test_alternates_survive_sequential_address_changes(self):
        e = self.e
        originals = self.unsigned_maps()
        current = e.map_now()
        keys = [d["member"] for d in current["devices"]]
        with patch.object(e, "device_uid", return_value=""), patch.object(e, "look_for", side_effect=[C, A, B]):
            for light in (self.a, self.b, self.a):
                self.assertTrue(e.follow(light))
                self.assertIsNone(light.token)
                active = e.map_now()
                self.assertEqual(active["coords"], current["coords"])
                self.assertEqual([d["member"] for d in active["devices"]], keys)
                for which, raw in originals.items():
                    self.assertEqual(e.map_kept(which, active)["coords"], json.loads(raw)["coords"])
                    preserved, = Path(e.LAYOUT_BACKUPS).glob("map-%s-legacy-*.json" % which)
                    self.assertEqual(preserved.read_bytes(), raw)
        self.assertEqual([self.a.ip, self.b.ip], [B, A])

    def test_failed_move_rolls_back_signatures_and_session(self):
        e = self.e
        paths = [Path(e.CONFIG_PATH), Path(e.LAYOUT)]
        paths.extend(Path(e.saved_map_path(which)) for which in self.unsigned_maps())
        before = [p.read_bytes() for p in paths]
        swap = e.swap_in

        def fail(src, dest):
            if dest == e.LAYOUT:
                raise OSError("simulated error")
            swap(src, dest)

        with patch.object(e, "device_uid", return_value=""), patch.object(e, "look_for", return_value=C), \
                patch.object(e, "swap_in", fail), self.assertRaises(OSError):
            e.follow(self.a)
        self.assertEqual([p.read_bytes() for p in paths], before)
        self.assertEqual((self.a.ip, self.b.ip, self.a.token), (A, B, b"stale"))

    def test_old_editing_row_follows_its_device(self):
        e = self.e
        old = self.server.scene_list("main")["scenes"][0]["devices"][0]
        self.assertEqual(old["ip"], A)
        self.assertTrue(e.recover_swapped_addresses(self.a))
        for route, change in (("rename", dict(name="Porch")), ("spacing", dict(spacing=10))):
            path = "/studio/api/device/" + route
            def submit(**fields):
                return self.request(path, json.dumps(dict(change, **fields)).encode())[0]
            self.assertEqual(submit(ip=A), 409)
            self.assertEqual(submit(ip=A, target="obsolete"), 409)
            self.assertEqual(submit(ip=A, target=old["target"]), 200)
        self.assertEqual([(c.ip, c.name, c.spacing) for c in e.CONTROLLERS], [(B, "Porch", 10), (A, "String 1", 0)])
        self.assertEqual([d["name"] for d in e.map_now()["devices"]], ["Porch", "String 1"])
        saved = e.controllers_in(json.loads(Path(e.CONFIG_PATH).read_bytes()))
        self.assertEqual([(c.name, c.spacing) for c in saved], [("Porch", 10), ("String 1", 0)])

    def edit(self, device, led, action="exclude"):
        target = self.e.exclusion_devices()[device]["target"]
        self.e.edit_exclusions(dict(action=action, owner="test-owner", target=target, first=led, last=led))

    def test_hardware_only_zip_preserves_exclusions_through_swap(self):
        e = self.e
        self.assertTrue(self.a.hardware and not self.a.uid)
        self.edit(0, 1)
        raw = e.make_backup()
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            data = z.read("exclusions.json")
            self.assertNotIn(self.a.hardware.encode(), data)
            self.assertTrue(json.loads(data)[0]["hardware"])
        self.edit(0, 1, "restore")
        self.edit(0, 2)
        self.edit(1, 2)
        self.assertTrue(e.recover_swapped_addresses(self.a))
        self.assertEqual(e.restore_backup(raw), 0)
        self.assertEqual((self.a.excluded, self.b.excluded), (((1, 2),), ((2, 2),)))

    def test_legacy_uid_matches_but_address_only_is_skipped(self):
        e = self.e
        self.a.uid = "first"
        entry = dict(device=e.exclusion_key(self.a), address=e.exclusion_key(self.a, True), ranges=[[1, 1]])
        self.assertTrue(e.recover_swapped_addresses(self.a))
        backup = io.BytesIO()
        with zipfile.ZipFile(backup, "w") as z:
            z.writestr("exclusions.json", json.dumps([dict(entry, device=None)]))
        with patch.object(e, "note") as note:
            code, result = self.request("/api/restore", backup.getvalue())
            self.assertEqual(code, 200)
            self.assertIn("could not be matched", result["warnings"][0])
            note.assert_any_call(result["warnings"][0])
        self.assertEqual((self.a.excluded, self.b.excluded), ((), ()))
        e.restore_ranges(e.read_ranges(json.dumps([entry])))
        self.assertEqual((self.a.excluded, self.b.excluded), (((1, 1),), ()))

    def test_identity_mismatch_cannot_fall_back_to_local_binding(self):
        e = self.e
        self.edit(0, 1)
        entry, = e.backup_ranges()
        self.edit(0, 1, "restore")
        self.a.hardware = e.twinkly_identity("replacement")
        e.restore_ranges([entry])
        self.assertEqual(self.a.excluded, ())
        for bad in (dict(entry, hardware=""), dict(entry, member=[])):
            with self.assertRaises(ValueError):
                e.read_ranges(json.dumps([bad]))

    def test_before_learning_identity_use_persisted_binding_only(self):
        e = self.e
        self.a.hardware = ""
        self.edit(0, 1)
        entries = e.backup_ranges()
        self.edit(0, 1, "restore")
        self.a.hardware = e.twinkly_identity("first")
        self.assertTrue(e.recover_swapped_addresses(self.a))
        e.restore_ranges(entries)
        self.assertEqual((self.a.excluded, self.b.excluded), (((1, 1),), ()))


if __name__ == "__main__":
    unittest.main()
