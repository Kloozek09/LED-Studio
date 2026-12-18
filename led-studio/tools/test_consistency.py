"""Two independent tabs, simulated storage failures and controller maps. No real hardware."""
import io
import json
from pathlib import Path
import unittest
from unittest.mock import ANY, Mock, patch
import zipfile

import test_publishing as fixtures


class Consistency(unittest.TestCase):
    scene = fixtures.Publishing.scene
    request = fixtures.Publishing.request
    data = fixtures.Publishing.data

    def setUp(self):
        fixtures.Publishing.setUp(self)
        self.server.KEPT.update(lists=[], ready=True)
        self.folder = Path(self.e.DATA) / "sources"
        self.folder.mkdir()
        for engine in (self.e, self.other):
            engine.MY_EFFECTS = str(self.folder)
            engine.DELETED = str(self.folder / ".deleted")

    def test_both_views_report_the_running_build_before_and_after_setup(self):
        empty = self.scene("empty")["engine"]
        for scene, engine in (("empty", empty), ("main", self.e)):
            with patch.object(engine, "on_all", return_value=({}, [])):
                mobile = self.request("/api/state", target=scene)[1]
            studio = self.request("/studio/api/scenes", target=scene)[1]
            self.assertEqual(mobile["version"], self.server.VERSION_SHOWN)
            self.assertEqual(studio["version"], self.server.VERSION_SHOWN)

    def test_mobile_settings_never_report_current_pin(self):
        s = self.server
        h = object.__new__(s.Front)
        h.command, h.path = "POST", "/studio/api/mobile"
        h.client_address = ("127.0.0.1", 0)
        h.body_read = b'{"current":"test-current-value","pin":"test-replacement"}'
        h._route = Mock()
        with patch.dict(s.LOG, detail=True):
            h.route()
        self.assertTrue(s.log.called)
        self.assertNotIn("test-current-value", str(s.log.call_args_list))
        self.assertNotIn("test-replacement", str(s.log.call_args_list))
        self.assertNotIn("test-current-value", s.logbook.safe_text(h.body_read))
        legacy = "POST /studio/api/mobile with {current: test-current-value} -> 200\nordinary line"
        with patch.object(s, "tail", side_effect=lambda path, size: legacy if "setup.log" not in path else ""), \
                patch.object(s, "report_machine", return_value=[]):
            report = s.report()
        self.assertIn("ordinary line", report)
        self.assertNotIn("test-current-value", report)

    def test_mobile_schedule_requires_displayed_revision_and_scene(self):
        s, e = self.server, self.e
        old = dict(time="22:00", action="on", what="")
        e.set_schedule([old])
        first = s.schedule_page()["revisions"]["main"]
        send = lambda rev, entries: json.dumps(dict(revision=rev, entries=entries)).encode()
        route = "/api/schedule"
        self.assertEqual(self.request("/api/power", b'{"on":false}', target=None)[0], 409)
        self.assertEqual(self.request(route, send(first, []), target=None)[0], 400)
        self.assertEqual(self.request(route, send(first, [dict(old, time="")]))[0], 400)
        self.assertEqual(len(e.saved_schedule()), 1)
        self.assertIsNone(s.save_schedule(dict(changes=[dict(scene="main", revision=first,
                                                             entries=[dict(old, time="23:00")])])))
        code, conflict = self.request(route, send(first, [old, dict(old, time="12:00")]))
        self.assertEqual(code, 409)
        self.assertEqual(conflict["schedule"], e.saved_schedule())
        self.assertEqual(conflict["schedule"][0]["time"], "23:00")
        self.assertEqual(self.request("/studio/api/schedule", b'{"scene":"main","entries":[]}')[0], 400)
        self.assertEqual(e.saved_schedule()[0]["time"], "23:00")
        code, saved = self.request(route, send(conflict["scheduleRevision"], [old]))
        self.assertEqual(code, 200)
        self.assertEqual(saved["scheduleRevision"], s.schedule_page()["revisions"]["main"])
        self.assertEqual(self.other.saved_schedule(), [])

    def test_tools_controller_comparison_round_trip(self):
        e = self.e
        original = e.map_now()
        e.map_keep(dict(original, tall=2.7))
        camera = dict(original, tall=1.1, mapped="camera, yesterday", **{"from": "studio"})
        e.studio_save_layout(json.dumps(camera).encode())
        mark = e.map_mark()
        points = {"coordinates": [{"x": -0.25}, {"y": 0.7}]}
        with patch.object(e.CONTROLLERS[0], "call", return_value=points):
            code, preview = self.request("/studio/api/tree/layout", mark=mark)
            self.assertEqual(code, 200)
        route = "/studio/api/layout/import"
        self.assertEqual(self.request(route, b'{"comparison":"wrong"}', mark=mark)[0], 409)
        body = json.dumps({"comparison": preview["comparison"]}).encode()
        self.assertEqual(self.request(route, body, mark=mark)[0], 200)
        controller = e.map_now()
        self.assertEqual(controller["coords"], preview["coords"])
        self.assertEqual(controller["from"], "controller")
        self.assertEqual(controller["tall"], 2.7)
        self.assertIn("read", controller)
        self.assertNotIn("mapped", controller)
        for wanted in (camera, controller, camera, controller):
            e.map_use({"from": wanted["from"]}, e.map_mark())
            self.assertEqual(e.map_now(), wanted)

    def test_failed_settings_and_scene_changes_do_not_become_active(self):
        s, e = self.server, self.e
        self.assertIsNone(s.set_pin({"pin": "1857"})[0])
        original = s.settings()
        old_ports = dict(s.PORTS)
        s.PENDING.update(remote=19111, studio=19112, opened=[19111, 19112], timer=Mock())
        with patch.object(s, "write_json", side_effect=PermissionError), patch.object(s, "stop_listening") as close:
            for action in (lambda: s.set_pin({"pin": ""}), lambda: s.set_pin({"pin": "7254"}),
                           lambda: s.change_playlists({"save": {"name": "Failed"}}),
                           lambda: s.set_sync("main", 1), lambda: s.change_scenes({"rename": "main", "name": "Elsewhere"}),
                           lambda: s.change_scenes({"remove": "main"})):
                with self.assertRaises(OSError):
                    action()
            self.assertTrue(s.change_ports({"confirm": True})[0])
            close.assert_called_once_with([19111, 19112])
        self.assertEqual(s.settings(), original)
        self.assertEqual(s.PORTS, old_ports)
        self.assertFalse(s.PENDING)
        self.assertEqual(s.playlists(), [])
        self.assertNotIn("main", s.SYNC)
        self.assertIs(s.scene_named("main"), self.left)
        self.assertEqual(self.left["name"], "main")
        before = e.STREAMER.speed
        with patch.object(e, "swap_in", side_effect=PermissionError):
            with self.assertRaises(OSError):
                e.set_speed(160)
            e.remember_background(playing=True)
        self.assertEqual(e.STREAMER.speed, before)

    def test_device_config_and_layout_roll_back_with_registry(self):
        s, e = self.server, self.e
        first = e.CONTROLLERS[0]
        paths = [Path(e.CONFIG_PATH), Path(e.LAYOUT)]
        before = [p.read_bytes() for p in paths]
        group = fixtures.fixture.group(first.ip, fixtures.fixture.C, n=2)
        with patch.object(s, "save_scenes", side_effect=PermissionError), self.assertRaises(OSError):
            s.save_setup(self.left, dict(group, name="New name"))
        self.assertEqual(e.CONTROLLERS, [first])
        self.assertEqual([p.read_bytes() for p in paths], before)
        swap = e.swap_in

        def fail_layout(tmp, destination):
            if destination == e.LAYOUT:
                raise PermissionError()
            swap(tmp, destination)

        with patch.object(e, "swap_in", side_effect=fail_layout):
            with self.assertRaises(OSError):
                e.rename_device(dict(target=e.member_key(first), name="Different"))
            with self.assertRaises(OSError):
                e.rewrite_device(first, ip=fixtures.fixture.C)
        self.assertEqual([p.read_bytes() for p in paths], before)

    def test_unavailable_stored_movie_leaves_live_stream_alone(self):
        e = self.e
        e.remember(library=self.uid)
        with patch.object(e.CONTROLLERS[0], "call", return_value={"movies": []}) as request, \
                patch.object(e.STREAMER, "stop") as stop:
            self.assertTrue(e.apply_action("/api/play", dict(id=self.uid, library=False)))
            request.assert_called_once_with("GET", "movies")
            stop.assert_not_called()
        self.assertEqual(e.recall()["library"], self.uid)

    def test_sync_failure_reaches_initiating_mobile_page(self):
        s, e = self.server, self.e
        s.SYNC.update(main=1, other=1)
        with patch.object(s.threading, "Thread", side_effect=lambda target, args, daemon: Mock(start=lambda: target(*args))), \
                patch.object(self.other.STREAMER, "stop") as stop, patch.object(e, "on_all", return_value=({}, [])):
            s.mirror(self.left, "/api/play", dict(id=self.uid, library=True))
            stop.assert_not_called()
            self.assertIn("other", " ".join(e.get_state()["problems"]))

    def test_govee_wiring_release_stays_with_original_test(self):
        e = self.e
        with patch.dict(e.STEPPING, ip=fixtures.fixture.C, owner="first"), patch.object(e, "step_release") as release:
            e.setup_govee_step(dict(ip=fixtures.fixture.C, owner="other", done=True))
            release.assert_not_called()
            with self.assertRaises(self.other.StudioError):
                self.other.setup_govee_step(dict(ip=fixtures.fixture.C, sections=2, k=1, owner="other"))
            e.setup_govee_step(dict(ip=fixtures.fixture.C, owner="first", done=True))
            release.assert_called_once()

    def test_rename_and_playlist_removal_roll_back(self):
        s = self.server
        s.save_categories(dict(categories=["Old"], effects={"Test": ["Old"]}))
        _, uid = s.change_playlists({"save": dict(name="Show", category="Old")})
        self.assertTrue(uid)
        self.e.remember(playlist=dict(list=uid))
        old = self.request("/studio/api/categories")[1]
        rename = dict(categories=["New"], effects={"Test": ["New"]}, rename={"from": "Old", "to": "New"},
                      revision=old["revision"])
        write = s.write_json

        def fail(target):
            def saving(path, data):
                if path == target:
                    raise PermissionError()
                write(path, data)
            return patch.object(s, "write_json", side_effect=saving)

        with fail(s.CATEGORIES), self.assertRaises(OSError):
            self.request("/studio/api/categories", json.dumps(rename).encode())
        self.assertEqual(s.playlists()[0]["category"], "Old")
        self.assertEqual(s.read_json(s.PLAYLISTS)["playlists"], s.playlists())
        self.assertEqual(self.request("/studio/api/categories", json.dumps(rename).encode())[0], 200)
        self.assertEqual(s.playlists()[0]["category"], "New")
        self.assertEqual(self.request("/studio/api/categories", json.dumps(old).encode())[0], 409)
        self.assertEqual(s.playlist_named(uid)["ids"], [self.uid])
        with fail(s.PLAYLISTS), self.assertRaises(OSError):
            s.change_playlists({"remove": uid})
        self.assertEqual(self.e.recall()["playlist"]["list"], uid)
        self.assertEqual(len(s.playlists()), 1)

    def test_join_follows_named_playlist_and_large_legacy_list(self):
        s, e = self.server, self.e
        _, uid = s.change_playlists({"save": dict(name="Show", effects=["Test"])})
        e.remember(playlist=dict(list=uid))
        s.set_sync("main", 1)
        with patch.object(e.STREAMER, "alive", return_value=True), \
                patch.object(e.STREAMER, "current", self.uid), patch.object(e.STREAMER, "playlist", [self.uid]), \
                patch.object(self.other, "apply_action", return_value=[]) as follow, \
                patch.object(s.threading, "Thread", side_effect=lambda target, daemon: Mock(start=target)):
            s.set_sync("other", 1)
            follow.assert_any_call("/api/playlist", dict(list=uid, on=True), current=ANY)
        with patch.object(e, "set_playlist", return_value=[]) as save:
            e.apply_action("/api/playlist", dict(ids=[self.uid] * 200, seconds=30, on=True))
            save.assert_called_once()

    def test_late_publish_after_delete_or_recreation(self):
        e = self.e
        script = self.folder / "Test.js"
        script.write_text("// monochrome")
        old = e.studio_publish_status()[0]["generation"]
        for engine in (e, self.other):
            engine.publish_bundle(self.data(), engine.map_mark(), None, True)
            self.assertFalse(engine.redraw_claim(dict(id=self.uid, by="old", generation=old))["ok"])
            self.assertTrue(engine.redraw_claim(dict(id=self.uid, by="old"))["ok"])
        e.delete_effect("Test", str(script))
        self.assertFalse(script.exists())
        for engine in (e, self.other):
            self.assertNotIn(self.uid, engine.REDRAW["held"])
            self.assertFalse(Path(engine.LIBRARY, self.uid + ".bin").exists())
            with self.assertRaises(engine.StudioError):
                engine.publish_bundle(self.data(), engine.map_mark(), None, True, "old")
        script.write_text("// new")
        e.note_deleted("Test", False)
        with self.assertRaises(e.StudioError):
            e.publish_bundle(self.data(), e.map_mark(), None, True)
        e.publish_bundle(self.data(script="// new"), e.map_mark(), None, True)
        self.assertTrue(self.output.exists())

    def test_saved_frame_migration_and_windows_round_trip(self):
        e = self.e
        for layer, base in ((dict(type="outline-line", p={"mirror": True}), "#000000"),
                            (dict(type="curtain-tree", leds=[1, 3]), "#000000"),
                            (dict(type="solid"), "#ff8930")):
            comp = dict(layers=[layer], base=base)
            script = "// custom\r\nvar composition = " + json.dumps(comp) + ";\r\n"
            (self.folder / "Test.js").write_bytes(script.encode("utf-8-sig"))
            e.publish_bundle(self.data(script=script), self.mark, None, True)
            meta = self.output.with_suffix(".json")
            meta.write_text(json.dumps(dict(json.loads(meta.read_bytes()), outlineRenderer=1)))
            item = e.studio_publish_status()[0]
            self.assertEqual(item["state"], "changed")
            self.assertNotIn("edited", item)
            copy = self.request("/api/design/" + self.uid)[1]["script"]
            self.assertEqual(copy, script)
            e.publish_bundle(self.data(script=copy), self.mark, None, False)
            self.assertEqual(e.studio_publish_status()[0]["state"], "ok")

    def test_legacy_backup_keeps_local_access_and_validates_settings(self):
        e = self.e
        local = dict(pin={"hash": "example"}, sessions={"local": 42})
        e.remember(**local)
        with zipfile.ZipFile(io.BytesIO(e.make_backup())) as z:
            state = json.loads(z.read("remote-state.json"))
            self.assertNotIn("pin", state)
            self.assertNotIn("sessions", state)
        for extra, expected in ((dict(schedule=5), None), (dict(playlist={"ids": 6}), None), ({}, 0)):
            raw = io.BytesIO()
            with zipfile.ZipFile(raw, "w") as z:
                z.writestr("remote-state.json", json.dumps(dict(extra, pin={}, sessions={})))
            self.assertEqual(e.restore_backup(raw.getvalue()), expected)
            self.assertEqual({k: e.recall()[k] for k in local}, local)

    def test_restore_checks_both_files_before_overwriting_either(self):
        e = self.e
        prefix = "library/" + self.uid
        meta = dict(id=self.uid, name="Test", fps=12, frames=8000000)
        def backup(files):
            out = io.BytesIO()
            with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
                for ext, raw in files.items():
                    z.writestr(prefix + ext, raw)
            return out.getvalue()
        data = backup({".bin": bytes(48000000), ".json": json.dumps(meta)})
        with patch.object(e, "MAX_BACKUP", len(data) + 1):
            self.assertEqual(e.restore_backup(data), 1)
        self.assertEqual(self.output.stat().st_size, 48000000)
        for files in [{".bin": b"short"}, {".json": json.dumps(meta)}, {".settings": "[]"},
                      {".bin": bytes(8), ".json": json.dumps(dict(meta, frames=2))},
                      {".bin": b"short", ".json": json.dumps(meta)}]:
            self.assertIsNone(e.restore_backup(backup(files)))
            self.assertEqual(self.output.stat().st_size, 48000000)
        with patch.object(e, "MAX_FRAMES", 1024):
            self.assertIsNone(e.restore_backup(data))
        self.assertEqual(self.output.stat().st_size, 48000000)
