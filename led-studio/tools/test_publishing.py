"""Exercise real front/engine routing in memory. No listeners, network or controller calls."""

import io
import json
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import test_setup_safety as fixture


class Publishing(unittest.TestCase):
    scene = fixture.SetupSafety.scene

    def setUp(self):
        fixture.SetupSafety.setUp(self)
        self.server.save_setup(self.left, fixture.group(fixture.A, n=2))
        self.server.save_setup(self.right, fixture.group(fixture.B, n=2))
        self.other = self.right["engine"]
        self.mark = self.e.map_mark()
        self.uid = self.e.design_id("Test")
        self.output = Path(self.e.LIBRARY, self.uid + ".bin")

    def request(self, path, raw=None, target="main", mark=None, room=None, by=None):
        h = object.__new__(self.server.Front)
        h.server = SimpleNamespace(server_address=("127.0.0.1", self.server.PORTS["studio"]))
        h.path, h.command = path, "GET" if raw is None else "POST"
        h.headers = {"Host": "localhost", "Cookie": "led_studio_scene=other; led_scene=other",
                     "Content-Length": str(len(raw or b""))}
        for key, value in [("X-Scene", target), ("X-Map-Mark", mark), ("X-Room-Mark", room)]:
            if value is not None:
                h.headers[key] = value
        if by:
            h.headers["X-Redraw-By"] = by
        h._send, h._text, h.rfile = Mock(), Mock(), io.BytesIO(raw or b"")
        h._route()
        self.assertFalse(h._text.called, h._text.call_args)
        return h._send.call_args.args[:2]

    def data(self, whole=False, value=128, script=None, settings=None):
        fields = dict(name="Test", id=self.uid, fps=12, frames=1, settings=settings or [],
                      preview=dict(xy=[0, 0], count=1, frames=1, rgb="AAAA"),
                      script=script or ('var composition = {"room":true};' if whole else "// monochrome"))
        head = json.dumps(fields).encode()
        return len(head).to_bytes(4, "big") + head + bytes([value] * 3 + [0]) * 2

    def test_explicit_scene_wins_over_shared_cookie_and_cannot_fall_back(self):
        old = Path(self.other.LAYOUT).read_bytes()
        path = "/studio/api/layout/save"
        raw = json.dumps(dict(coords=[0.1] * 6, devices=[dict(ip=fixture.C)])).encode()
        self.assertEqual(self.request(path, raw, target="gone", mark=self.mark)[0], 409)
        self.assertEqual(self.request(path, raw, target=None, mark=self.mark)[0], 409)
        self.assertEqual(self.request(path, raw)[0], 409)
        self.assertEqual(self.request(path, raw, mark=self.mark)[0], 200)
        self.assertEqual(Path(self.other.LAYOUT).read_bytes(), old)
        for source in ["/layout.json", "/studio/data/layout.json", "/studio/api/remote/layout"]:
            code, layout = self.request(source)
            self.assertEqual(code, 200)
            self.assertEqual(layout["coords"], [0.1] * 6)
            self.assertEqual(layout["devices"][0]["ip"], fixture.A)
            self.assertEqual(layout["revision"], self.e.map_mark())
            self.assertEqual(layout["memberKeys"], [self.e.member_key(self.e.CONTROLLERS[0])])
        self.assertNotIn("revision", json.loads(Path(self.e.LAYOUT).read_text()))
        for stale in [path, "/studio/api/layout/restore", "/studio/api/tree/preview", "/studio/api/layout/tall"]:
            self.assertEqual(self.request(stale, raw, mark=self.mark)[0], 409)

    def test_same_encoder_for_both_pages_and_no_partial_save(self):
        for kind, value in (("twinkly", 45), ("hue", 128), ("govee", 128)):
            self.e.CONTROLLERS[0].kind = kind
            for path in ["/api/publish", "/studio/api/remote/publish"]:
                code, result = self.request(path, self.data(), mark=self.e.map_mark())
                self.assertEqual((code, result["id"]), (200, self.uid))
                self.assertEqual(self.output.read_bytes(), bytes([value]) * 6)
        self.assertFalse(list(Path(self.other.LIBRARY).glob("*.bin")))
        self.assertEqual(self.request("/api/publish", self.data(whole=True), mark=self.e.map_mark())[0], 400)
        self.assertEqual(self.request("/api/publish", self.data(value=32), mark=self.mark)[0], 409)
        self.assertEqual(self.request("/api/publish", self.data(value=32), target=None, mark=self.mark)[0], 409)
        self.assertEqual(self.output.read_bytes(), bytes([128]) * 6)

    def test_failure_during_install_rolls_back_every_file(self):
        self.request("/api/publish", self.data(), mark=self.mark)
        def files():
            return {p: p.read_bytes() for folder in (self.e.LIBRARY, self.e.PREVIEWS) for p in Path(folder).iterdir()}
        before = files()
        original = self.e.swap_in
        def fail(src, dst):
            if dst.endswith(".settings") and src.endswith(".tmp"):
                raise OSError("interrupted")
            original(src, dst)
        with patch.object(self.e, "swap_in", fail), self.assertRaises(OSError):
            self.request("/api/publish", self.data(value=64), mark=self.mark)
        self.assertEqual(files(), before)

    def test_only_old_outline_designs_need_one_redraw_with_saved_settings(self):
        folder = self.output.parent.parent / "effects"
        folder.mkdir()
        self.e.MY_EFFECTS = str(folder)
        settings = [dict(type="slider", paramName="speed", defaultValue=8)]
        def script(layer, whole=False):
            comp = dict(name="Test", room=whole, layers=[layer])
            return "var composition = " + json.dumps(comp, separators=(",", ":")) + ";\n"

        outline = dict(type="outline-peppermint")
        nested = dict(type="effect", src=script(outline))
        for layer, whole, stale in [(outline, False, True), (outline, True, True), (nested, False, True),
                                    (dict(type="effect", src=script(dict(type="solid"))), False, True),
                                    (dict(type="curtain-tree", name="outline-border"), False, False),
                                    (dict(type="solid"), True, False)]:
            with self.subTest(layer=layer, whole=whole):
                source = script(layer, whole)
                (folder / "Test.js").write_bytes(source.encode())
                bundle = self.data(script=source, settings=settings)
                room = self.server.scene_mark() if whole else None
                publish = "/studio/api/remote/publish" if whole else "/api/publish"
                self.assertEqual(self.request(publish, bundle, mark=self.mark, room=room)[0], 200)
                meta_path = self.output.with_suffix(".json")
                meta = json.loads(meta_path.read_bytes())
                self.assertEqual("outlineRenderer" in meta, stale)
                meta.pop("outlineRenderer", None)     # A design saved by the earlier renderer.
                meta_path.write_text(json.dumps(meta), encoding="utf-8")
                status = "/studio/api/remote/status"
                entry = self.request(status)[1][0]
                self.assertEqual(entry["state"], "changed" if stale else "ok")
                self.assertNotIn("edited", entry)
                self.assertEqual(entry["settings"], settings)
                self.assertEqual(json.loads(meta_path.read_bytes()), meta)
                if stale:
                    self.assertEqual(self.request("/studio/api/remote/publish", bundle, mark=self.mark, room=room)[0], 200)
                    self.assertEqual(self.request(status)[1][0]["state"], "ok")
                    self.assertEqual(self.e.map_mark(), self.mark)
                    if whole:
                        self.assertEqual(self.server.scene_mark(), room)

    def test_interactive_save_invalidates_background_draw(self):
        claim = json.dumps({"id": self.uid, "by": "desktop"}).encode()
        self.assertTrue(self.request("/studio/api/remote/claim", claim, mark=self.mark)[1]["ok"])
        self.assertEqual(self.request("/api/publish", self.data(), mark=self.mark)[0], 200)
        result = self.request("/studio/api/remote/publish", self.data(value=25), mark=self.mark, by="desktop")
        self.assertEqual(result[0], 409)
        self.assertEqual(self.output.read_bytes(), bytes([45]) * 6)
        self.assertTrue(self.request("/api/redraw", claim, mark=self.mark)[1]["ok"])
        self.assertEqual(self.request("/studio/api/remote/publish", self.data(value=25), mark=self.mark, by="desktop")[0], 200)
        with patch.object(self.e, "member_key", return_value="changed"), self.assertRaises(ValueError):
            self.e.Streamer.load(self.uid)

    def test_removed_scene_and_stale_room_cannot_publish_or_play(self):
        path = "/studio/api/remote/publish"
        code, room = self.request("/studio/api/room")
        self.assertEqual(code, 200)
        self.assertEqual(set(room["layouts"]), {"main", "other"})
        mark = room["revision"]
        self.assertEqual(self.request(path, self.data(True), mark=self.mark, room=mark)[0], 200)
        self.assertEqual(self.e.library_designs()[0]["scene"], mark)
        self.other.studio_save_layout(json.dumps({"coords": [0.25] * 6}).encode(), edit_mark=self.other.map_mark())
        self.assertEqual(self.request(path, self.data(True, 64), mark=self.mark, room=mark)[0], 409)
        self.assertEqual(self.output.read_bytes(), bytes([45]) * 6)
        self.server.write_json(self.server.BUILDER, {"out": ["main"]})
        self.assertEqual(self.e.library_designs(), [])
        with patch.object(self.e, "remember") as remember, patch.object(self.e.STREAMER, "play") as play:
            self.assertTrue(self.e.play(self.uid))
            self.assertTrue(self.e.set_playlist([self.uid], 30, True))
            remember.assert_not_called()
            play.assert_not_called()
        with self.assertRaises(ValueError):
            self.e.Streamer.load(self.uid)
        self.assertEqual(self.request(path, self.data(True), mark=self.mark, room=self.server.scene_mark())[0], 409)
        self.assertNotIn("main", self.request("/studio/api/room")[1]["layouts"])
        self.assertEqual(self.request(path, self.data(), mark=self.mark)[0], 200)
        self.assertEqual(len(self.e.library_designs()), 1)

    def test_failed_and_inconsistent_room_reads_do_not_invent_coordinates(self):
        with patch.object(self.e, "layout_snapshot", return_value=None):
            self.assertEqual(self.request("/studio/api/room")[0], 409)
        with patch.object(self.server, "scene_mark", side_effect=["before", "after"]):
            self.assertEqual(self.request("/studio/api/room")[0], 409)
        Path(self.server.BUILDER).write_text("{", encoding="utf-8")
        self.assertFalse(self.e.in_room())
        self.assertEqual(self.request("/studio/api/room")[0], 409)
        self.assertEqual(self.request("/api/publish", self.data(), mark=self.mark)[0], 200)


if __name__ == "__main__":
    unittest.main()
