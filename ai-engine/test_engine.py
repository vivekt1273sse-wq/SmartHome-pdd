import unittest
from datetime import datetime, timedelta, timezone
from engine import evaluate_home_state


class TestAiAutomationEngine(unittest.TestCase):
    def test_auto_off_light_in_unoccupied_room(self):
        now = datetime(2026, 12, 12, 14, 0, tzinfo=timezone.utc)
        old = (now - timedelta(minutes=30)).isoformat()
        result = evaluate_home_state({
            "current_time": now.isoformat(),
            "profile": {"inactivity_light_off_mins": 20, "preferred_temp_c": 23},
            "rooms": [{"id": "r1", "name": "Kitchen", "occupancy": False}],
            "devices": [{
                "id": "d1",
                "room_id": "r1",
                "name": "Kitchen Light",
                "type": "light",
                "is_on": True,
                "last_active_at": old,
                "properties": {"brightness": 80},
            }],
            "rules": [],
        })
        self.assertEqual(len(result["actions"]), 1)
        self.assertEqual(result["actions"][0]["device_id"], "d1")
        self.assertFalse(result["actions"][0]["patch"]["is_on"])

    def test_scheduled_night_rule_locks_doors_and_turns_off_lights(self):
        now = datetime(2026, 12, 12, 23, 0, tzinfo=timezone.utc)  # Saturday 23:00
        result = evaluate_home_state({
            "current_time": now.isoformat(),
            "profile": {"inactivity_light_off_mins": 20},
            "rooms": [{"id": "r1", "name": "Hall", "occupancy": True}],
            "devices": [
                {
                    "id": "d_light",
                    "room_id": "r1",
                    "name": "Hall Light",
                    "type": "light",
                    "is_on": True,
                    "last_active_at": now.isoformat(),
                    "properties": {"brightness": 90},
                },
                {
                    "id": "d_door",
                    "room_id": "r1",
                    "name": "Front Door",
                    "type": "door",
                    "is_on": True,
                    "last_active_at": now.isoformat(),
                    "properties": {"locked": False, "isOpen": False},
                },
            ],
            "rules": [{
                "id": "rule1",
                "name": "Night Security",
                "enabled": True,
                "trigger_type": "schedule",
                "schedule_time": "23:00",
                "days_of_week": ["Sat"],
                "condition_json": {"rooms": ["Hall"]},
                "action_json": {"lockDoors": True, "turnOffTypes": ["light"]},
            }],
        })
        ids = {a["device_id"]: a for a in result["actions"]}
        self.assertIn("d_light", ids)
        self.assertFalse(ids["d_light"]["patch"]["is_on"])
        self.assertIn("d_door", ids)
        self.assertTrue(ids["d_door"]["patch"]["properties"]["locked"])


if __name__ == "__main__":
    unittest.main()
