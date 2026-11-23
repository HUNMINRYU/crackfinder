from datetime import UTC, datetime, timedelta
from pathlib import Path

from apps.api.models import Position
from apps.edge.markers import MarkerTable, Sighting, interpolate, position_from_sightings

TABLE = MarkerTable(100.0, {3: 1.5, 4: 2.0})


def test_nearest_known_marker_sets_position_behind_it():
    sightings = [Sighting(4, 32.0, 1280), Sighting(3, 64.0, 1280), Sighting(9, 200.0, 1280)]
    position = position_from_sightings(sightings, TABLE, hfov_deg=90.0)
    assert position == Position(s_m=0.5, source="marker", est_error_m=0.3)


def test_unknown_markers_give_no_position():
    assert position_from_sightings([Sighting(9, 64.0, 1280)], TABLE) is None
    assert position_from_sightings([], TABLE) is None


def test_position_is_clamped_at_entrance():
    position = position_from_sightings([Sighting(3, 16.0, 1280)], TABLE, hfov_deg=90.0)
    assert position is not None and position.s_m == 0.0


def test_interpolation_fills_only_between_marker_fixes():
    t0 = datetime(2026, 11, 2, tzinfo=UTC)
    fix0 = Position(s_m=0.0, source="marker", est_error_m=0.1)
    fix1 = Position(s_m=1.0, source="marker", est_error_m=0.1)
    wheel = Position(s_m=0.8, source="wheel", est_error_m=0.2)
    samples = [(t0 - timedelta(seconds=1), None), (t0, fix0), (t0 + timedelta(seconds=5), None),
               (t0 + timedelta(seconds=8), wheel), (t0 + timedelta(seconds=10), fix1),
               (t0 + timedelta(seconds=11), None)]
    result = interpolate(samples)
    assert result[0] is None and result[-1] is None
    assert result[2] == Position(s_m=0.5, source="interpolated", est_error_m=0.6)
    assert result[3] == wheel


def test_table_round_trip(tmp_path: Path):
    path = tmp_path / "table.json"
    TABLE.dump(path)
    assert MarkerTable.load(path) == TABLE
