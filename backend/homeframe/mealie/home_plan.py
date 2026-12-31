"""The household's own meal plan (#398): a dish a day, kept on this server.

For a house with no Mealie. The admin sets a dish for a day (Household →
Meals), with a recipe link if it likes; the screens read it through the same
routes and the same shapes as Mealie's plan (api/mealplan.py), so the Meals
page, tonight's dinner on the glance and the calendar feed show it with no
code of their own. A Mealie that is connected wins: its plan is the house's,
and this one is left as it was, unread.

Opt-in (`home_meal_plan` in the feature registry): off until somebody plans a
dish, and the Features page's switch turns it off again. One record holds
every day; days long past are dropped as the plan is written, so it never
grows.
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any
from urllib.parse import urlsplit

from homeframe.core.logging import get_logger
from homeframe.storage.json_store import RecordNotFound, StorageError

log = get_logger(__name__)

FEATURE = "home_meal_plan"
COLLECTION = "home_meals"
RECORD_ID = "plan"
#: A dish's name, as long as a wall can say it.
MAX_TITLE = 120
MAX_URL = 500
#: Days kept behind today: last week's dinners are still there to look back on.
KEEP_PAST_DAYS = 31
#: How far ahead a dish can be planned.
MAX_AHEAD_DAYS = 366


class PlanError(ValueError):
    """A dish or a link the plan does not take; the message says why."""


def clean_url(value: str) -> str:
    """A recipe link: an http(s) address with a host, or nothing."""
    url = (value or "").strip()
    if not url:
        return ""
    if len(url) > MAX_URL or any(ch.isspace() for ch in url):
        raise PlanError("The recipe link is not a web address.")
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.netloc:
        raise PlanError("The recipe link starts with http:// or https://.")
    return url


def entry(day: str, title: str, url: str = "") -> dict[str, Any]:
    """One day's dish as a meal-plan entry, the shape Mealie's are given
    (mealie/mealplan.py `normalise_entry`), and its link."""
    return {
        "id": f"home:{day}",
        "date": day,
        "slot": "dinner",
        "title": title,
        "note": "",
        "recipe": None,
        "url": url,
    }


class HomePlan:
    def __init__(self, ctx: Any) -> None:
        self._col = ctx.store.collection(COLLECTION, revisions=False)

    def _days(self) -> dict[str, dict[str, str]]:
        try:
            record = self._col.get(RECORD_ID)
        except (RecordNotFound, StorageError):
            return {}
        days = record.get("days")
        return dict(days) if isinstance(days, dict) else {}

    def entries(self, start: date, end: date) -> list[dict[str, Any]]:
        """The planned days from `start` to `end`, both included, in order."""
        first, last = start.isoformat(), end.isoformat()
        out = []
        for day, dish in sorted(self._days().items()):
            if first <= day <= last and isinstance(dish, dict) and dish.get("title"):
                out.append(entry(day, str(dish["title"]), str(dish.get("url") or "")))
        return out

    def set_day(
        self, day: date, title: str, url: str = "", *, today: date | None = None
    ) -> dict[str, Any] | None:
        """Plan `title` for `day` (an empty title clears the day). Returns the
        day's entry, or None when it was cleared."""
        today = today or date.today()
        if day < today - timedelta(days=KEEP_PAST_DAYS) or day > today + timedelta(
            days=MAX_AHEAD_DAYS
        ):
            raise PlanError("That day is too far from today.")
        name = " ".join((title or "").split())
        if len(name) > MAX_TITLE:
            raise PlanError(f"A dish's name is at most {MAX_TITLE} characters.")
        link = clean_url(url) if name else ""
        oldest = (today - timedelta(days=KEEP_PAST_DAYS)).isoformat()
        days = {d: v for d, v in self._days().items() if d >= oldest}
        key = day.isoformat()
        if name:
            days[key] = {"title": name, "url": link}
        else:
            days.pop(key, None)
        self._col.put(RECORD_ID, {"days": days})
        log.info("home_meal_planned", day=key, cleared=not name)
        return entry(key, name, link) if name else None


def plan_of(ctx: Any) -> HomePlan:
    held = getattr(ctx, "_home_meal_plan", None)
    if held is None:
        held = HomePlan(ctx)
        ctx._home_meal_plan = held  # noqa: SLF001
    return held


def enabled(ctx: Any) -> bool:
    """Whether the household switched its own plan on."""
    from homeframe.features.gates import feature_on

    try:
        return feature_on(ctx, FEATURE)
    except Exception:  # noqa: BLE001 - unknown is off: this feature is opt-in
        log.exception("home_meal_plan_switch_unreadable")
        return False


def in_use(ctx: Any) -> bool:
    """Whether the screens read this plan: it is on, and no Mealie is connected."""
    return not ctx.mealie_config.is_configured and enabled(ctx)
