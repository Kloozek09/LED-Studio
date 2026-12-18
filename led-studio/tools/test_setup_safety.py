"""Controller ownership, saved maps and exclusion safety. No live network, threads or install data."""

import copy
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch


STUDIO = Path(__file__).resolve().parents[1]
A, B, C = "127.0.0.2", "127.0.0.3", "127.0.0.4"


def group(*ips, n=600):
    devices = [dict(ip=ip, name="String " + str(i), bytes=3, leds=n, offset=i * n) for i, ip in enumerate(ips)]
    return dict(controllers=copy.deepcopy(devices), layout=dict(
        devices=devices, ledCount=n * len(ips), strings=[[i * n, n] for i in range(len(ips))],
        coords=[p for i in range(len(ips)) for p in [float(i), 0.5, 0] * n]))


class SetupSafety(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        spec = importlib.util.spec_from_file_location("test_server", STUDIO / "server.py")
        server = self.server = importlib.util.module_from_spec(spec)
        loader = patch.object(sys, "path", [str(STUDIO), *sys.path])
        loader.start()
        self.addCleanup(loader.stop)
        with patch.object(sys, "argv", ["test", "--data", str(root), "--config", str(root / "config.json"),
                                        "--layout", str(root / "layout.json")]):
            spec.loader.exec_module(server)
        server.log = Mock()
        self.left = self.scene("main")
        self.right = self.scene("other")
        self.e = self.left["engine"]

    def scene(self, name):
        s = dict(id=name, name=name)
        self.server.load_engine(s, start=False)
        self.server.SCENES.append(s)
        self.addCleanup(s["engine"].POOL.shutdown)
        return s

    def test_duplicate_scene_or_missing_member_does_not_touch_owners(self):
        save = self.server.save_setup
        save(self.left, group(A))
        save(self.right, group(B))
        self.right["engine"].edit_exclusions(dict(action="exclude", owner="test-owner", first=2, last=9,
                                                  target=self.right["engine"].exclusion_devices()[0]["target"]))
        files = [Path(s["engine"].CONFIG_PATH) for s in self.server.SCENES]
        files += [Path(s["engine"].LAYOUT) for s in self.server.SCENES]
        before = [f.read_bytes() for f in files]
        with self.assertRaisesRegex(ValueError, "different scenes"):
            save(self.left, dict(group(A, B), name="Wrong"))
        self.assertEqual(before, [f.read_bytes() for f in files])
        self.assertEqual([s["name"] for s in self.server.SCENES], ["main", "other"])
        self.assertEqual(self.right["engine"].CONTROLLERS[0].excluded, ((2, 9),))
        with self.assertRaisesRegex(ValueError, "scene changed"):
            save(self.left, dict(group(A, C), addTo="main", revision="stale"))
        save(self.left, dict(group(A, C), addTo="main", revision=self.e.map_mark()))
        with self.assertRaisesRegex(ValueError, "complete group"):
            save(self.left, dict(group(A), name="Wrong"))
        self.assertEqual([c.ip for c in self.e.CONTROLLERS], [A, C])
        self.assertEqual(self.left["name"], "main")

    def test_same_hardware_cannot_be_added_under_new_address(self):
        first, second = group(A), group(B)
        first["controllers"][0]["hardware"] = second["controllers"][0]["hardware"] = self.e.twinkly_identity("a")
        self.server.save_setup(self.left, first)
        with self.assertRaisesRegex(ValueError, "another address"):
            self.server.save_setup(self.right, second)
        self.assertFalse(self.right["engine"].CONTROLLERS)

    def test_failed_layout_write_rolls_back_config(self):
        e = self.e
        self.server.save_setup(self.left, group(A))
        config, layout = Path(e.CONFIG_PATH), Path(e.LAYOUT)
        before = config.read_bytes(), layout.read_bytes()
        write = e.swap_in

        def fail(path, dest):
            if dest == e.LAYOUT:
                raise OSError("simulated layout error")
            write(path, dest)

        with patch.object(e, "swap_in", fail), self.assertRaises(OSError):
            self.server.save_setup(self.left, dict(group(A, B), name="Wrong"))
        self.assertEqual(self.left["name"], "main")
        self.assertEqual(before, (config.read_bytes(), layout.read_bytes()))
        self.assertEqual([c.ip for c in e.CONTROLLERS], [A])

    def test_twinkle_sources_and_missing_leader(self):
        e = self.e
        e.setup_controller = Mock()
        c = e.setup_controller.return_value
        c.kind, c.hardware, c.uid = "twinkly", "", ""
        group_info = dict(uid="test", leader=True, size=600)
        e.setup_describe = Mock(return_value=dict(name="Light", leds=600, gen1=False, bytes=3, product="test",
                                                  rtVersion=3, frameRate=12, movieCapacity=0, group=group_info))
        coords = [dict(x=i / 600, y=1) for i in range(600)]
        for source, synth, label in (("2d", False, "2d"), ("3D", False, "3d"), ("linear", False, "linear"),
                                     ("3d", True, "synthesized"), ("unknown", False, "unverified")):
            c.call.side_effect = [dict(source=source, synthesized=synth, coordinates=coords), {}]
            output = e.setup_read([A])
            self.assertEqual(output["report"][0]["mapKind"], label)
            self.assertFalse(output["report"][0]["placeholder"])
            self.assertEqual(len(output["layout"]["coords"]), 1800)
        for leader, size in ((False, 600), (True, 1200)):
            group_info.update(leader=leader, size=size)
            c.call.side_effect = [dict(source="2d", coordinates=coords), {}]
            with self.assertRaisesRegex(e.StudioError, "incomplete"):
                e.setup_read([A])

    def test_saved_and_original_maps_reordered_by_identity(self):
        e = self.e
        e.setup_save(group(A, B))
        original = e.map_now()
        e.map_save(dict(coords=[-0.9, 0, 0] * 600 + [0.9, 1, 0] * 600), tuple(e.CONTROLLERS))
        reverse = group(B, A)
        reverse["layout"]["devices"][0]["name"] = "New name"
        e.setup_save(reverse)
        e.map_use({"from": "studio"})
        current = e.map_now()
        self.assertEqual(current["coords"], [0.9, 1, 0] * 600 + [-0.9, 0, 0] * 600)
        self.assertEqual(current["devices"][0]["name"], "New name")
        e.studio_save_layout(None)
        restored = e.map_now()
        self.assertEqual(restored["coords"], original["coords"][1800:] + original["coords"][:1800])
        self.assertEqual(restored["devices"], current["devices"])
        # Neither duplicate identities nor incomplete legacy backups are safe.
        original["devices"][0]["member"] = original["devices"][1]["member"]
        self.assertFalse(e.map_fits(original, restored))
        for d in original["devices"]:
            d.pop("member")
        self.assertTrue(e.map_fits(original, restored))
        original["devices"][0].pop("ip")
        self.assertFalse(e.map_fits(original, restored))

    def test_member_key_survives_learning_and_following_a_device(self):
        e = self.e
        e.setup_save(group(A))
        c = e.CONTROLLERS[0]
        key = e.member_key(c)
        with patch.object(e, "device_uid", return_value="fixture"):
            e.learn_uid(c)
        with patch.object(e, "look_for", return_value=C):
            self.assertTrue(e.follow(c))
        self.assertEqual(e.map_now()["devices"][0]["member"], key)
        self.assertEqual(e.member_key(e.controllers_in(json.loads(Path(e.CONFIG_PATH).read_text()))[0]), key)
        changed = e.make_controller(dict(e.CONFIG["controllers"][0], bytes=4))
        self.assertNotEqual(e.member_key(changed), key)

    def test_previous_depth_noise_does_not_shrink_map(self):
        for depth, width in ((0, 2), (1e-5, 2), (1e-4, 2), (0.05, 0.1)):
            layout = dict(coords=[-1, 0, 0, 1, 1, depth])
            self.e.map_fit_device(layout, 0, [-1, 0, 0, 1, 1, 1], 1)
            self.assertAlmostEqual(layout["coords"][3] - layout["coords"][0], width)

    def test_masked_shutdown_only_resumes_the_same_setup_once(self):
        e = self.e
        e.setup_save(group(A))
        lead = e.CONTROLLERS[0]
        e.set_excluded(lead, ((2, 3),))
        e.remember(playing=True, library="ABCDEF01")
        Path(e.LIBRARY, "ABCDEF01.bin").write_bytes(bytes(1800))
        lead.ready, lead.mode, lead.set_mode = Mock(return_value=True), Mock(return_value="rt"), Mock()
        with patch.object(e.STREAMER, "alive", return_value=True), patch.object(
                e.STREAMER, "stop", side_effect=lambda **kwargs: lead.end_live()):
            e.shutdown()
        lead.set_mode.assert_called_once_with("off")
        saved = e.recall()["resumeMasked"]
        lead.mode.return_value = "off"
        e.SCENE["alive"] = True
        e.STREAMER = e.Streamer()
        e.STREAMER.play = Mock()
        with patch.object(e.time, "sleep"):
            e.resume()
            e.resume()
            e.remember(resumeMasked=saved)
            e.set_excluded(lead, ((3, 4),))
            e.resume()
            e.set_excluded(lead, ((2, 3),))
            e.remember(resumeMasked=saved, playing=False)
            e.resume()
        e.STREAMER.play.assert_called_once_with("ABCDEF01")

    def test_camera_stop_requires_original_owner_and_target(self):
        e = self.e
        e.setup_save(group(A, B))
        c, other = e.CONTROLLERS
        target = e.map_about()["devices"][0]["target"]
        e.MAPPING.update(thread=Mock(is_alive=lambda: True), controllers=(c,), target=target, owner="original")
        for device in e.exclusion_devices():
            with self.assertRaisesRegex(e.StudioError, "Finish camera"):
                e.edit_exclusions(dict(action="exclude", first=1, last=1, target=device["target"], owner="selection"))
        other.ip = C
        with self.assertRaises(e.StudioError):
            e.map_selected(target)
        h = object.__new__(e.Handler)
        h.path = "/api/map/flash"
        h.headers = {"X-Scene": "main", "X-Map-Target": target}
        h._send = Mock()
        for session, expected in (("different", 400), ("original", 200)):
            h._upload = lambda size: json.dumps(dict(stop=True, session=session)).encode()
            h.do_POST()
            self.assertEqual(h._send.call_args.args[0], expected)
            self.assertEqual(e.MAPPING["stop"].is_set(), expected == 200)

    def test_govee_setup_methods_mask_other_sections_and_reject_invalid_targets(self):
        e = self.e
        strip = e.make_controller(dict(ip=A, name="Strip", kind="govee", leds=10, frame=3, excluded=[[2, 2]]))
        e.CONTROLLERS = [strip]
        e.govee = Mock(wraps=e.govee, MOST=e.govee.MOST)
        e.govee.command = Mock()
        e.govee.live = Mock()
        e.govee.how_set.return_value = {"on": True}
        e.govee.live_state.return_value = True
        e.STEPPING["watch"] = Mock()
        with patch.object(e.time, "sleep"):
            for method in ("live", "list", "mask"):
                args = dict(ip=A, sections=3, how=method, k=0)
                e.govee.command.reset_mock()
                with self.assertRaisesRegex(e.StudioError, "excluded"):
                    e.setup_govee_step(dict(args, k=1))
                with self.assertRaisesRegex(e.StudioError, "section layout"):
                    e.setup_govee_step(dict(args, sections=4))
                with patch.dict(e.SCENE, used_by=lambda ip: "Other"), self.assertRaisesRegex(e.StudioError, "owns"):
                    e.setup_govee_step(args)
                e.govee.command.assert_not_called()
                e.setup_govee_step(args)
                if method == "live":
                    self.assertEqual(e.govee.frame.call_args.args[0], bytes([255] * 3 + [0] * 5 + [60]))
                    e.setup_govee_step(dict(ip=A, done=True))
                else:
                    packets = e.govee.command.call_args.args[2]
                    self.assertEqual(e.govee.app_read(packets),
                                     [((0, 0, 0), [1]), ((0, 0, 60), [2]), ((255, 255, 255), [0])])


if __name__ == "__main__":
    unittest.main()
