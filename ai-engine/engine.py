"""SmartHome AI Automation Engine.

Evaluates virtual device telemetry, room occupancy, user preferences, and
time/schedule rules to generate intelligent automation actions and
actionable energy-saving suggestions.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any


DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def _parse_iso(ts: str | None, fallback: datetime) -> datetime:
    if not ts:
        return fallback
    try:
        cleaned = ts.replace("Z", "+00:00")
        parsed = datetime.fromisoformat(cleaned)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed
    except ValueError:
        return fallback


def _in_quiet_hours(now_hhmm: str, start_hhmm: str, end_hhmm: str) -> bool:
    if start_hhmm <= end_hhmm:
        return start_hhmm <= now_hhmm <= end_hhmm
    return now_hhmm >= start_hhmm or now_hhmm <= end_hhmm


def evaluate_home_state(payload: dict[str, Any]) -> dict[str, Any]:
    """Evaluate SmartHome devices against preferences, occupancy, and rules."""
    now = _parse_iso(payload.get("current_time"), datetime.now(timezone.utc))
    now_hhmm = now.strftime("%H:%M")
    current_day = DAY_NAMES[now.weekday()]

    profile = payload.get("profile") or {}
    rooms = payload.get("rooms") or []
    devices = payload.get("devices") or []
    rules = payload.get("rules") or []

    room_map = {r["id"]: r for r in rooms if "id" in r}
    actions: list[dict[str, Any]] = []
    suggestions: list[dict[str, Any]] = []
    acted_device_ids: set[str] = set()

    rate = float(profile.get("electricity_rate_per_kwh", 7.5))
    currency = profile.get("currency_symbol") or "₹"
    inactivity_limit = float(profile.get("inactivity_light_off_mins", 20))
    preferred_temp = float(profile.get("preferred_temp_c", 23.0))
    quiet_start = profile.get("quiet_hours_start", "23:00")
    quiet_end = profile.get("quiet_hours_end", "06:30")
    is_quiet = _in_quiet_hours(now_hhmm, quiet_start, quiet_end)

    # 1. Preference & Context-Aware AI Actions
    for dev in devices:
        dev_id = dev.get("id")
        if not dev_id:
            continue
        room = room_map.get(dev.get("room_id"), {})
        room_name = room.get("name", "Home")
        dev_type = dev.get("type")
        is_on = bool(dev.get("is_on"))
        props = dev.get("properties") or {}

        last_active = _parse_iso(dev.get("last_active_at"), now)
        inactive_mins = max(0.0, (now - last_active).total_seconds() / 60.0)

        # Away mode locks doors & switches off non-essential appliances
        if profile.get("away_mode"):
            if dev_type == "door" and not props.get("locked", True):
                actions.append({
                    "device_id": dev_id,
                    "device_name": dev.get("name", "Smart Door"),
                    "room_name": room_name,
                    "reason": "Away Mode active — locking smart door automatically.",
                    "patch": {"is_on": True, "properties": {"locked": True, "isOpen": False}},
                })
                acted_device_ids.add(dev_id)
                continue
            if dev_type != "door" and is_on:
                actions.append({
                    "device_id": dev_id,
                    "device_name": dev.get("name", "Device"),
                    "room_name": room_name,
                    "reason": "Away Mode active — powering down appliance to save energy.",
                    "patch": {"is_on": False},
                })
                acted_device_ids.add(dev_id)
                continue

        # Inactivity light auto-off
        if (
            dev_type == "light"
            and is_on
            and room
            and not room.get("occupancy", False)
            and inactive_mins >= inactivity_limit
        ):
            actions.append({
                "device_id": dev_id,
                "device_name": dev.get("name", "Light"),
                "room_name": room_name,
                "reason": (
                    f"AI detected {room_name} unoccupied for {int(round(inactive_mins))}m "
                    f"(threshold {int(inactivity_limit)}m) — switching off light."
                ),
                "patch": {"is_on": False},
            })
            acted_device_ids.add(dev_id)
            continue

        # Quiet hours adaptive dimming for occupied bedroom lights
        if (
            dev_type == "light"
            and is_on
            and is_quiet
            and room_name.lower() == "bedroom"
            and int(props.get("brightness", 80)) > 35
        ):
            actions.append({
                "device_id": dev_id,
                "device_name": dev.get("name", "Bedroom Light"),
                "room_name": room_name,
                "reason": f"Quiet hours ({quiet_start}–{quiet_end}) — dimming Bedroom light to 30%.",
                "patch": {"properties": {"brightness": 30, "colorTemp": 2700}},
            })
            acted_device_ids.add(dev_id)
            continue

        # Eco mode AC optimization
        if dev_type == "ac" and is_on:
            target_temp = float(props.get("targetTemp", 23))
            if profile.get("eco_mode") and (target_temp < 24.5 or props.get("mode") != "eco"):
                actions.append({
                    "device_id": dev_id,
                    "device_name": dev.get("name", "AC"),
                    "room_name": room_name,
                    "reason": "Eco Mode active — optimizing AC to 25°C Eco profile.",
                    "patch": {"properties": {"targetTemp": 25, "mode": "eco"}},
                })
                acted_device_ids.add(dev_id)
            elif target_temp < preferred_temp - 1.5:
                est_kwh = 32.0
                suggestions.append({
                    "id": f"sug_ac_temp_{dev_id}",
                    "title": f"Raise {dev.get('name')} by 2°C",
                    "detail": (
                        f"Currently set to {int(target_temp)}°C vs preference {int(preferred_temp)}°C. "
                        f"Raising setpoint saves ~{est_kwh:.1f} kWh/mo (~{currency}{est_kwh * rate:.2f}/mo)."
                    ),
                    "estimated_monthly_savings_kwh": est_kwh,
                })

        # Unoccupied TV standby optimization
        if dev_type == "tv" and is_on and room and not room.get("occupancy", False) and inactive_mins >= 15:
            actions.append({
                "device_id": dev_id,
                "device_name": dev.get("name", "Smart TV"),
                "room_name": room_name,
                "reason": f"No occupancy in {room_name} for {int(round(inactive_mins))}m — turning off Smart TV.",
                "patch": {"is_on": False},
            })
            acted_device_ids.add(dev_id)

    # 2. Time & Schedule Rules
    for rule in rules:
        if not rule.get("enabled", True):
            continue
        if rule.get("trigger_type") != "schedule":
            continue
        sched_time = rule.get("schedule_time")
        days = rule.get("days_of_week") or DAY_NAMES
        if not sched_time or current_day not in days or sched_time != now_hhmm:
            continue

        cond = rule.get("condition_json") or {}
        act_cfg = rule.get("action_json") or {}
        target_rooms = cond.get("rooms") or ([cond["room"]] if cond.get("room") else None)

        for dev in devices:
            dev_id = dev.get("id")
            if not dev_id or dev_id in acted_device_ids:
                continue
            r_name = room_map.get(dev.get("room_id"), {}).get("name")
            if target_rooms and r_name not in target_rooms:
                continue

            if act_cfg.get("lockDoors") and dev.get("type") == "door":
                actions.append({
                    "device_id": dev_id,
                    "device_name": dev.get("name"),
                    "room_name": r_name,
                    "rule_id": rule.get("id"),
                    "reason": f"Scheduled rule '{rule.get('name')}' triggered at {now_hhmm}.",
                    "patch": {"is_on": True, "properties": {"locked": True, "isOpen": False}},
                })
                acted_device_ids.add(dev_id)
            elif dev.get("type") in (act_cfg.get("turnOffTypes") or []) and dev.get("is_on"):
                actions.append({
                    "device_id": dev_id,
                    "device_name": dev.get("name"),
                    "room_name": r_name,
                    "rule_id": rule.get("id"),
                    "reason": f"Scheduled rule '{rule.get('name')}' triggered at {now_hhmm}.",
                    "patch": {"is_on": False},
                })
                acted_device_ids.add(dev_id)
            elif cond.get("deviceType") == dev.get("type") and "is_on" in act_cfg:
                actions.append({
                    "device_id": dev_id,
                    "device_name": dev.get("name"),
                    "room_name": r_name,
                    "rule_id": rule.get("id"),
                    "reason": f"Scheduled rule '{rule.get('name')}' triggered at {now_hhmm}.",
                    "patch": {
                        "is_on": bool(act_cfg["is_on"]),
                        **({"properties": act_cfg["properties"]} if act_cfg.get("properties") else {}),
                    },
                })
                acted_device_ids.add(dev_id)

    # 3. Energy-Saving Recommendations
    active_lights = [d for d in devices if d.get("type") == "light" and d.get("is_on")]
    if len(active_lights) >= 3:
        est = round(len(active_lights) * 3.8, 1)
        suggestions.append({
            "id": "sug_multi_lights",
            "title": "Dim Active Lights by 20%",
            "detail": (
                f"{len(active_lights)} lights are active simultaneously. "
                f"Trimming brightness from 85% to 65% saves ~{est} kWh/mo (~{currency}{est * rate:.2f}/mo)."
            ),
            "estimated_monthly_savings_kwh": est,
        })

    active_ac_and_fan = [
        r for r in rooms
        if any(d.get("room_id") == r["id"] and d.get("type") == "ac" and d.get("is_on") for d in devices)
    ]
    if active_ac_and_fan and not profile.get("eco_mode"):
        est = 26.5
        suggestions.append({
            "id": "sug_eco_mode",
            "title": "Activate Smart Eco Cooling Profile",
            "detail": (
                f"Pair ceiling fan circulation with AC at 25°C Eco mode to maintain comfort "
                f"while saving ~{est} kWh/mo (~{currency}{est * rate:.2f}/mo)."
            ),
            "estimated_monthly_savings_kwh": est,
        })

    if not suggestions:
        suggestions.append({
            "id": "sug_optimal",
            "title": "Home Energy Profile Optimal",
            "detail": "AI Autopilot is keeping idle devices off and HVAC aligned with your comfort curve.",
            "estimated_monthly_savings_kwh": 12.0,
        })

    return {
        "evaluated_at": now.isoformat(),
        "actions": actions,
        "suggestions": suggestions,
    }
