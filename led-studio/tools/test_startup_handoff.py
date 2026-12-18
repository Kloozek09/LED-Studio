"""Exercise delayed crash recovery with simulated Hue and Govee hardware."""
import time
import unittest
from unittest.mock import Mock, call

import test_setup_safety as fixture


class StartupHandoff(unittest.TestCase):
    scene = fixture.SetupSafety.scene

    def setUp(self):
        fixture.SetupSafety.setUp(self)
        e = self.e
        e.time = Mock(wraps=time, sleep=Mock())
        e.govee = Mock(how_set=Mock(return_value={"on": False}))
        e.hue = Mock(release=Mock(return_value=[]))
        self.strip = e.GoveeLight("Strip", fixture.A, 2)
        self.area = e.HueArea("Area", fixture.B + "#test", 2)
        self.area._bridge = Mock()
        self.area._bridge.return_value.light_states.return_value = {"lamp": {"on": True}}
        self.first = e.GoveeLight("Other", fixture.C, 2)
        e.CONTROLLERS = [self.first, self.strip, self.area]

        # Run just the startup worker. No timers, network probes or delays.
        tasks = {}
        e.threading = Mock(Thread=lambda target, daemon: Mock(start=lambda: tasks.update({target.__name__: target})))
        e.tidy_renamed = e.tidy_deleted = e.adopt_marks = e.resume = Mock()
        e.start()
        self.carry_on = tasks["carry_on"]

    def test_fresh_streams_keep_control_and_their_recovery_records(self):
        # A play request reaches later devices while the first one is still recovering.
        def start_show():
            self.strip.go_live()
            self.area.go_live()

        self.first.put_back_after_a_crash = start_show
        self.carry_on()
        self.assertEqual(self.e.govee.command.call_args_list, [call(fixture.A, "turn", {"value": 1})])
        self.e.govee.live.assert_called_once_with(fixture.A, True)
        self.e.hue.release.assert_not_called()
        self.assertTrue(self.strip._kept_off())
        self.assertEqual(self.area._read_kept(), {"lamp": {"on": True}})

    def test_idle_devices_still_recover_under_their_own_lock(self):
        self.strip._keep_off(True)
        self.area._write_kept({"lamp": {"on": False}})
        locked = []
        self.e.govee.live.side_effect = lambda *_: locked.append(self.strip.lock.locked())
        self.e.hue.release.side_effect = lambda *_: locked.append(self.area.lock.locked()) or []
        self.carry_on()
        self.assertEqual(locked, [True, True])
        self.e.govee.command.assert_called_once_with(fixture.A, "turn", {"value": 0})
        self.e.hue.release.assert_called_once()
        self.assertFalse(self.strip._kept_off())
        self.assertIsNone(self.area._read_kept())

    def test_takeover_and_replacement_cancel_pending_cleanup(self):
        for c in (self.strip, self.area):
            c.put_back_after_a_crash = Mock()
            c.released = True
        self.carry_on()
        for c in (self.strip, self.area):
            c.released = False
        self.first.put_back_after_a_crash = lambda: setattr(self.e, "CONTROLLERS", [])
        self.carry_on()
        self.strip.put_back_after_a_crash.assert_not_called()
        self.area.put_back_after_a_crash.assert_not_called()


if __name__ == "__main__":
    unittest.main()
