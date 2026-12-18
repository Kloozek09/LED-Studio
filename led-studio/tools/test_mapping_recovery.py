"""Offline regression tests for setup, map ownership and redraw across device changes."""
import io
import json
from pathlib import Path
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError

import test_publishing as fixtures
from test_setup_safety import A, B, C, group


class MappingRecovery(unittest.TestCase):
    scene = fixtures.Publishing.scene
    request = fixtures.Publishing.request
    data = fixtures.Publishing.data

    def setUp(self):
        fixtures.Publishing.setUp(self)
        self.scripts = Path(self.e.DATA) / "effects"
        self.scripts.mkdir()
        self.e.MY_EFFECTS = self.other.MY_EFFECTS = str(self.scripts)
        self.e.OPENER = self.other.OPENER = Mock()
        self.camera = dict(coords=[-0.25, 0, 0, 0.25, 1, 0], tall=1.7)

    def append(self):
        return dict(group(A, C, n=2), addTo="main", revision=self.e.map_mark())

    def test_both_maps_survive_append_and_controller_refresh(self):
        e = self.e
        e.map_save(self.camera, tuple(e.CONTROLLERS))
        added = self.append()
        # The server takes the existing part from disk, even if a stale tab sent other points.
        self.server.save_setup(self.right, added)
        self.assertEqual(e.map_choices()["from"], "studio")
        controller = added["layout"]["coords"]
        studio = self.camera["coords"] + controller[6:]
        self.assertEqual(e.map_now()["coords"], studio)
        self.assertEqual(e.map_kept("controller", e.map_now())["coords"], controller)
        fresh = e.map_now()
        fresh["coords"] = [0.35] * 12
        with patch.object(e, "setup_read", return_value=dict(layout=fresh)):
            self.assertFalse(e.map_refresh()["changed"])
        self.assertEqual(e.map_now()["coords"], studio)
        e.map_use({"from": "controller"})
        self.assertEqual(e.map_now()["coords"], fresh["coords"])
        e.map_use({"from": "studio"})
        self.assertEqual(e.map_now()["coords"], studio)
        self.assertEqual(e.map_now()["tall"], self.camera["tall"])

    def test_append_to_controller_preserves_camera_alternate_and_rolls_back_on_failure(self):
        e = self.e
        e.map_save(self.camera, tuple(e.CONTROLLERS))
        e.map_use({"from": "controller"})
        files = [Path(e.LAYOUT), Path(e.CONFIG_PATH), Path(e.LAYOUT_BACKUPS, "map-studio.json")]
        before = [f.read_bytes() for f in files]
        with self.assertRaises(OSError):
            e.setup_save(self.append(), Mock(side_effect=OSError("registry write failed")))
        self.assertEqual([f.read_bytes() for f in files], before)
        e.setup_save(self.append())
        self.assertEqual(e.map_choices()["from"], "controller")
        self.assertEqual(e.map_now()["coords"], self.append()["layout"]["coords"])
        e.map_use({"from": "studio"})
        self.assertEqual(e.map_now()["coords"][:6], self.camera["coords"])

    def test_group_reread_aligns_existing_camera_member_by_identity(self):
        e = self.e
        e.map_save(self.camera, tuple(e.CONTROLLERS))
        new_group = group(C, A, n=2)
        e.setup_save(new_group)
        e.map_use({"from": "studio"})
        self.assertEqual(e.map_now()["coords"], new_group["layout"]["coords"][:6] + self.camera["coords"])
        # Changing the original controller's profile is not an append.
        changed = dict(group(C, A, "127.0.0.5", n=2), addTo="main", revision=e.map_mark())
        changed["controllers"][1]["bytes"] = 4
        with self.assertRaisesRegex(e.StudioError, "changed"):
            e.setup_save(changed)

    def test_late_camera_commit_cannot_replace_a_newer_map(self):
        e = self.e
        e.setup_save(self.append())
        start = self.request("/api/map/targets")[1]["scenes"][0]
        self.assertEqual(start["revision"], e.map_mark(camera=True))
        before = json.dumps(dict(coords=[0.3] * 12)).encode()
        self.assertEqual(self.request("/studio/api/layout/save", before, mark=e.map_mark())[0], 200)
        h = object.__new__(e.Handler)
        h.path, h._send = "/api/map/save", Mock()
        for target, count in ((start["target"], 4), (start["devices"][1]["target"], 2)):
            h.headers = {"X-Scene": "main", "X-Map-Target": target}
            h._upload = lambda size: json.dumps(dict(coords=[0.5] * (count * 3))).encode()
            for revision in (None, start["revision"]):
                if revision:
                    h.headers["X-Map-Mark"] = revision
                h.do_POST()
                self.assertEqual(h._send.call_args.args[0], 409)
                self.assertEqual(e.map_now()["coords"], [0.3] * 12)
        h.headers["X-Map-Mark"] = e.map_about()["revision"]
        draw_mark = e.map_mark()
        e.layout_tall(dict(tall=2))
        self.assertEqual(e.map_mark(), draw_mark)
        h.do_POST()
        self.assertEqual(h._send.call_args.args[0], 409)
        self.assertEqual(e.map_now()["tall"], 2)
        h.headers["X-Map-Mark"] = e.map_about()["revision"]
        h.do_POST()
        self.assertEqual(h._send.call_args.args[0], 200)
        self.assertEqual(e.map_choices()["from"], "studio")

    def test_recover_gallery_and_phone_copy_after_size_and_profile_changes(self):
        e, uid = self.e, "AABBCCDD"
        settings = [dict(type="slider", paramName="brightness", defaultValue=6)]
        bundle = self.data(settings=settings)
        length = int.from_bytes(bundle[:4], "big")
        head = json.dumps(dict(json.loads(bundle[4:4 + length]), id=uid, name="Phone copy")).encode()
        copy = len(head).to_bytes(4, "big") + head + bundle[4 + length:]
        (self.scripts / "Test.js").write_text("// monochrome")
        e.publish_bundle(bundle, self.mark, None, True)
        e.publish_bundle(copy, self.mark, None, False)
        rgbw = group(A, C, n=2)
        rgbw["controllers"][0]["bytes"] = 4
        for setup in (self.append(), rgbw):
            e.setup_save(setup)
            self.assertFalse(e.library_designs())
            stale = self.request("/api/redraw")[1]["effects"]
            self.assertEqual({x["id"] for x in stale if x["old"] and x["editable"]}, {self.uid, uid})
            status = {entry["id"]: entry for entry in self.request("/studio/api/remote/status")[1]}
            self.assertTrue(status[uid]["mobile"])
            for key in (self.uid, uid):
                with self.assertRaises(ValueError):
                    e.Streamer.load(key)
                self.assertEqual(status[key]["state"], "changed")
                self.assertEqual(status[key]["settings"], settings)
                self.assertEqual(self.request("/api/design/" + key)[1]["settings"], settings)
            mark = e.map_mark()
            self.assertTrue(e.redraw_claim(dict(id=uid, by="studio", generation=status[uid]["generation"]))["ok"])
            self.assertEqual(self.request("/studio/api/remote/copy", copy + bytes(8), mark=mark, by="studio")[0], 200)
            e.publish_bundle(bundle + bytes(8), mark, None, True)
            self.assertEqual(len(e.library_designs()), 2)
            self.assertEqual(len(e.Streamer.load(uid)["data"]), sum(e.FRAME_SIZES))
            self.assertEqual(e.read_design(uid)["settings"], settings)

    def test_legacy_source_without_member_keys_can_rebuild_a_missing_movie(self):
        e = self.e
        e.publish_bundle(self.data(), self.mark, None, False)
        meta = self.output.with_suffix(".json")
        meta.write_text(json.dumps(dict(id=self.uid, name="Test", frames=1, fps=20, liveFps=20)))
        self.output.unlink()
        self.assertFalse(e.library_designs())
        self.assertTrue(e.get_state(redraw_only=True)["effects"][0]["old"])
        self.assertEqual(e.read_design(self.uid)["script"], "// monochrome")

    def test_cross_scene_search_and_read_use_owners_gen1_protocol_and_errors(self):
        setup = group(B, n=2)
        setup["controllers"][0].update(gen1=True, rt_version=1)
        self.other.setup_save(setup)
        owner = self.other.CONTROLLERS[0]
        owner._http = Mock(side_effect=[dict(number_of_led=2, fw_family="D"), {}] * 3)
        owner.call = Mock(side_effect=[{}, {}, {"coordinates": [{"x": 0}, {"x": 1}]}, {},
                                       {}, self.other.LayoutUnavailable("no map")])
        self.assertEqual(self.e.setup_describe(B)["rtVersion"], 1)
        read = self.e.setup_read([B])
        self.assertEqual(read["controllers"][0]["rt_version"], 1)
        with self.assertRaisesRegex(self.e.StudioError, "no stored map"):
            self.e.setup_read([B])
        self.e.OPENER.open.assert_not_called()
        self.server.save_setup(self.left, read)
        self.assertEqual(self.other.CONTROLLERS[0].rt_version, 1)

    def test_partial_reread_keeps_generation_without_overriding_real_evidence(self):
        setup = group(B, n=2)
        setup["controllers"][0].update(gen1=True, rt_version=1)
        self.other.setup_save(setup)
        owner = self.other.CONTROLLERS[0]
        owner._http = Mock(side_effect=[dict(number_of_led=2), {}, dict(number_of_led=2, fw_family="G", fw_version="3.0")])
        owner.call = Mock(return_value={})
        self.assertEqual(self.e.setup_describe(B)["rtVersion"], 1)
        self.assertEqual(self.e.setup_describe(B)["rtVersion"], 3)
        self.assertEqual(owner.rt_version, 1)

    def test_late_renewal_cannot_restart_a_stopped_or_replaced_feed(self):
        stream = self.e.STREAMER
        device = self.e.CONTROLLERS[0]
        device.go_live = Mock()
        flag = stream.stop_flag
        with patch.object(stream, "alive", return_value=True):
            stream._renew(device, flag)
            flag.set()
            stream._renew(device, flag)
            stream.stop_flag = self.e.threading.Event()
            stream._renew(device, flag)
        device.go_live.assert_called_once_with()

    def test_cross_scene_pro_read_reuses_owners_verification_and_session(self):
        setup = group(B, n=2)
        setup["controllers"][0]["emptyVerify"] = True
        setup["layout"]["devices"][0]["product"] = "TWPRO500WRLP"
        self.other.setup_save(setup)
        calls = []

        def respond(req, timeout):
            path = req.selector.split("/xled/v1/")[1]
            calls.append(path)
            if path == "verify" and req.data != b"":
                raise HTTPError(req.full_url, 401, "wrong verification", {}, None)
            reply = {"gestalt": dict(number_of_led=2, product_code=" TWPRO500WRLP " if calls.count("gestalt") == 1 else ""),
                     "login": {"authentication_token": "MTIzNDU2Nzg=", "challenge-response": "test"},
                     "led/layout/full": {"coordinates": [{"x": 0}, {"x": 1}]}}
            return io.BytesIO(json.dumps(dict(code=1000, **reply.get(path, {}))).encode())

        self.other.OPENER = Mock(open=respond)
        self.assertTrue(self.e.setup_describe(B)["signedIn"])
        read = self.e.setup_read([B])
        self.assertTrue(read["controllers"][0]["emptyVerify"])
        self.server.save_setup(self.left, read)
        self.assertTrue(self.other.CONTROLLERS[0].empty_verify)
        self.assertEqual(calls.count("login"), 1)
        self.assertEqual(calls.count("verify"), 1)
        self.e.OPENER.open.assert_not_called()


if __name__ == "__main__":
    unittest.main()
