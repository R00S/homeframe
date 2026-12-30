"""Energy on the screens (energy/, #347): Home Assistant's energy settings
read, what may be said from the states and statistics, and nothing said
where nothing is known."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta
from types import SimpleNamespace
from typing import Any

import pytest

from homeframe.energy import read, words
from homeframe.energy.service import EnergyService
from homeframe.energy.settings import EnergySettings

PREFS = {
    "energy_sources": [
        {
            "type": "grid",
            "flow_from": [
                {"stat_energy_from": "sensor.grid_in", "entity_energy_price": "sensor.price"}
            ],
            "flow_to": [{"stat_energy_to": "sensor.grid_out"}],
            "power": [{"stat_rate": "sensor.grid_power"}],
        },
        {
            "type": "solar",
            "stat_energy_from": "sensor.solar_energy",
            "stat_rate": "sensor.solar_power",
        },
        {
            "type": "battery",
            "stat_energy_from": "sensor.bat_out",
            "stat_energy_to": "sensor.bat_in",
            "stat_rate": "sensor.bat_power",
        },
        {"type": "gas", "stat_energy_from": "sensor.gas"},
    ],
    "device_consumption": [{"stat_consumption": "sensor.dishwasher"}],
}


def st(state: Any, unit: str | None = None, **attributes: Any) -> dict[str, Any]:
    attrs = dict(attributes)
    if unit:
        attrs["unit_of_measurement"] = unit
    return {"state": str(state), "attributes": attrs}


def states_of(table: dict[str, dict[str, Any]]):
    return lambda entity_id: table.get(entity_id)


# --- the energy settings -----------------------------------------------------------


def test_reads_what_the_energy_settings_name() -> None:
    prefs = read.parse_prefs(PREFS)
    assert prefs.imports == ("sensor.grid_in",)
    assert prefs.exports == ("sensor.grid_out",)
    assert prefs.solar == ("sensor.solar_energy",)
    assert (prefs.battery_out, prefs.battery_in) == (("sensor.bat_out",), ("sensor.bat_in",))
    assert prefs.grid_rates == (read.GridRate(signed="sensor.grid_power"),)
    assert prefs.solar_rates == ("sensor.solar_power",)
    assert prefs.battery_rates == ("sensor.bat_power",)
    assert prefs.prices == ("sensor.price",)
    assert prefs.configured and prefs.has_solar and prefs.has_battery


def test_a_grid_with_two_power_sensors_or_an_inverted_one() -> None:
    two = read.parse_prefs(
        {
            "energy_sources": [
                {
                    "type": "grid",
                    "flow_from": [{"stat_energy_from": "sensor.a"}],
                    "power": [
                        {
                            "power_config": {
                                "stat_rate_from": "sensor.in",
                                "stat_rate_to": "sensor.out",
                            }
                        }
                    ],
                }
            ]
        }
    )
    assert two.grid_rates == (read.GridRate(into="sensor.in", out="sensor.out"),)
    inverted = read.parse_prefs(
        {
            "energy_sources": [
                {
                    "type": "grid",
                    "flow_from": [{"stat_energy_from": "sensor.a"}],
                    "power": [{"stat_rate_inverted": "sensor.meter"}],
                }
            ]
        }
    )
    assert inverted.grid_rates == (read.GridRate(signed="sensor.meter", inverted=True),)
    roles = read.resolve(inverted, {})
    assert read.grid_now(roles, states_of({"sensor.meter": st(-500, "W")})) == 500


def test_an_empty_or_odd_config_names_nothing() -> None:
    for raw in (
        None,
        {},
        {"energy_sources": "x"},
        {"energy_sources": [None, {"type": "grid"}]},
        {"energy_sources": [{"type": "solar", "stat_energy_from": "Not An Id"}]},
    ):
        prefs = read.parse_prefs(raw)  # type: ignore[arg-type]
        assert not prefs.configured and not prefs.has_solar


def test_the_home_batterys_charge_is_found_on_the_batterys_device() -> None:
    prefs = read.parse_prefs(PREFS)
    e = lambda entity_id, device, cls=None, unit=None: SimpleNamespace(  # noqa: E731
        entity_id=entity_id,
        device_id=device,
        domain=entity_id.split(".")[0],
        device_class=cls,
        unit_of_measurement=unit,
        disabled=False,
    )
    entities = [
        e("sensor.bat_out", "pw"),
        e("sensor.powerwall_charge", "pw", "battery", "%"),
        e("sensor.phone_battery", "phone", "battery", "%"),
    ]
    assert read.battery_level_of(prefs, entities) == "sensor.powerwall_charge"
    assert read.battery_level_of(read.parse_prefs({}), entities) == ""


# --- power now --------------------------------------------------------------------------


def test_the_house_now_is_the_grid_the_solar_and_the_battery() -> None:
    roles = read.resolve(read.parse_prefs(PREFS), {})
    table = {
        "sensor.grid_power": st(-0.8, "kW"),
        "sensor.solar_power": st(3200, "W"),
        "sensor.bat_power": st(-400, "W"),  # charging
    }
    now = read.power_now(roles, states_of(table))
    assert now == {"house": 2000, "grid": -800, "export": 800, "solar": 3200, "battery": -400}


def test_no_house_figure_when_a_source_does_not_answer() -> None:
    roles = read.resolve(read.parse_prefs(PREFS), {})
    table = {
        "sensor.grid_power": st(500, "W"),
        "sensor.solar_power": st("unavailable"),
        "sensor.bat_power": st(0, "W"),
    }
    now = read.power_now(roles, states_of(table))
    assert "house" not in now and "solar" not in now
    assert now["grid"] == 500 and now["export"] == 0


def test_a_house_sensor_picked_by_hand_is_read_directly() -> None:
    roles = read.resolve(read.Prefs(), {"house_power": "sensor.house"})
    assert read.power_now(roles, states_of({"sensor.house": st(1.5, "kW")})) == {"house": 1500}
    assert read.power_now(roles, states_of({"sensor.house": st(1.5, "kWh")})) == {}
    assert read.power_now(roles, states_of({})) == {}
    assert roles.picked == {"house_power"}


def test_a_grid_only_house_with_no_solar_says_no_export() -> None:
    prefs = read.parse_prefs(
        {
            "energy_sources": [
                {
                    "type": "grid",
                    "flow_from": [{"stat_energy_from": "sensor.a"}],
                    "power": [{"stat_rate": "sensor.grid"}],
                }
            ]
        }
    )
    now = read.power_now(read.resolve(prefs, {}), states_of({"sensor.grid": st(900, "W")}))
    assert now == {"house": 900, "grid": 900}


# --- today against a normal day ----------------------------------------------------------


def _rows(start: datetime, per_hour: list[float]) -> list[dict[str, Any]]:
    return [
        {"start": (start + timedelta(hours=i)).isoformat(), "change": v}
        for i, v in enumerate(per_hour)
    ]


def test_today_is_compared_with_the_same_hours_of_the_days_before() -> None:
    now = datetime(2026, 12, 29, 10, 30).astimezone()
    midnight = now.replace(hour=0, minute=0)
    rows = []
    for d in range(1, 8):
        rows += _rows(midnight - timedelta(days=d), [0.5] * 24)
    rows += _rows(midnight, [0.6] * 10)
    prefs = read.Prefs(imports=("sensor.grid_in",))
    hours = read.hourly_use(prefs, {"sensor.grid_in": rows})
    today = read.today_against_normal(hours, now)
    assert today == {
        "used_kwh": 6.0,
        "normal_kwh": 5.0,
        "hours": 10,
        "band": "more",
        "percent": 20,
        "days": 7,
    }


def test_used_counts_solar_and_takes_off_what_went_back() -> None:
    at = datetime(2026, 12, 29, 0, 0).astimezone()
    prefs = read.Prefs(
        imports=("i",), exports=("o",), solar=("s",), battery_out=("bo",), battery_in=("bi",)
    )
    rows = {
        "i": _rows(at, [1.0]),
        "o": _rows(at, [0.5]),
        "s": _rows(at, [2.0]),
        "bo": _rows(at, [0.25]),
        "bi": _rows(at, [0.75]),
    }
    assert read.hourly_use(prefs, rows) == {at: 2.0}


def test_no_comparison_without_enough_history_or_hours() -> None:
    now = datetime(2026, 12, 29, 10, 30).astimezone()
    midnight = now.replace(hour=0, minute=0)
    prefs = read.Prefs(imports=("x",))
    rows = _rows(midnight - timedelta(days=1), [0.5] * 24) + _rows(
        midnight - timedelta(days=2), [0.5] * 24
    )
    rows += _rows(midnight, [0.5] * 10)
    assert read.today_against_normal(read.hourly_use(prefs, {"x": rows}), now) is None
    early = midnight + timedelta(minutes=90)
    assert read.today_against_normal({}, early) is None
    # An hour of today missing: not today's use.
    full = [r for d in range(1, 8) for r in _rows(midnight - timedelta(days=d), [0.5] * 24)]
    gap = full + _rows(midnight, [0.5] * 4) + _rows(midnight + timedelta(hours=5), [0.5] * 5)
    assert read.today_against_normal(read.hourly_use(prefs, {"x": gap}), now) is None


def test_about_normal_is_within_fifteen_percent() -> None:
    assert read.band(10.5, 10) == ("about", 5)
    assert read.band(8, 10) == ("less", 20)
    assert read.band(0, 0) == ("about", 0)


def test_yesterday_for_the_morning_brief_with_the_solar_made() -> None:
    now = datetime(2026, 12, 29, 7, 0).astimezone()
    midnight = now.replace(hour=0, minute=0)
    rows = []
    for d in range(1, 8):
        rows += _rows(midnight - timedelta(days=d), [1.0 if d == 1 else 0.75] * 24)
    solar = _rows(midnight - timedelta(days=1), [0.0] * 10 + [1.0] * 6 + [0.0] * 8)
    prefs = read.Prefs(imports=("x",), solar=("s",))
    hours = read.hourly_use(prefs, {"x": rows, "s": solar})
    made = read.hourly_of(prefs.solar, {"s": solar})
    said = read.yesterday_against_normal(hours, now, made)
    assert said == {
        "used_kwh": 30.0,
        "normal_kwh": 18.0,
        "band": "more",
        "percent": 67,
        "solar_kwh": 6.0,
    }
    assert read.yesterday_against_normal({}, now) is None


def test_sums_stand_in_for_change_on_an_older_home_assistant() -> None:
    at = datetime(2026, 12, 29, 0, 0).astimezone()
    rows = [{"start": (at + timedelta(hours=i)).isoformat(), "sum": 10 + i * 0.5} for i in range(3)]
    changes = read.hourly_of(["x"], {"x": rows})
    assert changes == {at + timedelta(hours=1): 0.5, at + timedelta(hours=2): 0.5}


# --- a good time to run the dishwasher --------------------------------------------------------


def test_solar_to_spare_is_a_good_time() -> None:
    assert read.good_time({"export": 1200}, spare_w=1000, cheap=None) == {
        "kind": "solar",
        "spare_w": 1200,
    }
    assert (
        read.good_time({"solar": 3000, "house": 1500}, spare_w=1000, cheap=None)["kind"] == "solar"
    )
    assert read.good_time({"export": 400}, spare_w=1000, cheap=None) is None
    assert read.good_time({}, spare_w=1000, cheap=True, price=0.081, unit="USD/kWh") == {
        "kind": "cheap",
        "price": 0.081,
        "unit": "USD/kWh",
    }
    assert read.good_time({}, spare_w=1000, cheap=None) is None


def test_cheap_by_the_houses_price_the_tariffs_level_or_todays_prices() -> None:
    assert read.cheap_now(st(0.10), 0.12) is True
    assert read.cheap_now(st(0.20), 0.12) is False
    assert read.cheap_now(st(0.10, price_level="VERY_CHEAP"), None) is True
    assert read.cheap_now(st(0.30, price_level="EXPENSIVE"), None) is False
    day = [0.30, 0.28, 0.10, 0.11, 0.25, 0.32, 0.35, 0.29]
    assert read.cheap_now(st(0.10, today=day), None) is True
    assert read.cheap_now(st(0.29, today=day), None) is False
    assert read.cheap_now(st(0.10, raw_today=[{"value": v} for v in day]), None) is True
    # A flat day has no cheap hours, and a bare price says nothing.
    assert read.cheap_now(st(0.20, today=[0.2, 0.2, 0.21, 0.2]), None) is False
    assert read.cheap_now(st(0.20), None) is None
    assert read.cheap_now(st("unavailable"), 0.5) is None


# --- the car -----------------------------------------------------------------------------------


def test_the_car_is_done_when_its_charger_says_so_and_it_is_plugged_in() -> None:
    now = datetime(2026, 12, 29, 7, 0).astimezone()
    recent = (now - timedelta(hours=1)).isoformat()
    for said in ("complete", "Charging Complete", "fully_charged", "Charged", "finished"):
        assert read.car_done({"state": said, "last_changed": recent}, now=now), said
    for said in ("charging", "not_charged", "disconnected", "stopped", "unavailable"):
        assert not read.car_done({"state": said, "last_changed": recent}, now=now), said
    done = {"state": "complete", "last_changed": recent}
    assert not read.car_done(done, cable={"state": "off"}, now=now)
    assert read.car_done(done, cable={"state": "on"}, now=now)
    old = {"state": "complete", "last_changed": (now - timedelta(hours=13)).isoformat()}
    assert not read.car_done(old, now=now)


def test_an_on_off_charging_sensor_needs_a_charge_seen_and_a_full_battery() -> None:
    now = datetime(2026, 12, 29, 7, 0).astimezone()
    off = {"state": "off", "last_changed": (now - timedelta(minutes=5)).isoformat()}
    assert not read.car_done(off, battery=st(90), now=now)
    assert read.car_done(off, battery=st(90), was_charging=True, now=now)
    assert not read.car_done(off, battery=st(55), was_charging=True, now=now)
    assert read.is_charging({"state": "on"}) and read.is_charging({"state": "Charging"})
    assert not read.is_charging({"state": "not_charging"})


# --- the words ---------------------------------------------------------------------------------


def test_the_tvs_line_says_the_most_timely_thing_in_its_language() -> None:
    assert words.tv_line(
        "en", {"car": {"done": True, "name": "Model 3"}, "hint": {"kind": "solar"}}
    ) == ("Model 3 is done charging")
    assert words.tv_line("de-DE", {"car": {"done": True}}) == "Das Auto ist fertig geladen"
    assert words.tv_line("sv-SE", {"car": {"done": True}}) == "Bilen har laddat klart"
    assert words.tv_line("en", {"hint": {"kind": "cheap"}}).endswith("power is cheap now")
    assert words.tv_line("en", {"today": {"band": "more", "percent": 30}}) == (
        "Using more power than usual today (+30%)"
    )
    assert words.tv_line("ar", {"hint": {"kind": "solar"}}) == words.WORDS["ar"]["solar"]
    assert words.tv_line("fr", {"hint": {"kind": "solar"}}) == words.WORDS["en"]["solar"]
    assert words.tv_line("en", {"today": {"band": "about", "percent": 3}}) is None
    assert words.tv_line("en", {}) is None
    for table in words.WORDS.values():
        assert set(table) == set(words.WORDS["en"])


def test_the_settings_refuse_a_wrong_pick() -> None:
    assert EnergySettings(
        entities={"price": "input_number.tariff", "car_charging": "binary_sensor.c"}
    ).entities
    for bad in ({"solar_power": "light.x"}, {"nope": "sensor.x"}, {"price": "Sensor.X"}):
        with pytest.raises(ValueError):
            EnergySettings(entities=bad)
    assert EnergySettings(entities={"solar_power": "  "}).entities == {}


# --- the service -------------------------------------------------------------------------------


class _Ha:
    def __init__(self, rows: dict[str, Any]) -> None:
        self.rows = rows
        self.asked: list[str] = []

    async def send_command(self, command: str, **_: Any) -> Any:
        self.asked.append(command)
        return PREFS if command == "energy/get_prefs" else self.rows


class _States:
    def __init__(self, table: dict[str, dict[str, Any]]) -> None:
        self.table = table
        self.held: set[str] = set()

    def get(self, entity_id: str) -> dict[str, Any] | None:
        return self.table.get(entity_id)

    async def acquire(self, ids: Any, wait_timeout: float = 2.0) -> None:
        self.held |= set(ids)

    async def release(self, ids: Any) -> None:
        self.held -= set(ids)


def _service(
    on: bool, table: dict[str, dict[str, Any]], now: datetime, monkeypatch: pytest.MonkeyPatch
):
    ctx = SimpleNamespace(ha=_Ha({}), states=_States(table), registry=None, store=None)
    service = EnergyService(ctx, clock=lambda: now)
    monkeypatch.setattr(EnergyService, "on", lambda self: on)
    monkeypatch.setattr(
        EnergyService,
        "settings",
        lambda self: EnergySettings(
            entities={"car_charging": "sensor.car_charging"}, car_name="Model 3"
        ),
    )
    return ctx, service


def test_the_service_says_nothing_and_holds_nothing_while_off(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    now = datetime(2026, 12, 29, 12, 0).astimezone()
    ctx, service = _service(False, {}, now, monkeypatch)
    asyncio.run(service.refresh())
    assert service.snapshot() == {"on": False}
    assert asyncio.run(service.for_brief()) is None
    assert service.tv_line("en") is None
    assert ctx.ha.asked == [] and ctx.states.held == set()


def test_the_service_reads_holds_and_tells_the_tvs_when_the_line_changes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    now = datetime(2026, 12, 29, 12, 0).astimezone()
    table = {
        "sensor.grid_power": st(-1500, "W"),
        "sensor.solar_power": st(4000, "W"),
        "sensor.bat_power": st(0, "W"),
        "sensor.car_charging": {"state": "charging", "last_changed": now.isoformat()},
    }
    ctx, service = _service(True, table, now, monkeypatch)
    pushed: list[int] = []

    async def push() -> None:
        pushed.append(1)

    service.on_change(push)
    asyncio.run(service.refresh())
    assert {
        "sensor.grid_power",
        "sensor.solar_power",
        "sensor.bat_power",
        "sensor.car_charging",
    } <= ctx.states.held
    said = service.snapshot()
    assert said["power"]["house"] == 2500 and said["hint"] == {"kind": "solar", "spare_w": 1500}
    assert "car" not in said
    asyncio.run(service.tick())
    assert pushed == []  # the first look is a baseline
    table["sensor.car_charging"] = {"state": "complete", "last_changed": now.isoformat()}
    asyncio.run(service.tick())
    assert pushed == [1]
    assert service.tv_line("en") == {"text": "Model 3 is done charging"}
    asyncio.run(service.tick())
    assert pushed == [1]
