"""Tests for team view helpers."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from fpl.team import (
    next_fixture_info,
    squad_club_counts,
    squad_position_counts,
    status_text,
)


class FakeStore:
    def __init__(self, fixtures, teams):
        self._fixtures = fixtures
        self._teams = teams

    def upcoming_fixtures(self, team_id, from_event, limit=1):
        return [
            f for f in self._fixtures
            if from_event <= f["event"]
            and team_id in (f["team_h"], f["team_a"])
        ][:limit]

    def team_by_id(self, team_id):
        return self._teams.get(team_id)


def _fixture(event, home, away, home_diff=2, away_diff=4):
    return {
        "event": event,
        "team_h": home,
        "team_a": away,
        "team_h_difficulty": home_diff,
        "team_a_difficulty": away_diff,
        "kickoff_time": "2026-12-19T15:00:00Z",
    }


class TestNextFixtureInfo(unittest.TestCase):
    def setUp(self):
        self.teams = {1: {"short_name": "ARS"}, 2: {"short_name": "CHE"}}

    def test_home_fixture(self):
        store = FakeStore([_fixture(16, 1, 2)], self.teams)
        info = next_fixture_info(store, {"team": 1}, 16)
        self.assertEqual(info["opponent"], "CHE")
        self.assertTrue(info["home"])
        self.assertEqual(info["difficulty"], 2)
        self.assertEqual(info["event"], 16)

    def test_away_fixture_uses_away_difficulty(self):
        store = FakeStore([_fixture(16, 1, 2)], self.teams)
        info = next_fixture_info(store, {"team": 2}, 16)
        self.assertEqual(info["opponent"], "ARS")
        self.assertFalse(info["home"])
        self.assertEqual(info["difficulty"], 4)

    def test_no_fixture_returns_none(self):
        store = FakeStore([_fixture(16, 1, 2)], self.teams)
        self.assertIsNone(next_fixture_info(store, {"team": 1}, 17))

    def test_no_player_returns_none(self):
        store = FakeStore([], self.teams)
        self.assertIsNone(next_fixture_info(store, None, 16))

    def test_unknown_opponent_shows_question_mark(self):
        store = FakeStore([_fixture(16, 1, 99)], self.teams)
        info = next_fixture_info(store, {"team": 1}, 16)
        self.assertEqual(info["opponent"], "?")


class TestStatusText(unittest.TestCase):
    def test_available(self):
        self.assertEqual(status_text({"status": "a", "news": ""}), "available")

    def test_missing_status_defaults_to_available(self):
        self.assertEqual(status_text({}), "available")

    def test_news_wins_over_label(self):
        player = {"status": "i", "news": "Hamstring injury - 75% chance"}
        self.assertEqual(status_text(player), "Hamstring injury - 75% chance")

    def test_labels(self):
        self.assertEqual(status_text({"status": "i", "news": ""}), "injured")
        self.assertEqual(status_text({"status": "d", "news": " "}), "doubtful")
        self.assertEqual(status_text({"status": "s", "news": ""}), "suspended")
        self.assertEqual(status_text({"status": "u", "news": ""}), "unavailable")

    def test_no_player(self):
        self.assertEqual(status_text(None), "no live data")


class TestSquadCounts(unittest.TestCase):
    def setUp(self):
        self.squad = [
            {"position": "GK", "team_short": "ARS"},
            {"position": "DEF", "team_short": "ARS"},
            {"position": "DEF", "team_short": "CHE"},
            {"position": "MID", "team_short": "CHE"},
            {"position": "MID", "team_short": None},
            {"position": "FWD", "team_short": "LIV"},
        ]

    def test_position_counts(self):
        self.assertEqual(
            squad_position_counts(self.squad),
            {"GK": 1, "DEF": 2, "MID": 2, "FWD": 1},
        )

    def test_club_counts_skip_missing_club(self):
        self.assertEqual(
            squad_club_counts(self.squad),
            {"ARS": 2, "CHE": 2, "LIV": 1},
        )

    def test_empty_squad(self):
        self.assertEqual(
            squad_position_counts([]),
            {"GK": 0, "DEF": 0, "MID": 0, "FWD": 0},
        )
        self.assertEqual(squad_club_counts([]), {})


if __name__ == "__main__":
    unittest.main()
