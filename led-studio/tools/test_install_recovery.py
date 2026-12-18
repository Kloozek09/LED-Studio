"""Startup and read failures with private, temporary data. No devices or sockets."""
import json
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import test_setup_safety as fixture
import test_upgrade_recovery as upgrade


class InstallRecovery(unittest.TestCase):
    scene = fixture.SetupSafety.scene
    setUp = fixture.SetupSafety.setUp

    def test_only_a_missing_file_uses_legacy_pin_settings(self):
        s = self.server
        record = {"hash": "example", "salt": "example"}
        s.write_json(self.e.MEMORY, {"pin": record})
        self.assertEqual(s.pin_record(), record)
        s.keep_settings(protect=record, ports={"remote": 8200})
        original = Path(s.SETTINGS).read_bytes()
        with patch("builtins.open", side_effect=PermissionError):
            for read in (s.pin_record, s.protect_record, lambda: s.keep_settings(ports=None)):
                with self.assertRaises(s.RecoveryError):
                    read()
        self.assertEqual(Path(s.SETTINGS).read_bytes(), original)
        self.assertTrue(s.pin_guards("/"))
        self.assertTrue(s.may_delete(SimpleNamespace(headers={})))
        for bad in ('{', '[]', 'null', '{"pin":{}}', '{"protect":false}'):
            Path(s.SETTINGS).write_text(bad)
            for read in (s.pin_record, s.protect_record, lambda: s.keep_settings(pin=None)):
                with self.assertRaises(s.RecoveryError):
                    read()
            self.assertEqual(Path(s.SETTINGS).read_text(), bad)
        s.write_json(s.SETTINGS, {"protect": {}, "ports": {"remote": 8200}})
        self.assertEqual(s.settings(clearing_pins=True)["ports"], {"remote": 8200})

    def test_unreadable_registry_never_starts_removed_main(self):
        s = self.server
        s.SCENES.clear()
        with patch.object(s, "load_engine") as load:
            for bad in ('{', 'null', '{}', '{"scenes":[]}', '{"scenes":[{"id":"other"},{}]}',
                        '{"scenes":[{"id":"other"},{"id":"other"}]}', '{"scenes":[{"id":"other"}],"sync":42}'):
                Path(s.REGISTRY).write_text(bad)
                with self.assertRaises(s.RecoveryError):
                    s.load_scenes()
            with patch("builtins.open", side_effect=PermissionError), self.assertRaises(s.RecoveryError):
                s.load_scenes()
            load.assert_not_called()
            self.assertFalse(s.SCENES)

    def test_first_run_and_legacy_sync_registry(self):
        s = self.server
        s.SCENES.clear()
        s.KEPT["lists"] = []
        s.write_json(self.e.MEMORY, {"title": "Original"})
        def load(scene, start):
            self.assertFalse(start)
            scene["engine"] = SimpleNamespace(start=Mock(), CONTROLLERS=[])
        with patch.object(s, "load_engine", side_effect=load):
            s.load_scenes()
            self.assertEqual([sc["name"] for sc in s.SCENES], ["Original"])
            s.SCENES.clear()
            s.write_json(s.REGISTRY, {"scenes": [{"id": "other"}], "sync": ["other"]})
            s.load_scenes()
            self.assertEqual([sc["id"] for sc in s.SCENES], ["other"])
            self.assertEqual(s.SYNC, {"other": 1})

    def test_playlist_read_failure_blocks_writes_and_retries(self):
        s = self.server
        s.KEPT["ready"] = True
        original = {"playlists": [{"name": "Night", "id": "night1", "effects": ["Example"]}]}
        s.write_json(s.PLAYLISTS, original)
        with patch("builtins.open", side_effect=PermissionError), patch.object(s, "first_playlists") as migrate:
            with self.assertRaises(s.RecoveryError):
                s.playlists()
            migrate.assert_not_called()
        self.assertIsNone(s.KEPT["lists"])
        self.assertEqual(s.read_json(s.PLAYLISTS), original)
        for bad in ('{', 'null', '{}', '{"playlists":{}}', '{"playlists":[{}]}'):
            Path(s.PLAYLISTS).write_text(bad)
            with self.assertRaises(s.RecoveryError):
                s.change_playlists({"save": {"name": "New"}})
            self.assertIsNone(s.KEPT["lists"])
            self.assertEqual(Path(s.PLAYLISTS).read_text(), bad)
        state = self.e.get_state()
        self.assertFalse(state["playlists"])
        self.assertIn("playlists.json", " ".join(state["problems"]))
        s.write_json(s.PLAYLISTS, original)
        self.assertEqual(s.playlists()[0]["name"], "Night")

    def test_legacy_copy_id_survives_edit_before_recording_adoption(self):
        s, e = self.server, self.e
        uid = upgrade.UpgradeRecovery.legacy(self)
        path = Path(e.LIBRARY, uid + ".json")
        data = json.loads(path.read_text())
        data["name"] = "Mobile copy"  # same UUID, independent name
        path.write_text(json.dumps(data))
        s.KEPT.update(lists=None, ready=True)
        s.write_json(s.PLAYLISTS, {"playlists": [{"id": "legacy", "name": "Old", "effects": ["Mobile copy"]}]})
        self.assertFalse(e.library_designs())
        self.assertEqual(s.playlist_named("legacy")["ids"], [uid])
        self.assertFalse(e.library_designs())
        self.assertIsNone(s.change_playlists({"save": {"name": "Unrelated"}})[0])
        self.assertEqual(s.read_json(s.PLAYLISTS)["playlists"][0]["ids"], [uid])
        s.KEPT["lists"] = None
        e.adopt_marks()
        self.assertEqual(s.playlist_named("legacy")["ids"], [uid])
