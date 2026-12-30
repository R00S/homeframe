"""The household's game settings: what the Kids' quiz pays, each child's level,
and whether games on a TV count as a kid's TV time.

Set by a grown-up in the admin (Household → Chores → Games). Nothing pays
until they set it: every amount starts at zero.
"""

from __future__ import annotations

from pydantic import BaseModel, Field, field_validator

from homeframe.chores.model import PERSON_REF_PATTERN


class GameSettings(BaseModel):
    #: Chore points a kid earns for each right answer in a finished quiz; 0: none.
    points_per_right: int = Field(default=0, ge=0, le=10)
    #: The most game points one kid can earn in a day, all quizzes together.
    daily_points: int = Field(default=10, ge=0, le=100)
    #: TV minutes for a passed quiz (`pass_percent` right), once a day; 0: none.
    tv_minutes: int = Field(default=0, ge=0, le=120)
    pass_percent: int = Field(default=80, ge=50, le=100)
    #: Each kid's quiz level (1 easiest to 4); a kid not here plays the level
    #: the screen picks.
    levels: dict[str, int] = Field(default_factory=dict, max_length=64)
    #: On Homeframe for TV, time on the Games screen counts as a kid's TV time
    #: (#355): opening it takes the same check as an app (time left, bedtime,
    #: chores first) and its minutes are theirs. Off: games are neither counted
    #: nor stopped by TV time. Off out of the box: it is how Games has always
    #: worked, and the quiz can pay TV minutes, which a game counted against
    #: them would spend as it earns them. Only the TV counts it: walls and
    #: tablets keep no TV time.
    counts_as_tv_time: bool = False
    #: The grown-up who set the amounts (a user id): every payout is theirs.
    set_by: str | None = None

    @field_validator("levels")
    @classmethod
    def _levels(cls, value: dict[str, int]) -> dict[str, int]:
        import re

        for person, level in value.items():
            if not re.match(PERSON_REF_PATTERN, person):
                raise ValueError(f"not a person: {person!r}")
            if level not in (1, 2, 3, 4):
                raise ValueError("a level is 1 to 4")
        return value

    @property
    def pays(self) -> bool:
        return bool(self.points_per_right and self.daily_points) or self.tv_minutes > 0
