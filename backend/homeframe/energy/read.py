"""Energy on the screens (#347), the pure part: what Home Assistant's energy
settings name, and what the screens may say from the states and statistics.

Nothing here calls Home Assistant (energy/service.py does). Every function
answers None, or leaves a key out, when what it would say is not known: the
screens show nothing rather than a zero or a guess.

**Power now.** Home Assistant's energy settings name a power sensor per
source where the house set one (`stat_rate` on the grid's `power` entries, on
a solar source and on a battery). The grid's is positive while the house takes
power and negative while it sends power out; a battery's is positive while it
discharges. A grid entry may instead name two sensors (`stat_rate_from`, in;
`stat_rate_to`, out) or say it is inverted. The house's use is then the grid
plus the solar plus the battery, only when every one of them reads.

**Today against a normal day.** From the recorder's hourly statistics: the
hours of today that are complete, against the same hours of each of the last
seven days. "Used" is what Home Assistant's energy dashboard calls the
house's consumption: from the grid, plus the solar made, less what went back
to the grid, plus what the battery gave, less what it took. Said only with at
least three earlier days to go by and two hours of today.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from homeframe.ha.entity_ids import valid_entity_id

_GONE = {"", "unknown", "unavailable", "none"}
#: Today against the normal day: within this share of it is "about normal".
ABOUT = 0.15
#: The earlier days a normal day needs, and the hours of today.
MIN_DAYS = 3
MIN_HOURS = 2
DAYS_BACK = 7
#: "The car's done charging" is said this long after it finished, at most.
CAR_DONE_FOR = timedelta(hours=12)
#: A car's charge at or over this, once charging stops, is a full charge.
CAR_FULL = 80
#: Charging states that mean the charge has finished (Tesla, Easee, Wallbox,
#: OpenEVSE, go-eCharger, Zaptec, Kia/Hyundai ...), as words after
#: lowercasing and joining with underscores.
_DONE = re.compile(
    r"(^|_)(complete|completed|charged|fully_charged|full|finished|done|end_of_charge)$"
)
_NOT_DONE = re.compile(r"(^|_)(not|un|dis)")
#: A car's cable states that mean unplugged.
_UNPLUGGED = {"off", "disconnected", "unplugged", "not_connected", "no_vehicle", "available"}
#: Tariff sensors' own price level (Tibber, Octopus via the Octopus Energy integration).
_CHEAP_LEVELS = {"very_cheap", "cheap", "low", "very_low"}
#: A tariff sensor's list of today's prices, by the attribute each integration uses.
_TODAY_LISTS = ("today", "raw_today", "prices_today", "today_prices", "rates", "prices")
_PRICE_KEYS = ("value", "price", "total", "value_inc_vat", "price_per_kwh")


# --- reading a state ------------------------------------------------------------


def number(state: Mapping[str, Any] | None) -> float | None:
    """A state's number, or None (unknown, unavailable, not a number)."""
    if not state:
        return None
    raw = str(state.get("state") or "").strip().lower()
    if raw in _GONE:
        return None
    try:
        value = float(raw)
    except ValueError:
        return None
    return value if value == value else None


def watts(state: Mapping[str, Any] | None) -> float | None:
    """A power sensor's reading in watts, by its unit (W, kW, MW)."""
    value = number(state)
    if value is None:
        return None
    unit = str(((state or {}).get("attributes") or {}).get("unit_of_measurement") or "W").strip()
    scale = {"w": 1, "kw": 1000, "mw": 1_000_000}.get(unit.lower())
    return None if scale is None else value * scale


def percent(state: Mapping[str, Any] | None) -> int | None:
    value = number(state)
    if value is None or not 0 <= value <= 100:
        return None
    return round(value)


def _words(state: Mapping[str, Any] | None) -> str:
    raw = str((state or {}).get("state") or "").strip().lower()
    return re.sub(r"[^a-z0-9]+", "_", raw).strip("_")


# --- Home Assistant's energy settings --------------------------------------------


@dataclass(frozen=True)
class GridRate:
    """One of the grid's power sensors: signed (in positive), inverted, or a pair."""

    signed: str = ""
    inverted: bool = False
    into: str = ""
    out: str = ""


@dataclass(frozen=True)
class Prefs:
    """What Home Assistant's energy settings name."""

    imports: tuple[str, ...] = ()
    exports: tuple[str, ...] = ()
    solar: tuple[str, ...] = ()
    battery_out: tuple[str, ...] = ()
    battery_in: tuple[str, ...] = ()
    grid_rates: tuple[GridRate, ...] = ()
    solar_rates: tuple[str, ...] = ()
    battery_rates: tuple[str, ...] = ()
    prices: tuple[str, ...] = ()

    @property
    def configured(self) -> bool:
        return bool(self.imports)

    @property
    def has_solar(self) -> bool:
        return bool(self.solar or self.solar_rates)

    @property
    def has_battery(self) -> bool:
        return bool(self.battery_out or self.battery_in or self.battery_rates)


_STAT_RE = re.compile(r"^[a-z][a-z0-9_]*:[a-z0-9_]+$")


def _stat(value: Any) -> str:
    """An entity id or an external statistic (`source:id`), else ""."""
    return (
        value
        if isinstance(value, str) and (valid_entity_id(value) or _STAT_RE.match(value))
        else ""
    )


def _entity(value: Any) -> str:
    return value if valid_entity_id(value) else ""


def _rate_of(entry: Mapping[str, Any]) -> GridRate | None:
    config = entry.get("power_config") if isinstance(entry.get("power_config"), Mapping) else entry
    signed = _entity(config.get("stat_rate"))
    inverted_id = _entity(config.get("stat_rate_inverted"))
    into = _entity(config.get("stat_rate_from"))
    out = _entity(config.get("stat_rate_to"))
    if inverted_id:
        return GridRate(signed=inverted_id, inverted=True)
    if signed:
        return GridRate(signed=signed, inverted=config.get("stat_rate_inverted") is True)
    if into or out:
        return GridRate(into=into, out=out)
    return None


def parse_prefs(prefs: Mapping[str, Any] | None) -> Prefs:
    """`energy/get_prefs`, read defensively: a key a Home Assistant release
    does not send is simply not there."""
    imports: list[str] = []
    exports: list[str] = []
    solar: list[str] = []
    battery_out: list[str] = []
    battery_in: list[str] = []
    grid_rates: list[GridRate] = []
    solar_rates: list[str] = []
    battery_rates: list[str] = []
    prices: list[str] = []
    for source in (prefs or {}).get("energy_sources") or []:
        if not isinstance(source, Mapping):
            continue
        kind = source.get("type")
        if kind == "grid":
            for flow in source.get("flow_from") or []:
                if isinstance(flow, Mapping):
                    if _stat(flow.get("stat_energy_from")):
                        imports.append(flow["stat_energy_from"])
                    if _entity(flow.get("entity_energy_price")):
                        prices.append(flow["entity_energy_price"])
            for flow in source.get("flow_to") or []:
                if isinstance(flow, Mapping) and _stat(flow.get("stat_energy_to")):
                    exports.append(flow["stat_energy_to"])
            # Home Assistant 2026.12 sends a grid source flat instead of nested
            # in flow_from and flow_to. Read both shapes.
            if _stat(source.get("stat_energy_from")):
                imports.append(source["stat_energy_from"])
            if _entity(source.get("entity_energy_price")):
                prices.append(source["entity_energy_price"])
            if _stat(source.get("stat_energy_to")):
                exports.append(source["stat_energy_to"])
            for entry in source.get("power") or []:
                rate = _rate_of(entry) if isinstance(entry, Mapping) else None
                if rate is not None:
                    grid_rates.append(rate)
            rate = _rate_of(source)
            if rate is not None and not source.get("power"):
                grid_rates.append(rate)
        elif kind == "solar":
            if _stat(source.get("stat_energy_from")):
                solar.append(source["stat_energy_from"])
            if _entity(source.get("stat_rate")):
                solar_rates.append(source["stat_rate"])
        elif kind == "battery":
            if _stat(source.get("stat_energy_from")):
                battery_out.append(source["stat_energy_from"])
            if _stat(source.get("stat_energy_to")):
                battery_in.append(source["stat_energy_to"])
            rate = _rate_of(source)
            if rate is not None and rate.signed:
                # A battery's power: positive while it gives power to the house.
                battery_rates.append(rate.signed)
    dedupe = lambda items: tuple(dict.fromkeys(items))  # noqa: E731
    return Prefs(
        imports=dedupe(imports),
        exports=dedupe(exports),
        solar=dedupe(solar),
        battery_out=dedupe(battery_out),
        battery_in=dedupe(battery_in),
        grid_rates=tuple(dict.fromkeys(grid_rates)),
        solar_rates=dedupe(solar_rates),
        battery_rates=dedupe(battery_rates),
        prices=dedupe(prices),
    )


# --- the roles -----------------------------------------------------------------------


@dataclass
class Roles:
    """The sensors each line reads; an empty role has no line."""

    house_power: str = ""
    grid_power: str = ""
    grid_export: str = ""
    solar_power: str = ""
    battery_level: str = ""
    price: str = ""
    car_charging: str = ""
    car_battery: str = ""
    car_cable: str = ""
    car_name: str = ""
    # From the energy settings, when nothing was picked by hand.
    grid_rates: tuple[GridRate, ...] = ()
    solar_rates: tuple[str, ...] = ()
    battery_rates: tuple[str, ...] = ()
    has_solar: bool = False
    has_battery: bool = False
    #: Which roles were picked by hand.
    picked: set[str] = field(default_factory=set)

    def entities(self) -> set[str]:
        """Every entity a line reads: what the service holds."""
        out = {
            self.house_power,
            self.grid_power,
            self.grid_export,
            self.solar_power,
            self.battery_level,
            self.price,
            self.car_charging,
            self.car_battery,
            self.car_cable,
        }
        for rate in self.grid_rates:
            out |= {rate.signed, rate.into, rate.out}
        out |= set(self.solar_rates) | set(self.battery_rates)
        return {e for e in out if e}


def battery_level_of(prefs: Prefs, entities: Iterable[Any]) -> str:
    """The home battery's charge (%), found on the device of a battery the
    energy settings name; "" when there is no such sensor."""
    if not prefs.has_battery:
        return ""
    entities = list(entities)
    named = set(prefs.battery_out) | set(prefs.battery_in) | set(prefs.battery_rates)
    devices = {
        getattr(e, "device_id", None) for e in entities if getattr(e, "entity_id", "") in named
    }
    devices.discard(None)
    found = sorted(
        e.entity_id
        for e in entities
        if getattr(e, "device_id", None) in devices
        and getattr(e, "domain", "") == "sensor"
        and getattr(e, "device_class", None) == "battery"
        and getattr(e, "unit_of_measurement", None) in (None, "%")
        and not getattr(e, "disabled", False)
    )
    return found[0] if found else ""


def resolve(
    prefs: Prefs,
    picked: Mapping[str, str],
    *,
    battery_level: str = "",
    car: Mapping[str, str] | None = None,
) -> Roles:
    """The roles: picked by hand first, else the energy settings', else found."""
    car = car or {}
    roles = Roles(
        grid_rates=prefs.grid_rates,
        solar_rates=prefs.solar_rates,
        battery_rates=prefs.battery_rates,
        has_solar=prefs.has_solar or bool(picked.get("solar_power")),
        has_battery=prefs.has_battery or bool(picked.get("battery_level")),
        battery_level=battery_level,
        price=prefs.prices[0] if len(prefs.prices) == 1 else "",
        car_charging=car.get("charging", ""),
        car_battery=car.get("battery", ""),
        car_cable=car.get("cable", ""),
        car_name=car.get("name", ""),
    )
    for role, entity_id in picked.items():
        if entity_id and hasattr(roles, role):
            setattr(roles, role, entity_id)
            roles.picked.add(role)
    if (
        "car_charging" in roles.picked
        and "car_battery" not in roles.picked
        and car.get("charging") != roles.car_charging
    ):
        # Another car's charger than the one found: not that car's cable, charge or name.
        roles.car_cable = roles.car_battery = roles.car_name = ""
    return roles


# --- power now -------------------------------------------------------------------------


def grid_now(roles: Roles, states: Callable[[str], Mapping[str, Any] | None]) -> float | None:
    """The grid now in watts, positive in; None unless every grid sensor reads."""
    if roles.grid_power:
        return watts(states(roles.grid_power))
    if not roles.grid_rates:
        return None
    total = 0.0
    for rate in roles.grid_rates:
        if rate.signed:
            value = watts(states(rate.signed))
            if value is None:
                return None
            total += -value if rate.inverted else value
        else:
            into = watts(states(rate.into)) if rate.into else 0.0
            out = watts(states(rate.out)) if rate.out else 0.0
            if into is None or out is None:
                return None
            total += into - out
    return total


def _sum(ids: Iterable[str], states: Callable[[str], Mapping[str, Any] | None]) -> float | None:
    ids = [i for i in ids if i]
    if not ids:
        return None
    values = [watts(states(i)) for i in ids]
    return None if any(v is None for v in values) else sum(values)  # type: ignore[misc]


def power_now(roles: Roles, states: Callable[[str], Mapping[str, Any] | None]) -> dict[str, int]:
    """What reads now, in whole watts: `house`, `grid` (+ in, - out), `export`,
    `solar`, `battery` (+ giving); each only when its sensors read."""
    out: dict[str, int] = {}
    grid = grid_now(roles, states)
    solar = _sum([roles.solar_power] if roles.solar_power else roles.solar_rates, states)
    battery = _sum(roles.battery_rates, states)
    export = watts(states(roles.grid_export)) if roles.grid_export else None
    if export is None and grid is not None and grid < 0:
        export = -grid
    elif export is None and grid is not None and (roles.has_solar or roles.has_battery):
        export = 0.0
    house = watts(states(roles.house_power)) if roles.house_power else None
    if house is None and grid is not None:
        # Every source the house has must read, or the sum is not the house.
        missing_solar = roles.has_solar and solar is None
        missing_battery = bool(roles.battery_rates) and battery is None
        if not missing_solar and not missing_battery:
            house = grid + (solar or 0.0) + (battery or 0.0)
    for key, value in (
        ("house", house),
        ("grid", grid),
        ("export", export),
        ("solar", solar),
        ("battery", battery),
    ):
        if value is not None:
            out[key] = round(value)
    if "house" in out and out["house"] < 0:
        # A sensor out of step with the others: no house figure rather than a negative one.
        del out["house"]
    if "solar" in out and out["solar"] < 0:
        out["solar"] = 0
    return out


# --- today against a normal day -------------------------------------------------------


def _changes(rows: Iterable[Any] | None) -> dict[datetime, float]:
    """Each hour's increase, by the hour's start (local), from statistics rows."""
    out: dict[datetime, float] = {}
    previous: float | None = None
    for row in rows or []:
        if not isinstance(row, Mapping):
            continue
        start = _when(row.get("start"))
        change = row.get("change")
        total = row.get("sum")
        if change is None and total is not None:
            change = None if previous is None else float(total) - previous
        if total is not None:
            previous = float(total)
        if start is None or change is None:
            continue
        out[start] = out.get(start, 0.0) + float(change)
    return out


def _when(value: Any) -> datetime | None:
    if isinstance(value, int | float):
        # Milliseconds since the epoch (the recorder's newer answers).
        return datetime.fromtimestamp(value / 1000).astimezone()
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value).astimezone()
        except ValueError:
            return None
    return None


def hourly_use(prefs: Prefs, rows: Mapping[str, Any]) -> dict[datetime, float]:
    """The house's use each hour (kWh): from the grid, plus solar, less what
    went out, plus the battery's out, less its in."""
    signs = (
        [(i, 1) for i in prefs.imports]
        + [(i, 1) for i in prefs.solar]
        + [(i, -1) for i in prefs.exports]
        + [(i, 1) for i in prefs.battery_out]
        + [(i, -1) for i in prefs.battery_in]
    )
    out: dict[datetime, float] = {}
    for stat, sign in signs:
        for start, change in _changes(rows.get(stat)).items():
            out[start] = out.get(start, 0.0) + sign * change
    return out


def hourly_of(ids: Iterable[str], rows: Mapping[str, Any]) -> dict[datetime, float]:
    out: dict[datetime, float] = {}
    for stat in ids:
        for start, change in _changes(rows.get(stat)).items():
            out[start] = out.get(start, 0.0) + change
    return out


def _span(hours: Mapping[datetime, float], start: datetime, count: int) -> float | None:
    """The sum of `count` hours from `start`; None when any of them is missing."""
    total = 0.0
    for i in range(count):
        at = start + timedelta(hours=i)
        value = next((v for k, v in hours.items() if abs((k - at).total_seconds()) < 60), None)
        if value is None:
            return None
        total += value
    return total


def _midnight(moment: datetime) -> datetime:
    return moment.replace(hour=0, minute=0, second=0, microsecond=0)


def band(used: float, normal: float) -> tuple[str, int]:
    """("about" | "more" | "less", how far from normal in whole percent)."""
    if normal <= 0:
        return ("about", 0) if used <= 0 else ("more", 100)
    share = used / normal - 1
    if abs(share) <= ABOUT:
        return "about", round(abs(share) * 100)
    return ("more" if share > 0 else "less"), round(abs(share) * 100)


def today_against_normal(hours: Mapping[datetime, float], now: datetime) -> dict[str, Any] | None:
    """Today's complete hours against the same hours of the days before:
    `{used_kwh, normal_kwh, hours, band, percent, days}`, or None."""
    today = _midnight(now)
    done = int((now - today).total_seconds() // 3600)
    if done < MIN_HOURS:
        return None
    used = _span(hours, today, done)
    if used is None:
        return None
    earlier = [
        v
        for d in range(1, DAYS_BACK + 1)
        if (v := _span(hours, _midnight(today - timedelta(days=d)), done)) is not None
    ]
    if len(earlier) < MIN_DAYS:
        return None
    normal = sum(earlier) / len(earlier)
    said, by = band(used, normal)
    return {
        "used_kwh": round(used, 1),
        "normal_kwh": round(normal, 1),
        "hours": done,
        "band": said,
        "percent": by,
        "days": len(earlier),
    }


def yesterday_against_normal(
    hours: Mapping[datetime, float], now: datetime, solar: Mapping[datetime, float] | None = None
) -> dict[str, Any] | None:
    """Yesterday's whole day against the days before it, for the morning
    brief: `{used_kwh, normal_kwh, band, percent, solar_kwh?}`, or None."""
    yesterday = _midnight(now) - timedelta(days=1)
    used = _span(hours, yesterday, 24)
    if used is None:
        return None
    earlier = [
        v
        for d in range(1, DAYS_BACK)
        if (v := _span(hours, yesterday - timedelta(days=d), 24)) is not None
    ]
    out: dict[str, Any] = {"used_kwh": round(used, 1)}
    if len(earlier) >= MIN_DAYS:
        normal = sum(earlier) / len(earlier)
        said, by = band(used, normal)
        out.update(normal_kwh=round(normal, 1), band=said, percent=by)
    if solar:
        made = _span(solar, yesterday, 24)
        if made is not None and made > 0:
            out["solar_kwh"] = round(made, 1)
    return out


# --- a good time to run the dishwasher -------------------------------------------------


def _price_list(attributes: Mapping[str, Any]) -> list[float]:
    for key in _TODAY_LISTS:
        values = attributes.get(key)
        if not isinstance(values, list) or len(values) < 4:
            continue
        out: list[float] = []
        for item in values:
            if isinstance(item, Mapping):
                item = next((item[k] for k in _PRICE_KEYS if k in item), None)
            try:
                out.append(float(item))  # type: ignore[arg-type]
            except (TypeError, ValueError):
                continue
        if len(out) >= 4:
            return out
    return []


def cheap_now(state: Mapping[str, Any] | None, cheap_below: float | None) -> bool | None:
    """Whether power is cheap now: under the house's own price, else the
    tariff's own level, else in the cheapest quarter of today's prices. None:
    not known (no price, or nothing to judge it by)."""
    price = number(state)
    if price is None:
        return None
    if cheap_below is not None:
        return price <= cheap_below
    attributes = (state or {}).get("attributes") or {}
    level = str(attributes.get("price_level") or attributes.get("level") or "").strip().lower()
    if level:
        return level in _CHEAP_LEVELS
    prices = sorted(_price_list(attributes))
    if not prices:
        return None
    low, high = prices[0], prices[-1]
    if high - low < max(abs(high), abs(low)) * 0.2:
        # A flat day: nothing is cheaper than anything else.
        return False
    quarter = prices[max(0, len(prices) // 4 - 1)]
    return price <= quarter


def good_time(
    power: Mapping[str, int],
    *,
    spare_w: int,
    cheap: bool | None,
    price: float | None = None,
    unit: str = "",
) -> dict[str, Any] | None:
    """ "Good time to run the dishwasher or laundry": solar to spare, else
    cheap power. `{kind: "solar", spare_w}` or `{kind: "cheap", price?, unit?}`."""
    spare = power.get("export")
    if spare is None and "solar" in power and "house" in power:
        spare = power["solar"] - power["house"]
    if spare is not None and spare >= spare_w:
        return {"kind": "solar", "spare_w": int(spare)}
    if cheap:
        out: dict[str, Any] = {"kind": "cheap"}
        if price is not None:
            out.update(price=round(price, 4), unit=unit)
        return out
    return None


# --- the car --------------------------------------------------------------------------


def car_done(
    charging: Mapping[str, Any] | None,
    *,
    battery: Mapping[str, Any] | None = None,
    cable: Mapping[str, Any] | None = None,
    was_charging: bool = False,
    now: datetime | None = None,
) -> bool:
    """Whether the car has finished charging and is still plugged in: its
    charger says the charge is complete, or (a charging on/off sensor) it was
    seen charging, stopped, and is at least CAR_FULL % full. Not said once it
    is unplugged, or CAR_DONE_FOR after it finished."""
    if not charging or str(charging.get("state") or "").strip().lower() in _GONE:
        return False
    if cable is not None and unplugged(cable):
        return False
    now = now or datetime.now().astimezone()
    changed = _when(charging.get("last_changed"))
    if changed is not None and now - changed > CAR_DONE_FOR:
        return False
    said = _words(charging)
    if _DONE.search(said) and not _NOT_DONE.search(said):
        return True
    if said == "off" and was_charging:
        level = percent(battery)
        return level is not None and level >= CAR_FULL
    return False


def unplugged(cable: Mapping[str, Any] | None) -> bool:
    """A car's cable sensor says it is not plugged in."""
    return _words(cable) in _UNPLUGGED


def is_charging(charging: Mapping[str, Any] | None) -> bool:
    said = _words(charging)
    return said in ("on", "charging") or said.endswith("_charging") and not _NOT_DONE.search(said)
