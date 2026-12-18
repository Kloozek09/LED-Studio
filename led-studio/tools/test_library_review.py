"""Exercise backups and competing edits through an isolated in-memory front server."""
import io
import json
from pathlib import Path
import unittest
from unittest.mock import patch
import zipfile

import test_consistency as fixtures
from test_setup_safety import A, C, group


class LibraryReview(unittest.TestCase):
    scene = fixtures.Consistency.scene
    request = fixtures.Consistency.request
    data = fixtures.Consistency.data

    def setUp(self):
        fixtures.Consistency.setUp(self)
        self.e.HERE = self.e.DATA

    def publish(self, value, frames=1):
        bundle = self.data(settings=[dict(type="slider", paramName="brightness", defaultValue=value)], value=value)
        length = int.from_bytes(bundle[:4], "big")
        header = json.dumps(dict(json.loads(bundle[4:4 + length]), frames=frames)).encode()
        self.e.publish_bundle(len(header).to_bytes(4, "big") + header + bundle[4 + length:] * frames, self.mark, None, True)

    def restore(self, backup):
        with patch.object(self.e.STREAMER, "stop"), patch.object(self.e.STREAMER, "play"):
            return self.e.restore_backup(backup)

    def test_snapshot_during_publish_preserves_frame_count_and_settings(self):
        self.publish(3)
        original = zipfile.ZipFile.write

        def during(archive, path, name):
            original(archive, path, name)
            if name.endswith(".bin"):
                self.assertFalse(self.e.DESIGN_LOCK.locked())
                self.publish(8, frames=2)

        with patch.object(zipfile.ZipFile, "write", during):
            backup = self.e.make_backup()
        self.assertEqual(len(self.output.read_bytes()), 12)
        self.assertEqual(self.restore(backup), 1)
        self.assertEqual(len(self.output.read_bytes()), 6)
        self.assertEqual(self.e.design_settings(self.uid)[0]["defaultValue"], 3)

    def test_restore_retires_earlier_redraw_only_on_success(self):
        e = self.e
        self.publish(3)
        backup = e.make_backup()
        self.publish(8)
        self.assertTrue(e.redraw_claim(dict(id=self.uid, by="old", generation=e.design_generation(self.uid)))["ok"])
        with patch.object(e, "install_design", side_effect=RuntimeError):
            self.assertIsNone(self.restore(backup))
        self.assertIn(self.uid, e.REDRAW["held"])
        e.REDRAW["failed"][self.uid] = self.mark
        self.assertEqual(self.restore(backup), 1)
        self.assertNotIn(self.uid, e.REDRAW["failed"])
        self.assertEqual(self.request("/api/publish", self.data(value=8), mark=self.mark, by="old")[0], 409)
        self.assertEqual(self.e.design_settings(self.uid)[0]["defaultValue"], 3)

    def test_legacy_zip_after_append_keeps_choices_without_playable_frames(self):
        e = self.e
        self.publish(3, frames=2)
        path = self.output.with_suffix(".json")
        meta = json.loads(path.read_bytes())
        meta.pop("members")
        path.write_text(json.dumps(meta))
        e.setup_save(dict(group(A, C, n=2), addTo="main", revision=e.map_mark()))
        backup = e.make_backup()
        self.assertEqual(self.restore(backup), 1)
        self.assertEqual(json.loads(path.read_bytes())["members"], [])
        self.assertEqual(e.read_design(self.uid)["settings"][0]["defaultValue"], 3)
        self.assertFalse(e.library_designs())
        with self.assertRaises(ValueError):
            e.Streamer.load(self.uid)
        # Neither a damaged frame nor a mismatch against the current map can
        # claim to be a pre-append recording. An old map needs its source.
        for size, mark, script in [(11, self.mark, True), (12, e.map_mark(), True), (12, self.mark, False)]:
            out = io.BytesIO()
            with zipfile.ZipFile(out, "w") as z:
                prefix = "library/" + self.uid
                z.writestr(prefix + ".bin", bytes(size))
                z.writestr(prefix + ".json", json.dumps(dict(meta, map=mark)))
                if script:
                    z.writestr(prefix + ".js", "// monochrome")
            self.assertIsNone(self.restore(out.getvalue()))

    def test_source_only_snapshot_cannot_use_a_later_recording(self):
        e = self.e
        self.publish(3)
        self.output.rename(self.output.with_suffix(".unavailable"))
        backup = e.make_backup()
        self.publish(8)
        for _ in range(2):
            with zipfile.ZipFile(io.BytesIO(backup)) as z:
                prefix = "library/" + self.uid
                self.assertNotIn(prefix + ".bin", z.namelist())
                meta = json.loads(z.read(prefix + ".json"))
                self.assertTrue(meta["sourceOnly"])
                self.assertEqual(meta["members"], [])
            self.assertEqual(self.restore(backup), 1)
            self.assertEqual(e.read_design(self.uid)["settings"][0]["defaultValue"], 3)
            with self.assertRaises(ValueError):
                e.Streamer.load(self.uid)
            backup = e.make_backup()
        for marker, script in [(False, True), (True, False)]:
            out = io.BytesIO()
            with zipfile.ZipFile(out, "w") as z:
                z.writestr(prefix + ".json", json.dumps(dict(meta, sourceOnly=marker)))
                if script:
                    z.writestr(prefix + ".js", "// monochrome")
            self.assertIsNone(self.restore(out.getvalue()))
        self.publish(5)
        self.assertEqual(len(e.Streamer.load(self.uid)["data"]), 6)

    def test_read_design_keeps_seconds_and_choices_in_one_generation(self):
        e = self.e
        self.publish(3)
        backup = e.make_backup()
        self.publish(8, frames=2)
        settings = e.design_settings

        def during(uid):
            # A restore after metadata was read must wait for the settings.
            if not e.ACTION.locked():
                self.restore(backup)
            return settings(uid)

        with patch.object(e, "design_settings", during):
            design = self.request("/api/design/" + self.uid)[1]
        self.assertEqual((design["liveSeconds"], design["settings"][0]["defaultValue"]), (2 / 12, 8))
        self.assertEqual(self.restore(backup), 1)
        design = e.read_design(self.uid)
        self.assertEqual((design["liveSeconds"], design["settings"][0]["defaultValue"]), (1 / 12, 3))

    def test_legacy_rename_repairs_files_and_old_archives_only_for_known_pair(self):
        e = self.e
        was, now = next(iter(e.RENAMED_EFFECTS.items()))
        old, new = e.design_id(was), e.design_id(now)
        self.assertIsNone(e.save_design(old, dict(name=[was], fps=[12], frames=[1]), bytes(6)))
        e.remember(favorites=[old])
        e.move_design(was, now)
        path = Path(e.LIBRARY, new + ".json")
        self.assertEqual(json.loads(path.read_bytes())["id"], new)
        self.assertEqual(e.recall()["favorites"], [new])
        for uid in (old, self.uid):
            path.write_text(json.dumps(dict(json.loads(path.read_bytes()), id=uid)))
            backup = e.make_backup()
            e.move_design(was, now)
            self.assertEqual(json.loads(path.read_bytes())["id"], new if uid == old else uid)
            self.assertEqual(self.restore(backup), 1 if uid == old else None)
            self.assertEqual(json.loads(path.read_bytes())["id"], new if uid == old else uid)

    def test_stale_phone_and_studio_edits_cannot_overwrite_or_delete(self):
        def edit(body, page="/api/playlists"):
            return self.request(page, json.dumps(body).encode())

        studio = "/studio/api/playlists"
        _, created = edit(dict(save=dict(name="Evening")))
        row = created["playlists"][0]
        saved = dict(row, effects=["Test"])
        self.assertEqual(edit(dict(save=saved))[0], 409)
        status, result = edit(dict(save=saved, revision=row["revision"]), studio)
        self.assertEqual(status, 200)
        self.assertEqual(result["committed"], result["playlists"][0]["revision"])
        for operation in [dict(save=row), dict(remove=row["id"])]:
            self.assertEqual(edit(dict(operation, revision=row["revision"]))[0], 409)
        self.assertEqual(self.server.playlist_named(row["id"])["ids"], [self.uid])
        self.assertEqual(edit(dict(remove=row["id"], revision=result["committed"]), studio)[0], 200)

    def test_playlist_receipt_never_advances_to_another_pages_edit(self):
        s = self.server
        _, uid = s.change_playlists({"save": {"name": "Evening"}})
        first = s.playlists_shown()[0]

        def after_commit(match):
            with patch.object(s, "replay"):
                s.change_playlists({"save": dict(first, name="Later"), "revision": s.playlists_shown()[0]["revision"]})

        with patch.object(s, "replay", after_commit):
            payload = dict(save=dict(first, name="Early"), revision=first["revision"])
            code, result = self.request("/api/playlists", json.dumps(payload).encode())
        self.assertEqual(code, 200)
        self.assertNotEqual(result["committed"], result["playlists"][0]["revision"])
        self.assertEqual(s.playlists_shown()[0]["name"], "Later")
        self.assertEqual(result["saved"], uid)
