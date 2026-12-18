"""Map recovery and concurrent changes using isolated, offline scenes."""

import copy
import json
from pathlib import Path
import unittest
from unittest.mock import Mock, patch

import test_setup_safety as fixture
from test_setup_safety import A, B, C, group


class LegacyMaps(unittest.TestCase):
    scene = fixture.SetupSafety.scene
    setUp = fixture.SetupSafety.setUp

    def legacy(self, hue=False):
        e = self.e
        setup = group(A + "#abcdef01" if hue else A, n=4)
        if hue:
            setup["controllers"][0].update(kind="hue", channels=[5, 4, 2, 1])
            setup["layout"]["devices"][0].update(product="Hue entertainment area")
        else:
            setup["controllers"][0].update(kind="govee", sku="Example", frame=6)
            setup["layout"]["devices"][0].update(product="Govee Example")
        e.setup_save(setup)
        active = e.map_now()
        for d in active["devices"]:
            d.pop("member")
        Path(e.LAYOUT).write_text(json.dumps(active))
        folder = Path(e.LAYOUT_BACKUPS)
        folder.mkdir(exist_ok=True)
        self.original = folder / "layout-original.json"
        self.original.write_text(json.dumps(active))
        alternate = copy.deepcopy(active)
        alternate["devices"][0]["name"] = "Old name"
        alternate.update(coords=[-0.25, 0.2, 0] * 4, tall=1.7, mapped="camera, yesterday")
        alternate["from"] = "studio"
        self.backup = folder / e.MAP_KEPT["studio"]
        self.backup.write_text(json.dumps(alternate))
        return alternate

    def restore(self, tag=None):
        e = self.e
        h = object.__new__(e.Handler)
        h.headers = {"X-Scene": "main", "X-Map-Mark": e.map_mark()}
        if tag is not None:
            h.headers["X-Reconnect-Map"] = tag
        h.path, h.command = "/studio/api/layout/restore", "POST"
        h._send = Mock()
        h.do_POST()
        return h._send.call_args.args[0]

    def test_govee_camera_and_original_require_explicit_review(self):
        e = self.e
        camera = self.legacy()
        before = e.map_now()
        original, backup = self.original.read_bytes(), self.backup.read_bytes()
        choices = e.map_choices()
        self.assertEqual([m["from"] for m in choices["maps"]], ["controller", "studio"])
        review = choices["maps"][1]["review"]
        self.assertEqual(review["names"], ["Old name"])
        self.assertFalse(e.map_fits(camera, before))
        self.assertIsNone(e.map_kept("studio", before))
        with self.assertRaises(e.StudioError):
            e.map_use({"from": "studio"}, choices["revision"])
        self.assertEqual(self.restore(), 400)
        self.assertEqual(e.map_now(), before)
        e.map_use({"from": "studio", "reconnect": review["tag"]}, choices["revision"])
        current = e.map_now()
        self.assertEqual(current["devices"], before["devices"])
        self.assertEqual(current["coords"], camera["coords"])
        self.assertEqual(current["tall"], camera["tall"])
        self.assertEqual(self.backup.read_bytes(), backup)
        self.assertEqual(self.restore(review["tag"]), 409)
        self.assertEqual(self.restore(choices["reviewOriginal"]["tag"]), 200)
        self.assertEqual(e.map_now(), before)
        self.assertEqual(self.original.read_bytes(), original)
        self.assertEqual(e.map_kept("studio", before), current)

    def test_hue_reconnect_survives_switches_and_preserves_unsigned_source(self):
        e = self.e
        camera = self.legacy(hue=True)
        backup = self.backup.read_bytes()
        review = e.map_choices()["maps"][1]["review"]
        e.map_use({"from": "studio", "reconnect": review["tag"]})
        e.map_use({"from": "controller"})
        self.assertFalse(any("review" in m for m in e.map_choices()["maps"]))
        e.map_use({"from": "studio"})
        self.assertEqual(e.map_now()["coords"], camera["coords"])
        self.assertEqual(e.CONTROLLERS[0].channels, [5, 4, 2, 1])
        copies = list(self.backup.parent.glob("map-studio-legacy-*.json"))
        self.assertEqual([f.read_bytes() for f in copies], [backup])

    def test_stale_approval_does_not_bind_changed_backup_or_new_channel_order(self):
        e = self.e
        camera = self.legacy(hue=True)
        before = Path(e.LAYOUT).read_bytes()
        review = e.map_choices()["maps"][1]["review"]
        self.backup.write_text(json.dumps(dict(camera, coords=[0.1] * 12)))
        with self.assertRaises(e.MapChanged):
            e.map_use({"from": "studio", "reconnect": review["tag"]})
        self.backup.write_text(json.dumps(camera))
        e.CONTROLLERS[0].channels.reverse()
        with self.assertRaises(e.MapChanged):
            e.map_use({"from": "studio", "reconnect": review["tag"]})
        self.assertEqual(Path(e.LAYOUT).read_bytes(), before)

    def test_mismatched_or_malformed_backup_cannot_be_reconnected(self):
        e = self.e
        camera = self.legacy()
        device = camera["devices"][0]
        for change in (dict(coords=[0.5] * 9), dict(coords=[float("nan")] * 12),
                       dict(strings=[[0, 2], [2, 2]]), dict(devices=[dict(device, ip=C)]),
                       dict(devices=[dict(device, member="other")]), dict(devices=[dict(device, offset=1)]),
                       dict(devices=[dict(device, product="Other")]), dict(devices=[dict(device, profile="RGBW")])):
            with self.subTest(change=change):
                self.backup.write_text(json.dumps(dict(camera, **change)))
                self.assertEqual(len(e.map_choices()["maps"]), 1)
                with self.assertRaises(e.MapChanged):
                    e.map_use({"from": "studio", "reconnect": "unverified"})

    def test_switch_rechecks_layout_after_controller_address_changes_during_backup(self):
        e = self.e
        e.setup_save(group(A, n=4))
        e.map_save(dict(coords=[0.2, 0.3, 0.1] * 4), tuple(e.CONTROLLERS))
        keep = e.map_keep

        def move(layout):
            keep(layout)
            with e.ACTION:
                e.rewrite_device(e.CONTROLLERS[0], ip=C)

        with patch.object(e, "map_keep", side_effect=move), self.assertRaises(e.MapChanged):
            e.map_use({"from": "controller"}, e.map_mark())
        self.assertEqual(json.loads(Path(e.CONFIG_PATH).read_bytes())["controllers"][0]["ip"], C)
        self.assertEqual(e.map_now()["devices"][0]["ip"], C)
        self.assertEqual(e.map_now()["from"], "studio")
        e.map_use({"from": "controller"}, e.map_mark())
        self.assertEqual(e.map_now()["devices"][0]["ip"], C)

    def test_append_preserves_renamed_member_in_config_layout_and_memory(self):
        e = self.e
        e.setup_save(group(A, n=4))
        stale = group(A, B, n=4)
        e.rename_device(dict(target=e.member_key(e.CONTROLLERS[0]), name="Current name"))
        stale.update(addTo="main", revision=e.map_mark())
        e.setup_save(stale)
        names = ["Current name", "String 1"]
        self.assertEqual([d.name for d in e.CONTROLLERS], names)
        self.assertEqual([d["name"] for d in json.loads(Path(e.CONFIG_PATH).read_bytes())["controllers"]], names)
        self.assertEqual([d["name"] for d in e.map_now()["devices"]], names)


if __name__ == "__main__":
    unittest.main()
