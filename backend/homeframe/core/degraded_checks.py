"""The statuses worked out from the current config on every read (core/dependency_status.py).

Each check is cheap (no network): it reads the stores and says what a missing
or misconfigured dependency means for a feature, so the admin never has to
guess why something is empty. Feature keys are the registry's feature ids
(features/registry.yaml) under `feature.`; a check returns None when the
feature is not in use, so a house without cameras is not told its camera
popups need MQTT.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from homeframe.core.dependency_status import DependencyStatus, status, word

if TYPE_CHECKING:  # pragma: no cover
    from homeframe.core.context import AppContext

MQTT_FIX = "Connect your MQTT broker in Connections (the one Frigate publishes to)."
# Every message here has a word id the admin says in its own language (#332):
# `admin.status.*`, frontend/src/i18n/en/admin/status.json; held to these by
# backend/tests/unit/test_status_words.py.
S = "admin.status."


def _mqtt_state(ctx: Any) -> str:
    """"off" (no broker set up), "degraded" (set up, not connected) or "ok"."""
    if not ctx.mqtt_config.is_configured:
        return "off"
    return "ok" if getattr(ctx.mqtt, "connected", False) else "degraded"


def mqtt_status(ctx: Any) -> DependencyStatus:
    state = _mqtt_state(ctx)
    if state == "off":
        return status("mqtt", "off", "No MQTT broker is set up.", help="mqtt",
                      message_id=S + "mqtt.off")
    if state == "degraded":
        return status("mqtt", "degraded", "The MQTT broker is set up but not connected.",
                      fix="Check the broker's address, port and login in Connections.",
                      help="mqtt", message_id=S + "mqtt.down", fix_id=S + "mqtt.downFix")
    return status("mqtt", "ok", "Connected to the MQTT broker.", message_id=S + "mqtt.ok")


def _needs_mqtt(key: str, ctx: Any, what: str, what_id: str) -> DependencyStatus | None:
    """`what` (a sentence: what the feature cannot do, its word `what_id`) when
    MQTT is missing or down."""
    state = _mqtt_state(ctx)
    if state == "ok":
        return status(key, "ok")
    params = {"what": word(what_id)}
    if state == "off":
        return status(key, "needs", f"Needs MQTT: {what}", fix=MQTT_FIX, help="mqtt",
                      message_id=S + "needsMqtt", fix_id=S + "needsMqttFix", params=params)
    return status(key, "degraded", f"The MQTT broker is not connected: {what}",
                  fix="Check the broker in Connections.", help="mqtt",
                  message_id=S + "mqttDown", fix_id=S + "mqttDownFix", params=params)


def camera_popups(ctx: Any) -> DependencyStatus | None:
    rules = [r for r in ctx.rules.list() if r.enabled and r.trigger.type == "frigate"]
    if not rules:
        return None
    wired = ctx.camera_rules.status()
    return status("feature.camera_popups", wired["state"], wired["message"],
                  help=wired.get("help", ""), message_id=wired.get("message_id", ""),
                  params=wired.get("params"))


def greeting_by_name(ctx: Any) -> DependencyStatus | None:
    if not any(p.frigate_face for p in ctx.people.list()):
        return None
    if getattr(getattr(ctx, "frigate", None), "face_recognition", None) is False:
        return status("feature.greeting_by_name", "needs",
                      "Needs Frigate face recognition: Frigate is not putting names to faces, "
                      "so nobody is greeted by name.",
                      fix="Turn on face_recognition in Frigate's config and teach it each "
                      "person's face.", help="face-recognition",
                      message_id=S + "greeting.noFaces", fix_id=S + "greeting.noFacesFix")
    return _needs_mqtt("feature.greeting_by_name", ctx,
                       "faces Frigate recognizes arrive on MQTT, so nobody is greeted by name.",
                       S + "what.greeting")


def room_presence(ctx: Any) -> DependencyStatus | None:
    """People Where is everyone can never place: no watch, phone or sleep source."""
    people = ctx.people.list()
    placed = [p for p in people if p.where.configured]
    if not placed:
        return None  # the feature is not in use
    unplaced = [p.display_name or p.id for p in people if not p.where.configured]
    if not unplaced:
        return status("feature.room_presence", "ok")
    return status("feature.room_presence", "needs",
                  f"{_names(unplaced)} {'has' if len(unplaced) == 1 else 'have'} no presence "
                  "source, so Where is everyone never places them in a room.",
                  fix="Give each person a watch or phone area sensor (Bermuda) or a sleep "
                  "sensor, under People.", help="room-presence",
                  message_id=S + "presence.unplaced", fix_id=S + "presence.unplacedFix",
                  params={"names": unplaced, "count": len(unplaced)})


def sleep_detection(ctx: Any) -> DependencyStatus | None:
    """Rooms with sleep and occupancy set up, without the broker that carries them."""
    try:
        from homeframe.sleep.service import sleep_of

        rooms = [r for r in sleep_of(ctx).rooms().values() if r.enabled]
    except Exception:  # noqa: BLE001 - no sleep store: not in use
        return None
    if not rooms:
        return None
    return _needs_mqtt("feature.sleep_detection", ctx,
                       "a room's occupancy and asleep are published to Home Assistant over "
                       "MQTT, and leaving is seen on Frigate's events, so neither happens.",
                       S + "what.sleep")


def morning_brief(ctx: Any) -> DependencyStatus | None:
    """A person's brief line whose sensor is gone or unavailable, which drops silently."""
    gone: list[str] = []
    words: list[dict[str, Any]] = []
    for person in ctx.people.list():
        name = person.display_name or person.id
        lines = [("leave-by", person.brief.travel_time, S + "brief.leaveBy", {}),
                 ("sleep", person.brief.sleep_duration, S + "brief.sleep", {})]
        commutes = getattr(person.brief, "commutes", None) or []
        lines += [(f"{c.name} commute", c.sensor, S + "brief.commute", {"commute": c.name})
                  for c in commutes]
        for what, entity, line_id, extra in lines:
            reason, reason_id = _sensor_problem(ctx, entity)
            if reason:
                gone.append(f"{name}'s {what} line ({entity} {reason})")
                words.append(word(line_id, person=name, entity=entity,
                                  reason=word(reason_id), **extra))
    if not any(p.brief.travel_time or p.brief.sleep_duration or getattr(p.brief, "commutes", None)
               for p in ctx.people.list()):
        return None
    if not gone:
        return status("feature.morning_brief", "ok")
    return status("feature.morning_brief", "degraded",
                  f"Left out of the brief: {_names(gone)}.",
                  fix="Pick a sensor Home Assistant has, under People → brief.",
                  help="travel-time", message_id=S + "brief.leftOut", fix_id=S + "brief.fix",
                  params={"lines": words})


def _sensor_problem(ctx: Any, entity: str | None) -> tuple[str, str]:
    """("is not in Home Assistant" / "is unavailable", its word id), or ("", "")
    when fine or unknown."""
    if not entity:
        return "", ""
    registry = getattr(ctx, "registry", None)
    if registry is not None and getattr(registry, "is_synced", False):
        if registry.get_entity(entity) is None and ctx.states.get(entity) is None:
            return "is not in Home Assistant", S + "sensor.missing"
    state = ctx.states.get(entity)
    if state is not None and state.get("state") in ("unavailable", "unknown"):
        return "is unavailable", S + "sensor.unavailable"
    return "", ""


def _names(items: list[str]) -> str:
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def intercom_by_voice(ctx: Any) -> DependencyStatus | None:
    # Only a house that has turned on the voice side of the intercom (its Home
    # Assistant package publishes the calls) is told; the screen's own Call
    # button needs no broker.
    if not ctx.mqtt_config.is_configured and not _voice_satellites(ctx):
        return None
    return _needs_mqtt("feature.intercom", ctx,
                       "calls started by voice (\"call the kitchen\") arrive over MQTT.",
                       S + "what.intercom")


def _voice_satellites(ctx: Any) -> bool:
    registry = getattr(ctx, "registry", None)
    if registry is None or not getattr(registry, "is_synced", False):
        return False
    return bool(registry.search(domains=["assist_satellite"]))


SPEAKER_DOMAINS = ["media_player", "assist_satellite"]


def speakers_status(ctx: Any) -> DependencyStatus:
    """Whether a speaker can fetch a sound from this server (alarms, intercom, the chime).

    A speaker plays a URL; the only address of this server it can reach is a
    plain local one listed in Allowed hosts (alarms/effects.py speaker_base).
    Without it alarms rang nowhere and intercom clips never played, and the
    only trace was a log line."""
    from homeframe.alarms.effects import speaker_base

    if speaker_base(ctx.settings) is not None:
        return status("speakers", "ok", "Speakers can reach Homeframe.",
                      message_id=S + "speakers.ok")
    registry = getattr(ctx, "registry", None)
    has_speakers = bool(
        registry is not None and getattr(registry, "is_synced", False)
        and registry.search(domains=SPEAKER_DOMAINS)
    )
    port = getattr(ctx.settings, "port", 8080)
    example = f"{_lan_address() or '192.0.2.10'}:{port}"
    return status(
        "speakers", "needs" if has_speakers else "off",
        "Speakers can't reach Homeframe: alarms on speakers, intercom messages and the "
        "voice chime need a plain local address of this server in Allowed hosts.",
        fix=f"Add {example} (this server's local IP address and port) to Allowed hosts "
        "under Settings → Network & sign-in.",
        help="speaker-address", message_id=S + "speakers.needs", fix_id=S + "speakers.fix",
        params={"example": example},
    )


def _lan_address() -> str:
    """This host's one private address, when it has exactly one (else none to suggest)."""
    try:
        from homeframe.announce import lan_addresses

        found = lan_addresses()
    except Exception:  # noqa: BLE001 - only a suggestion
        return ""
    return found[0] if len(found) == 1 else ""


def picked_entities(ctx: Any) -> DependencyStatus | None:
    """The shopping list the meal plan adds to, when Home Assistant has none by that
    name (checked against the registry: a todo list always has a unique id)."""
    registry = getattr(ctx, "registry", None)
    if registry is None or not getattr(registry, "is_synced", False):
        return None
    try:
        settings = ctx.mealie_config.meal_settings()
    except Exception:  # noqa: BLE001 - no meal settings: nothing picked
        return None
    entity = settings.get("entity") or ""
    if settings.get("target") != "home_assistant" or not entity:
        return None
    if registry.get_entity(entity) is not None:
        return status("feature.meal_plan", "ok")
    return status("feature.meal_plan", "needs",
                  f"The meal plan's shopping list {entity} is not in Home Assistant any more.",
                  fix="Choose another list in the admin, under Meal plan.", help="todo-lists",
                  message_id=S + "mealPlan.listGone", fix_id=S + "mealPlan.listGoneFix",
                  params={"entity": entity})


def battery_care(ctx: Any) -> DependencyStatus | None:
    """Tablets set to their own charge limit whose maker Homeframe cannot switch one on for.

    The built-in limit is known only for the brands panels/charge_limit.py lists
    (Samsung today); any other tablet records `unsupported`, and the battery then
    charges to full on the wall. Said here, with the one thing that works anywhere."""
    tablets = [p for p in ctx.panels.list()
               if p.battery_care == "builtin" and p.platform == "android"
               and p.android is not None and p.android.charge_limit == "unsupported"]
    if not tablets:
        return None
    names = [f"{p.name or p.id} ({p.android.manufacturer or 'unknown maker'})" for p in tablets]
    named = [word(S + "battery.tablet", name=p.name or p.id, maker=p.android.manufacturer)
             if p.android.manufacturer else word(S + "battery.tabletUnknown", name=p.name or p.id)
             for p in tablets]
    return status("feature.battery_care", "needs",
                  f"Not supported: {_names(names)} {'has' if len(names) == 1 else 'have'} no "
                  "charge limit Homeframe can switch on, so the battery charges to full.",
                  fix="Plug the charger into a smart plug and choose it under the tablet's "
                  "battery care.", help="smart-plug", message_id=S + "battery.unsupported",
                  fix_id=S + "battery.fix", params={"names": named, "count": len(names)})


def connection_statuses(ctx: Any) -> list[DependencyStatus]:
    """Each connected service, keyed `connection.<id>` (standalone/health.py)."""
    if getattr(ctx, "local", None) is None:
        return []
    from homeframe.standalone import health  # noqa: PLC0415 - keeps this module light

    return health.statuses(ctx)


def register_checks(ctx: AppContext) -> None:
    """Bind every computed status to this context's board."""
    board = ctx.status
    board.check("mqtt", lambda: mqtt_status(ctx))
    board.check("speakers", lambda: speakers_status(ctx))
    board.check("feature.camera_popups", lambda: camera_popups(ctx))
    board.check("feature.greeting_by_name", lambda: greeting_by_name(ctx))
    board.check("feature.intercom", lambda: intercom_by_voice(ctx))
    board.check("feature.meal_plan", lambda: picked_entities(ctx))
    board.check("feature.room_presence", lambda: room_presence(ctx))
    board.check("feature.sleep_detection", lambda: sleep_detection(ctx))
    board.check("feature.morning_brief", lambda: morning_brief(ctx))
    board.check("feature.battery_care", lambda: battery_care(ctx))
    # The household's own accounts (iCloud, Nextcloud, Todoist, Paperless-ngx: #138).
    board.check("connections", lambda: connection_statuses(ctx))
