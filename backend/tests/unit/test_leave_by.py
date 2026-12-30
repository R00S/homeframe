"""Leave-by for calendar events (leave/, #349): which events, who goes, the
drive (sensors first, then a cached and rate-limited Waze lookup through Home
Assistant), how loud, and what the walls and TVs are told. Made-up people,
places and entities throughout.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from homeframe.core import timezone as hf_timezone
from homeframe.leave import model, travel, words
from homeframe.leave.service import LeaveService
from homeframe.models.person import Commute, Person, PersonBrief
from homeframe.storage.json_store import JsonStore
from homeframe.storage.people import PeopleStore

TZ = timezone(timedelta(hours=-5))
NOW = datetime(2026, 11, 2, 8, 0, tzinfo=TZ)
ALEX, SAM = "person.alex", "person.sam"


def _at(hour: int, minute: int = 0) -> str:
    return datetime(2026, 11, 2, hour, minute, tzinfo=TZ).isoformat()


def _event(title: str, hour: int, minute: int = 0, *, location: str = "12 Elm Rd",
           calendar: str = "calendar.alex", **extra) -> dict:
    return {"summary": title, "start": _at(hour, minute), "end": _at(hour + 1, minute),
            "location": location, "calendar": calendar, **extra}


ALEX_G = model.Goer(ALEX, "Alex", ("Alex",), ("calendar.alex", "calendar.family"))
SAM_G = model.Goer(SAM, "Sam", ("Sam",), ("calendar.sam", "calendar.family"))


# --- which events -----------------------------------------------------------------------


def test_only_timed_events_with_a_place_to_drive_to_in_the_next_hours() -> None:
    events = [
        _event("Dentist", 9),
        _event("Standup", 9, 30, location="https://meet.example.test/abc"),
        _event("Call", 9, 30, location="Zoom"),
        _event("No place", 9, location=""),
        _event("Too far off", 12),
        _event("Already started", 7, 30),
        {"summary": "Holiday", "start": {"date": "2026-11-02"}, "location": "Beach",
         "calendar": "calendar.alex"},
        _event("Shift pattern", 10),
    ]
    found = model.upcoming(events, NOW, hide=["shift"])
    assert [e["title"] for e in found] == ["Dentist"]
    assert found[0]["location"] == "12 Elm Rd"


def test_the_same_event_on_two_calendars_is_one_with_both() -> None:
    found = model.upcoming(
        [_event("Swim", 9, calendar="calendar.alex"), _event("Swim", 9, calendar="calendar.sam")],
        NOW,
    )
    assert len(found) == 1 and found[0]["calendars"] == ["calendar.alex", "calendar.sam"]


def test_a_place_is_one_line() -> None:
    assert model.place_of("12 Elm Rd\n  Springfield ") == "12 Elm Rd Springfield"


# --- who goes -------------------------------------------------------------------------


def test_nobody_named_is_whoever_owns_the_calendar() -> None:
    both = [ALEX_G, SAM_G]
    assert model.goers({"title": "Dentist", "calendars": ["calendar.alex"]}, both) == [ALEX]
    # A shared calendar, nobody named: everyone whose calendar it is.
    assert model.goers({"title": "Picnic", "calendars": ["calendar.family"]},
                       [ALEX_G, SAM_G]) == [ALEX, SAM]
    # A calendar nobody owns: nobody.
    assert model.goers({"title": "Bins", "calendars": ["calendar.house"]}, [ALEX_G, SAM_G]) == []


def test_the_people_named_go_with_the_owner_of_a_personal_calendar() -> None:
    family = {"title": "Sam: swim lesson", "calendars": ["calendar.family"]}
    assert model.goers(family, [ALEX_G, SAM_G]) == [SAM]
    driving = {"title": "Take Sam to the dentist", "calendars": ["calendar.alex"]}
    assert model.goers(driving, [ALEX_G, SAM_G]) == [SAM, ALEX]
    # A name inside another word is not a name.
    assert model.goers({"title": "Samba class", "calendars": ["calendar.family"]},
                       [ALEX_G, SAM_G]) == [ALEX, SAM]


def test_a_shared_calendar_is_for_whom_the_admin_says() -> None:
    from homeframe.models.appearance import CalendarGoers

    house = {"title": "Picnic", "calendars": ["calendar.house"]}
    named = {"title": "Alex: haircut", "calendars": ["calendar.house"]}
    both = [ALEX_G, SAM_G]
    # Not chosen: nobody, as before (#349).
    assert model.goers(house, model.with_shared(both, {})) == []
    everyone = model.with_shared(both, {"calendar.house": CalendarGoers(who="everyone")})
    assert model.goers(house, everyone) == [ALEX, SAM]
    # A name in the title still says who.
    assert model.goers(named, everyone) == [ALEX]
    chosen = model.with_shared(both, {"calendar.house": CalendarGoers(who="people", people=[SAM])})
    assert model.goers(house, chosen) == [SAM]
    # One chosen person: like their own calendar, they go with whoever is named.
    assert model.goers(named, chosen) == [ALEX, SAM]
    title = model.with_shared(both, {"calendar.house": {"who": "title", "people": []}})
    assert model.goers(house, title) == []
    assert model.goers(named, title) == [ALEX]
    # Their own calendars stay theirs.
    assert everyone[0].calendars == ("calendar.alex", "calendar.family", "calendar.house")


def test_calendar_goers_take_only_calendars_and_people() -> None:
    from pydantic import ValidationError

    from homeframe.models.appearance import Appearance, CalendarGoers

    a = Appearance(calendar_goers={" calendar.house ": {"who": "people", "people": [SAM, SAM]}})
    assert a.calendar_goers == {"calendar.house": CalendarGoers(who="people", people=[SAM])}
    assert Appearance().calendar_goers == {}
    with pytest.raises(ValidationError):
        Appearance(calendar_goers={"sensor.x": {"who": "everyone"}})
    with pytest.raises(ValidationError):
        Appearance(calendar_goers={"calendar.house": {"who": "people", "people": ["light.x"]}})
    with pytest.raises(ValidationError):
        Appearance(calendar_goers={"calendar.house": {"who": "somebody"}})


# --- how loud ---------------------------------------------------------------------------


@pytest.mark.parametrize(("left", "said"), [
    (61, None), (60, "ahead"), (16, "ahead"), (15, "soon"), (6, "soon"), (5, "now"),
    (0, "now"), (-5, "now"), (-6, None),
])
def test_louder_as_it_gets_close_and_quiet_once_late(left: int, said: str | None) -> None:
    assert model.stage(NOW + timedelta(minutes=left), NOW) == said


def test_an_item_says_when_and_restages_with_the_clock() -> None:
    (event,) = model.upcoming([_event("Dentist", 9)], NOW)
    leave = model.item(event, entity_id=ALEX, name="Alex", minutes=25.4, source="lookup", now=NOW)
    assert leave is not None
    assert (leave["minutes"], leave["stage"], leave["event"]) == (25, "ahead", "Dentist")
    assert leave["at_ms"] == int(datetime(2026, 11, 2, 8, 35, tzinfo=TZ).timestamp() * 1000)
    assert leave["key"] == model.key_of(ALEX, event)
    assert model.restage(leave, NOW + timedelta(minutes=25))["stage"] == "soon"
    assert model.restage(leave, NOW + timedelta(minutes=33))["stage"] == "now"
    assert model.restage(leave, NOW + timedelta(minutes=41)) is None
    # Not yet: a drive of 5 minutes to an event an hour and a half off.
    (later,) = model.upcoming([_event("Lunch", 9, 30)], NOW)
    quick = model.item(later, entity_id=ALEX, name="Alex", minutes=5, source="sensor", now=NOW)
    assert quick is None


# --- the drive --------------------------------------------------------------------------


def test_the_quickest_route_from_the_waze_answer() -> None:
    answer = {"response": {"routes": [{"duration": 31.2}, {"duration": 24.5}, {"duration": "x"},
                                      {"duration": 0}]}}
    assert travel.route_minutes(answer) == 24.5
    assert travel.route_minutes({"response": {"routes": []}}) is None
    assert travel.route_minutes(None) is None


def test_the_waze_region_by_country() -> None:
    assert [travel.waze_region(c) for c in ("US", "CA", "IL", "NZ", "DE", "")] == [
        "us", "na", "il", "au", "eu", "eu"]


class _Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def _times(answers=None, *, home=(40.0, -75.0), clock=None, fail=None):
    asked: list[tuple[str, str, str]] = []

    async def lookup(origin, destination, region):
        asked.append((origin, destination, region))
        if fail is not None:
            raise fail
        return (answers or {}).get(destination, 20.0)

    times = travel.TravelTimes(lookup=lookup, home=lambda: home, country=lambda: "US",
                               clock=clock or _Clock())
    return times, asked


async def test_a_lookup_is_kept_for_a_while_then_asked_again_for_traffic() -> None:
    clock = _Clock()
    times, asked = _times({"12 Elm Rd": 22.0}, clock=clock)
    assert await times.looked_up("12 Elm Rd") == 22.0
    assert asked == [("40.0,-75.0", "12 Elm Rd", "us")]
    clock.now += 60
    assert await times.looked_up("12  elm rd") == 22.0
    assert len(asked) == 1
    clock.now += travel.FRESH_SECONDS
    await times.looked_up("12 Elm Rd")
    assert len(asked) == 2


async def test_lookups_are_rate_limited() -> None:
    clock = _Clock()
    times, asked = _times(clock=clock)
    for i in range(travel.PER_MINUTE + 2):
        await times.looked_up(f"burst {i}")
    # A few at once, then nothing more that minute.
    assert len(asked) == travel.PER_MINUTE
    for i in range(travel.PER_HOUR + 5):
        clock.now += 61
        await times.looked_up(f"place {i}")
    assert len(asked) == travel.PER_HOUR
    clock.now += 3600
    await times.looked_up("again")
    assert len(asked) == travel.PER_HOUR + 1


async def test_no_service_is_not_asked_again_for_a_while() -> None:
    clock = _Clock()
    missing = RuntimeError("Service waze_travel_time.get_travel_times not found")
    times, asked = _times(clock=clock, fail=missing)
    assert await times.looked_up("A") is None
    clock.now += 60
    assert await times.looked_up("B") is None
    assert len(asked) == 1
    clock.now += travel.MISSING_SECONDS
    await times.looked_up("C")
    assert len(asked) == 2


async def test_a_failed_refresh_keeps_the_last_good_answer() -> None:
    clock = _Clock()
    times, asked = _times({"A": 18.0}, clock=clock)
    assert await times.looked_up("A") == 18.0

    async def broken(origin, destination, region):
        raise RuntimeError("timeout")

    times._lookup = broken  # noqa: SLF001
    clock.now += travel.FRESH_SECONDS + 1
    assert await times.looked_up("A") == 18.0


async def test_no_home_location_no_lookup() -> None:
    times, asked = _times(home=None)
    assert await times.looked_up("A") is None and asked == []


def test_onboardings_amsterdam_is_no_home(monkeypatch) -> None:
    monkeypatch.setattr(hf_timezone, "_ha_place", hf_timezone.HA_DEFAULT_PLACE)
    monkeypatch.setattr(hf_timezone, "_country", "US")
    assert hf_timezone.ha_home() is None
    monkeypatch.setattr(hf_timezone, "_country", "NL")
    assert hf_timezone.ha_home() == hf_timezone.HA_DEFAULT_PLACE
    monkeypatch.setattr(hf_timezone, "_ha_place", (40.0, -75.0))
    assert hf_timezone.ha_home() == (40.0, -75.0)


async def test_a_commute_the_event_names_then_the_lookup_then_the_persons_sensor() -> None:
    record = SimpleNamespace(brief=PersonBrief(
        travel_time="sensor.alex_travel",
        commutes=[Commute(name="Studio", sensor="sensor.alex_studio", keywords=["Elm"])],
    ))
    states = {"sensor.alex_studio": {"state": "14"}, "sensor.alex_travel": {"state": "40"}}
    times, asked = _times({"12 Elm Rd": 22.0, "9 Oak Ave": 31.0})
    assert await times.minutes_for(record, {"title": "Class", "location": "12 Elm Rd"},
                                   states.get) == (14.0, "sensor")
    assert asked == []
    assert await times.minutes_for(record, {"title": "Dentist", "location": "9 Oak Ave"},
                                   states.get) == (31.0, "lookup")
    nowhere, _ = _times(home=None)
    assert await nowhere.minutes_for(record, {"title": "Dentist", "location": "9 Oak Ave"},
                                     states.get) == (40.0, "sensor")
    bare = SimpleNamespace(brief=PersonBrief())
    dentist = {"title": "Dentist", "location": "9 Oak Ave"}
    assert await nowhere.minutes_for(bare, dentist, states.get) is None


# --- the TV's words ------------------------------------------------------------------------


def _leave(stage: str = "soon") -> dict:
    at = datetime(2026, 11, 2, 8, 35, tzinfo=TZ)
    return {"name": "Alex", "event": "Dentist", "minutes": 25, "stage": stage,
            "at_ms": int(at.timestamp() * 1000),
            "start_ms": int((at + timedelta(minutes=25)).timestamp() * 1000)}


def test_the_tv_chip_in_english_german_arabic_and_swedish() -> None:
    title, message = words.chip(_leave(), "en-US", hour12=True, zone=TZ)
    assert (title, message) == ("Alex: leave by 8:35 am", "Dentist at 9 am · 25 min drive")
    assert words.chip(_leave("now"), "en-US", hour12=True, zone=TZ)[0] == "Alex: time to leave"
    title, message = words.chip(_leave(), "de-DE", hour12=False, zone=TZ)
    assert (title, message) == ("Alex: bis 08:35 losfahren", "Dentist um 09:00 · 25 Min. Fahrt")
    title, message = words.chip(_leave("now"), "ar-EG", hour12=False, zone=TZ)
    assert title == "\u2068Alex\u2069: حان وقت المغادرة"
    assert "٢٥" in message and "\u2068Dentist\u2069" in message
    title, message = words.chip(_leave(), "sv-SE", hour12=False, zone=TZ)
    assert (title, message) == ("Alex: gå senast 08:35", "Dentist kl. 09:00 · 25 min med bil")
    # A language the TV app does not speak: English.
    assert words.chip(_leave("now"), "ja-JP", hour12=False, zone=TZ)[0] == "Alex: time to leave"


# --- the service ----------------------------------------------------------------------------


class _States:
    def __init__(self, states: dict) -> None:
        self._states = states
        self.subscribed_entities = frozenset(states)

    def get(self, entity_id: str):
        return self._states.get(entity_id)


@pytest.fixture
def house(tmp_path):
    people = PeopleStore(JsonStore(tmp_path / "store"), tmp_path / "people")
    people.save(Person(id="person_alex", entity_id=ALEX, display_name="Alex Example",
                       calendars=["calendar.alex"]))
    people.save(Person(id="person_sam", entity_id=SAM, display_name="Sam",
                       calendars=["calendar.sam"], brief=PersonBrief(everywhere=True)))
    rooms = {ALEX: "kitchen", SAM: None}
    states = _States({ALEX: {"state": "home"}, SAM: {"state": "home"}})
    clock = SimpleNamespace(now=NOW)
    ctx = SimpleNamespace(
        people=people,
        states=states,
        where=SimpleNamespace(room_of=lambda entity: rooms.get(entity)),
        presence=SimpleNamespace(panel_viewer=lambda panel_id: None),
        appearance=SimpleNamespace(get=lambda: SimpleNamespace(calendar_hide=[])),
        registry=None,
    )
    events = [
        _event("Dentist", 9, location="9 Oak Ave", calendar="calendar.alex"),
        _event("Swim", 9, 30, location="Pool, 3 Lake St", calendar="calendar.sam"),
    ]

    async def fetch(calendars, start, end):
        return [e for e in events if e["calendar"] in calendars]

    times, asked = _times({"9 Oak Ave": 25.0, "Pool, 3 Lake St": 40.0})
    sent: list[tuple[str, dict]] = []
    held: set[tuple[str, str]] = set()

    async def send(tv_id, message):
        sent.append((tv_id, message))
        key = message["data"]["key"]
        if message["action"] == "show_alert":
            held.add((tv_id, key))
        else:
            held.discard((tv_id, key))
        return True

    tvs = [{"id": "tv_kitchen", "room": "kitchen", "config": {}},
           {"id": "tv_den", "room": "den", "config": {"locale": "de-DE"}}]
    service = LeaveService(
        ctx, fetch=fetch, now=lambda: clock.now, travel=times, tvs=lambda: tvs, send=send,
        held=lambda tv_id, key: (tv_id, key) in held, enabled=lambda: True,
    )
    return SimpleNamespace(service=service, clock=clock, states=states, sent=sent, held=held,
                           asked=asked, rooms=rooms, ctx=ctx, events=events)


async def test_everyone_going_gets_their_leave_by(house) -> None:
    items = await house.service.refresh()
    assert [(i["name"], i["event"], i["minutes"], i["stage"], i["source"]) for i in items] == [
        ("Alex", "Dentist", 25, "ahead", "lookup"),
        ("Sam", "Swim", 40, "ahead", "lookup"),
    ]
    assert house.service.for_people([ALEX])[0]["event"] == "Dentist"
    assert house.service.for_people([]) == []


async def test_a_shared_house_calendar_reaches_whom_it_is_for(house) -> None:
    from homeframe.models.appearance import CalendarGoers

    house.events.append(_event("Recital", 9, 45, location="9 Oak Ave", calendar="calendar.house"))
    # Nobody's and not chosen: not even read.
    assert [i["event"] for i in await house.service.refresh()] == ["Dentist", "Swim"]
    goers = {"calendar.house": CalendarGoers(who="everyone")}
    look = SimpleNamespace(calendar_hide=[], calendar_goers=goers)
    house.ctx.appearance = SimpleNamespace(get=lambda: look)
    house.clock.now = NOW + timedelta(minutes=30)
    house.service._read_at = None  # noqa: SLF001
    items = await house.service.refresh()
    assert sorted((i["name"], i["event"]) for i in items if i["event"] == "Recital") == [
        ("Alex", "Recital"), ("Sam", "Recital"),
    ]


async def test_someone_already_out_is_not_told(house) -> None:
    house.states._states[ALEX] = {"state": "not_home"}  # noqa: SLF001
    assert [i["person"] for i in await house.service.refresh()] == [SAM]


async def test_off_is_nothing_and_no_lookup(house) -> None:
    house.service._enabled = lambda: False  # noqa: SLF001
    assert await house.service.refresh() == []
    assert house.asked == []


async def test_a_wall_shows_whom_the_brief_would_and_those_sharing_everywhere(house) -> None:
    kitchen = SimpleNamespace(id="wall", room_id="kitchen", use="room")
    den = SimpleNamespace(id="wall2", room_id="den", use="room")
    assert house.service.people_for_panel(kitchen) == [ALEX, SAM]
    assert house.service.people_for_panel(den) == [SAM]
    assert house.service.people_for_user(SimpleNamespace(person_entity_id=ALEX)) == [ALEX]
    assert house.service.people_for_user(SimpleNamespace(person_entity_id=None)) == [SAM]


async def test_the_tvs_hear_of_it_once_a_stage_and_never_once_late(house) -> None:
    await house.service.tick()
    assert house.sent == []  # an hour ahead: the walls only
    house.clock.now = NOW + timedelta(minutes=22)  # Alex leaves at 8:35, Sam at 8:50
    await house.service.tick()
    shown = [(tv, m["data"]["title"]) for tv, m in house.sent]
    # Alex's in the kitchen (their room) only; Sam shares everywhere but is not soon yet.
    assert shown == [("tv_kitchen", "Alex: leave by 8:35 am")]
    house.sent.clear()
    house.clock.now = NOW + timedelta(minutes=23)
    await house.service.tick()
    assert house.sent == []  # the same stage: not again
    house.clock.now = NOW + timedelta(minutes=36)
    await house.service.tick()
    assert [(tv, m["data"]["title"]) for tv, m in house.sent if "Alex" in m["data"]["title"]] == [
        ("tv_kitchen", "Alex: time to leave")]
    # Sam is "soon" now, on every TV, each in its own language.
    sams = sorted((tv, m["data"]["title"]) for tv, m in house.sent if "Sam" in m["data"]["title"])
    assert sams == [
        ("tv_den", "Sam: bis 08:50 losfahren"), ("tv_kitchen", "Sam: leave by 8:50 am")]
    house.sent.clear()
    house.clock.now = NOW + timedelta(minutes=41)  # Alex's is late: cleared, not nagged
    await house.service.tick()
    cleared = [(tv, m["data"]["key"]) for tv, m in house.sent if m["action"] == "clear_alert"]
    assert [tv for tv, _ in cleared] == ["tv_kitchen"]
    assert all("Alex" not in m["data"].get("title", "") for _, m in house.sent)


async def test_a_chip_put_away_stays_away(house) -> None:
    house.clock.now = NOW + timedelta(minutes=22)
    await house.service.tick()
    (tv, message), = house.sent
    house.held.discard((tv, message["data"]["key"]))  # Back on the TV
    house.sent.clear()
    house.clock.now = NOW + timedelta(minutes=31)
    await house.service.tick()
    assert all("Alex" not in m["data"].get("title", "") for _, m in house.sent)


async def test_a_traffic_change_tells_the_tv_again(house) -> None:
    house.clock.now = NOW + timedelta(minutes=22)
    await house.service.tick()
    house.sent.clear()
    house.service._travel._answers.clear()  # noqa: SLF001 - the next lookup: heavier traffic
    house.service._travel._lookup = _slower  # noqa: SLF001
    house.service._travel._calls.clear()  # noqa: SLF001
    house.clock.now = NOW + timedelta(minutes=23)
    await house.service.tick()
    assert [m["data"]["title"] for _, m in house.sent] == ["Alex: leave by 8:30 am"]


async def _slower(origin, destination, region):
    return 30.0 if destination == "9 Oak Ave" else 40.0
