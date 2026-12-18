"""Per-controller rates through the real Studio and phone routes, with no network."""
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import test_publishing as fixtures
import test_setup_safety as setup


class FrameRates(unittest.TestCase):
    scene = fixtures.Publishing.scene
    request = fixtures.Publishing.request
    data = fixtures.Publishing.data

    def setUp(self):
        fixtures.Publishing.setUp(self)
        self.scripts = Path(self.e.DATA) / "effects"
        self.scripts.mkdir()
        self.e.MY_EFFECTS = self.other.MY_EFFECTS = str(self.scripts)
        self.path = "/studio/api/frame-rate"
        self.mobile = "/api/frame-rate"
        self.target = self.request(self.mobile)[1]["devices"][0]["target"]

    def change(self, fps, path=None, scene="main", target=None):
        return self.request(path or self.path, json.dumps(dict(
            target=target or self.target, fps=fps)).encode(), target=scene)

    def test_25_opt_in_round_trips_across_both_views_and_setup(self):
        s, e = self.server, self.e
        initial = self.request(self.path)[1]["devices"][0]
        self.assertEqual(initial["fps"], 20)
        self.assertFalse(initial["timingWarning"])
        self.assertEqual(self.change(25, self.mobile)[0], 200)
        self.assertEqual(self.request(self.path)[1]["devices"][0]["fps"], 25)
        self.assertEqual(self.request("/layout.json")[1]["playbackFps"], 25)
        self.assertNotEqual(e.map_mark(), self.mark)
        self.assertEqual(s.room_fps(), 25)
        group = setup.group(setup.A, setup.C, n=2)
        s.save_setup(self.left, dict(group, addTo="main", revision=e.map_mark()))
        config = json.loads(Path(e.CONFIG_PATH).read_bytes())
        self.assertEqual([e.playback_fps(c) for c in e.controllers_in(config)], [25, 20])
        self.assertNotIn("timingWarning", json.dumps(config))
        self.assertEqual(self.change(20)[0], 200)
        self.assertEqual(self.request(self.mobile)[1]["fps"], 20)
        self.assertEqual(self.change(25)[0], 200)
        self.assertEqual(self.request(self.mobile)[1]["fps"], 25)
        self.assertEqual(self.other.render_fps(), 20)

    def test_new_rates_round_trip_between_views_and_survive_reload(self):
        for rate in (9, 30, 40):
            with self.subTest(rate=rate):
                self.assertEqual(self.change(rate, self.mobile)[0], 200)
                self.assertEqual(self.request(self.path)[1]["devices"][0]["fps"], rate)
                self.assertEqual(self.request("/layout.json")[1]["playbackFps"], rate)
                self.assertEqual(self.server.room_fps({"out": ["other"]}), rate)
                config = json.loads(Path(self.e.CONFIG_PATH).read_bytes())
                self.assertEqual(self.e.controllers_in(config)[0].playback_fps, rate)
                self.assertEqual(self.change(20)[0], 200)
                self.assertEqual(self.request(self.mobile)[1]["fps"], 20)

    def test_warning_reaches_only_the_affected_device_and_clears_after_rate_change(self):
        e = self.e
        self.server.save_setup(self.left, dict(setup.group(setup.A, setup.C, n=2), addTo="main", revision=self.mark))
        self.change(25)
        mark = e.map_mark()
        stats = e.FeedStats(0)
        e.STREAMER.timing = stats.timing
        with patch.object(e.STREAMER, "feeding", return_value=True), patch.object(e.time, "perf_counter") as clock, \
                patch.object(e, "on_all", return_value=({}, [])):
            # 20 completed sends/s is slow only for the controller set to 25.
            for i in range(211):
                clock.return_value = i / 20
                stats.record(0, "sent", 25)
                stats.record(1, "sent", 20)
            studio = self.request("/studio/api/scenes")[1]["scenes"][0]["frameRates"]["devices"]
            mobile = self.request("/api/state")[1]["devices"]
            for rows in (studio, mobile, self.request(self.mobile)[1]["devices"]):
                self.assertEqual([d["timingWarning"] for d in rows], [True, False])
                self.assertEqual([d["fps"] for d in rows], [25, 20])
            self.assertEqual(e.map_mark(), mark)
            self.assertEqual(e.render_fps(), 25)
            with patch.object(e, "install_design", side_effect=PermissionError):
                self.assertEqual(self.change(15)[0], 500)
            self.assertTrue(self.request(self.mobile)[1]["devices"][0]["timingWarning"])
            self.assertFalse(self.change(20)[1]["devices"][0]["timingWarning"])
            self.assertFalse(self.change(25)[1]["devices"][0]["timingWarning"])

    def test_rate_change_cannot_clear_a_socket_failure_before_a_successful_send(self):
        e = self.e
        stats = e.FeedStats(0, e.STREAMER.timing)
        with patch.object(e.STREAMER, "feeding", return_value=True), patch.object(e.time, "perf_counter") as clock, \
                patch.object(e, "on_all", return_value=({}, [])):
            for i in range(45):
                clock.return_value = i / 20
                stats.record(0, "error", 20)
            self.assertIn("send frames", self.change(15)[1]["devices"][0]["streamError"])
            # A mode renewal suspends sends briefly. It cannot confirm recovery.
            stats.record(0, "skipped")
            self.assertIn("send frames", self.request(self.mobile)[1]["devices"][0]["streamError"])
            stats.record(0, "error", 15)
            self.assertIn("send frames", self.request("/api/state")[1]["devices"][0]["streamError"])
            stats.record(0, "sent", 15)
            self.assertFalse(self.request(self.mobile)[1]["devices"][0]["streamError"])

    def test_refused_leader_does_not_hide_healthy_member_in_mobile_view(self):
        e = self.e
        self.server.save_setup(self.left, dict(setup.group(setup.A, setup.C, n=2), addTo="main", revision=self.mark))
        lead, other = e.CONTROLLERS
        e.STREAMER.current = self.uid
        with patch.object(e.STREAMER, "feeding", return_value=True), \
                patch.object(lead, "go_live", side_effect=e.ControllerError("refused")), \
                patch.object(lead, "status", return_value=dict(mode={"mode": "off"}, movies=[], brightness={"value": 62})), \
                patch.object(other, "status", return_value=dict(mode={"mode": "rt"}, movies=[])):
            with self.assertRaises(e.ControllerError):
                e.STREAMER._join(lead, initial=True)
            data = self.request("/api/state")[1]
            self.assertEqual(data["current"], self.uid)
            self.assertTrue(data["on"])
            self.assertEqual(data["brightness"], 62)
            self.assertIn("start live mode", data["devices"][0]["streamError"])
            self.assertFalse(data["devices"][1]["streamError"])

    def test_session_renewal_cannot_reclaim_a_movie_after_a_failed_mode_request(self):
        e = self.e
        lead = e.CONTROLLERS[0]

        def tick():
            turns = iter((True, False))
            with patch.dict(e.SCENE, alive=True), patch.object(e.time, "sleep", side_effect=lambda s: e.SCENE.update(alive=next(turns))):
                e.health()

        with patch.object(e.STREAMER, "feeding", return_value=True), patch.object(lead, "ready", return_value=True), \
                patch.object(lead, "mode", return_value="movie") as mode, patch.object(lead, "go_live") as live:
            live.side_effect = e.ControllerError("refused")
            e.STREAMER._renew(lead, e.STREAMER.stop_flag)
            self.assertIn("restore live mode", self.request(self.mobile)[1]["devices"][0]["streamError"])
            live.side_effect = None
            tick()
            live.assert_called_once()
            mode.return_value = "rt"
            tick()
            self.assertEqual(live.call_count, 2)
            self.assertFalse(self.request(self.mobile)[1]["devices"][0]["streamError"])

    def test_group_settings_follow_the_device_and_survive_refresh(self):
        s, e = self.server, self.e
        group = setup.group(setup.A, setup.C, n=2)
        s.save_setup(self.left, dict(group, addTo="main", revision=self.mark))
        mark = e.map_mark()
        rows = self.request("/studio/api/scenes")[1]["scenes"][0]["frameRates"]["devices"]
        self.assertEqual([row["fps"] for row in rows], [20, 20])
        self.assertEqual(rows[0]["target"], self.target)
        self.assertEqual(self.change(15)[0], 200)
        self.assertEqual(e.map_mark(), mark)  # the shared recording still has a 20 fps member
        self.assertEqual(self.change(12, self.mobile, target=rows[1]["target"])[0], 200)
        self.assertNotEqual(e.map_mark(), mark)
        self.assertEqual(self.request("/layout.json")[1]["playbackFps"], 15)
        config = json.loads(Path(e.CONFIG_PATH).read_bytes())
        self.assertEqual([e.playback_fps(c) for c in e.controllers_in(config)], [15, 12])
        self.assertNotIn("playbackFps", json.loads(Path(e.LAYOUT).read_bytes()))
        s.save_setup(self.left, group)
        self.assertEqual([row["fps"] for row in self.request(self.path)[1]["devices"]], [15, 12])
        with patch.object(e, "on_all", return_value=({}, [])):
            devices = self.request("/api/state")[1]["devices"]
        self.assertEqual([(d["target"], d["fps"]) for d in devices], [(self.target, 15), (rows[1]["target"], 12)])
        self.assertEqual(self.other.render_fps(), 20)

    def test_wrong_scene_stale_target_bad_rate_and_failed_write(self):
        for scene in (None, "missing", "other"):
            self.assertEqual(self.change(15, scene=scene)[0], 409)
        self.assertEqual(self.change(15, target="obsolete")[0], 409)
        for invalid in (True, 8, 9.0, 10, 20.0, "12", 25.0, "25", 24, 26, "30", 40.0, 41, None):
            self.assertEqual(self.change(invalid)[0], 400)
        with patch.object(self.e, "install_design", side_effect=PermissionError):
            self.assertEqual(self.change(15, self.mobile)[0], 500)
        self.assertEqual(self.e.map_mark(), self.mark)
        self.assertEqual(self.e.render_fps(), 20)
        self.assertNotIn("playbackFps", self.e.CONFIG["controllers"][0])

    def test_other_brands_do_not_offer_or_accept_the_setting(self):
        c = self.e.CONTROLLERS[0]
        for kind in ("hue", "govee"):
            c.kind = kind
            self.assertIsNone(self.e.render_fps())
            self.assertEqual(self.request(self.mobile)[1]["devices"], [])
            self.assertEqual(self.change(12, target=self.e.member_key(c))[0], 409)

    def test_rate_only_redraw_keeps_choices_and_exact_duration(self):
        e = self.e
        (self.scripts / "Test.js").write_text("// monochrome")
        choices = [dict(type="slider", paramName="speed", defaultValue=7)]
        bundle = self.data(settings=choices)
        e.publish_bundle(bundle, self.mark, None, True)
        path = self.output.with_suffix(".json")
        old = json.loads(path.read_bytes())
        self.assertEqual(old.pop("liveFps"), 20)
        path.write_text(json.dumps(old))               # simulate pre-BETA7 library metadata
        status = self.request("/studio/api/remote/status")[1][0]
        self.assertEqual(status["state"], "changed")
        self.assertEqual(status["settings"], choices)
        self.assertNotIn("edited", status)
        self.assertAlmostEqual(status["liveSeconds"], 1 / 12)
        pending = self.request("/api/redraw")[1]["effects"][0]
        self.assertTrue(pending["old"])
        self.assertEqual(pending["generation"], status["generation"])
        change = self.change(15)[1]
        self.assertEqual(self.request("/api/publish", bundle, mark=self.mark)[0], 409)
        self.assertEqual(self.request("/api/publish", bundle, mark=change["map"])[0], 200)
        self.assertEqual(json.loads(path.read_bytes())["liveFps"], 15)
        self.assertFalse(self.request("/api/redraw")[1]["effects"][0]["old"])
        self.assertEqual(e.studio_publish_status()[0]["state"], "ok")
        self.assertAlmostEqual(e.studio_publish_status()[0]["liveSeconds"], 1 / 12)
        (self.scripts / "Test.js").write_text("// a different script")
        self.assertNotIn("liveSeconds", e.studio_publish_status()[0])

    def test_stale_phone_script_leaves_studio_free_to_redraw(self):
        self.e.publish_bundle(self.data(), self.mark, None, True)
        (self.scripts / "Test.js").write_text("// revised")
        mark = self.change(15)[1]["map"]
        phone = json.dumps(dict(id=self.uid, by="phone")).encode()
        self.assertTrue(self.request("/api/redraw", phone, mark=mark)[1]["ok"])
        self.assertEqual(self.request("/api/publish", self.data(), mark=mark, by="late")[0], 409)
        self.assertFalse(self.request("/api/redraw")[1]["effects"][0]["skip"])
        self.assertEqual(self.request("/api/publish", self.data(), mark=mark, by="phone")[0], 400)
        self.assertTrue(self.request("/api/redraw")[1]["effects"][0]["skip"])
        status = self.request("/studio/api/remote/status")[1][0]
        claim = json.dumps(dict(id=self.uid, by="desktop", generation=status["generation"])).encode()
        self.assertTrue(self.request("/studio/api/remote/claim", claim, mark=mark)[1]["ok"])
        self.assertEqual(self.request("/studio/api/remote/publish", self.data(script="// revised"),
                                      mark=mark, by="desktop")[0], 200)
        self.assertFalse(self.request("/api/redraw")[1]["effects"][0]["skip"])

    def test_studio_redraw_of_a_phone_copy_keeps_identity_and_needs_a_claim(self):
        uid = "AABBCCDD"
        data = self.data(settings=[dict(type="slider", paramName="brightness", defaultValue=6)])
        size = int.from_bytes(data[:4], "big")
        about = dict(json.loads(data[4:4 + size]), id=uid, name="Phone copy")
        def pack(**changes):
            head = json.dumps(dict(about, **changes)).encode()
            return len(head).to_bytes(4, "big") + head + data[4 + size:]
        self.assertEqual(self.request("/api/publish", pack(), mark=self.mark)[0], 200)
        mark = self.change(15)[1]["map"]
        status = self.request("/studio/api/remote/status")[1][0]
        self.assertTrue(status["mobile"])
        self.assertEqual(status["id"], uid)
        url = "/studio/api/remote/copy"
        self.assertEqual(self.request(url + "/" + uid, mark=mark)[1]["script"], about["script"])
        self.assertEqual(self.request(url, pack(), mark=mark)[0], 409)
        claim = json.dumps(dict(id=uid, by="studio", generation=status["generation"])).encode()
        self.assertTrue(self.request("/studio/api/remote/claim", claim, mark=mark)[1]["ok"])
        self.assertEqual(self.request(url, pack(script="// stale"), mark=mark, by="studio")[0], 409)
        self.assertEqual(self.request(url, pack(settings=[]), mark=mark, by="studio")[0], 200)
        self.assertEqual(self.request("/api/design/" + uid)[1]["settings"], about["settings"])
        self.assertFalse(self.request("/studio/api/remote/status")[1])
        self.assertFalse(list(self.scripts.iterdir()))

    def test_phone_copy_of_nested_effect_is_rerendered_once(self):
        uid = "ABCD1234"
        script = 'var composition = {"layers":[{"type":"effect","src":"// old"}]};'
        data = self.data(script=script)
        size = int.from_bytes(data[:4], "big")
        header = json.dumps(dict(json.loads(data[4:4 + size]), id=uid, name="Phone copy")).encode()
        packed = len(header).to_bytes(4, "big") + header + data[4 + size:]
        self.e.publish_bundle(packed, self.mark, None, False)
        path = Path(self.e.LIBRARY, uid + ".json")
        old = json.loads(path.read_bytes())
        old.pop("outlineRenderer")
        path.write_text(json.dumps(old))
        self.assertTrue(self.request("/api/redraw")[1]["effects"][0]["old"])
        self.assertTrue(self.e.studio_publish_status()[0]["mobile"])
        self.e.publish_bundle(packed, self.mark, None, False)
        self.assertFalse(self.request("/api/redraw")[1]["effects"][0]["old"])
        self.assertEqual(self.e.studio_publish_status(), [])

    def test_whole_scene_redraw_uses_highest_included_rate(self):
        script = 'var composition = {"room":true};'
        (self.scripts / "Test.js").write_text(script)
        room = self.server.scene_mark()
        self.e.publish_bundle(self.data(script=script), self.mark, room, True)
        self.assertEqual(self.server.room_fps(), 20)
        self.assertTrue(self.request("/api/redraw")[1]["effects"][0]["room"])
        mark = self.change(12)[1]["map"]
        self.assertEqual(self.server.room_fps(), 20)
        self.assertAlmostEqual(self.request("/api/design/" + self.uid)[1]["liveSeconds"], 1 / 12)
        self.assertAlmostEqual(self.request("/studio/api/remote/status")[1][0]["liveSeconds"], 1 / 12)
        self.server.write_json(self.server.BUILDER, {"out": ["other"]})
        self.assertEqual(self.server.room_fps(), 12)
        self.assertNotEqual(room, self.server.scene_mark())
        self.assertEqual(self.e.studio_publish_status()[0]["state"], "changed")
        with self.assertRaises(self.e.MapChanged):
            self.e.publish_bundle(self.data(script=script), mark, room, True)


if __name__ == "__main__":
    unittest.main()
