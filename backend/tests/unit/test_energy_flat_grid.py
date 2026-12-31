"""Energy prefs: HA 2026.12 sends the grid source flat instead of nested lists."""

from __future__ import annotations

from homeframe.energy import read


def test_reads_flat_grid_shape_current_home_assistant_sends() -> None:
    prefs = read.parse_prefs(
        {
            "energy_sources": [
                {
                    "type": "grid",
                    "stat_energy_from": "sensor.greenely",
                    "stat_cost": None,
                    "entity_energy_price": "sensor.electricity_price",
                    "number_energy_price": None,
                    "stat_energy_to": "sensor.grid_out",
                    "stat_compensation": None,
                    "entity_energy_price_export": None,
                    "number_energy_price_export": None,
                }
            ]
        }
    )
    assert prefs.imports == ("sensor.greenely",)
    assert prefs.exports == ("sensor.grid_out",)
    assert prefs.prices == ("sensor.electricity_price",)
    assert prefs.configured
