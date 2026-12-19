/* Load another manager's team in the browser.
 *
 * The FPL API does not send CORS headers, so a page on GitHub Pages
 * cannot call it directly. The three small entry calls (picks, entry,
 * history) go through this project's own proxy, which fetches the
 * URL and returns the API's JSON. The player data
 * (form, fixtures, prices) comes from this dashboard's own data.json,
 * so only those three calls travel over the proxy. If the proxy is
 * down, or the entry does not exist, the load fails with a plain
 * message and the dashboard keeps showing the default team.
 *
 * The captain and transfer logic here is a port of the Python
 * versions (src/fpl/captain.py and src/fpl/transfers.py): same
 * captain score, same sell score, same replacement rules — one
 * player per club at most three, same position, affordable, not
 * already owned, not injured, at least 90 minutes played.
 *
 * Works in the browser (window.FplForeign) and under node
 * (module.exports) so the same code is tested and shipped.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.FplForeign = api;
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var API_BASE = "https://fantasy.premierleague.com/api/";
  var PROXY = "https://fpl-scout-t3hj.vercel.app/api/fpl?path=";
  var FETCH_TIMEOUT_MS = 20000;
  var RETRY_DELAY_MS = 600;
  var MAX_BANKED_TRANSFERS = 5; /* Five in total: weekly one plus up to four extra banked. Empirical cap — see README "Notes and limits". */
  var MAX_PER_CLUB = 3;

  var CHIP_NAMES = {
    freehit: "free_hit",
    wildcard: "wildcard",
    bbench: "bench_boost",
    "3xc": "triple_captain",
  };

  function round1(x) {
    return Math.round(x * 10) / 10;
  }

  function round2(x) {
    return Math.round(x * 100) / 100;
  }

  /* An entry ID is the number in a team URL on the FPL site, e.g.
   * fantasy.premierleague.com/entry/522419/event/12/ means 522419. */
  function validateEntryId(value) {
    var text = String(value == null ? "" : value).trim();
    if (!/^[0-9]{1,9}$/.test(text)) {
      return {
        ok: false,
        message: "Enter your FPL entry ID — the number in your team URL.",
      };
    }
    return { ok: true, id: parseInt(text, 10) };
  }

  function fetchWithTimeout(url, fetchFn) {
    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, FETCH_TIMEOUT_MS);
    return fetchFn(url, { signal: controller.signal })
      .then(function (res) {
        clearTimeout(timer);
        if (!res.ok) {
          throw new Error("proxy returned HTTP " + res.status);
        }
        return res.json();
      })
      .catch(function (err) {
        clearTimeout(timer);
        if (err && err.name === "AbortError") {
          throw new Error(
            "the public proxy timed out after " +
              Math.round(FETCH_TIMEOUT_MS / 1000) +
              " seconds"
          );
        }
        if (err && /^proxy returned HTTP/.test(err.message || "")) {
          throw err;
        }
        throw new Error("could not reach the public proxy");
      });
  }

  /* One API call through the proxy, retried once after a short
   * pause — the public proxy fails intermittently, and a single
   * retry clears most of those. The proxy wraps the API's JSON
   * as a string in the "contents" field. */
  function fetchViaProxy(path, fetchFn, attempt) {
    var url = PROXY + encodeURIComponent(path);
    return fetchWithTimeout(url, fetchFn)
      .then(function (outer) {
        var inner;
        try {
          inner = outer.contents ? JSON.parse(outer.contents) : outer;
        } catch (err) {
          throw new Error("the proxy did not return FPL data");
        }
        return inner;
      })
      .catch(function (err) {
        if (attempt) throw err;
        return new Promise(function (resolve) {
          setTimeout(resolve, RETRY_DELAY_MS);
        }).then(function () {
          return fetchViaProxy(path, fetchFn, 1);
        });
      });
  }

  /* The three calls a foreign team needs: the current gameweek's
   * picks, the entry (for the bank) and the history (for chips and
   * free transfers). */
  function fetchEntryData(entryId, currentEvent, fetchFn) {
    fetchFn = fetchFn || fetch;
    var picksPath =
      "entry/" + entryId + "/event/" + currentEvent + "/picks/";
    return Promise.all([
      fetchViaProxy(picksPath, fetchFn),
      fetchViaProxy("entry/" + entryId + "/", fetchFn),
      fetchViaProxy("entry/" + entryId + "/history/", fetchFn),
    ]).then(function (parts) {
      var picks = parts[0];
      var entry = parts[1];
      var history = parts[2];
      if (!picks || !Array.isArray(picks.picks)) {
        throw new Error("entry " + entryId + " was not found");
      }
      if (!entry || typeof entry.last_deadline_bank !== "number") {
        throw new Error("entry " + entryId + " was not found");
      }
      return { picks: picks, entry: entry, history: history || {} };
    });
  }

  /* Chip status for a target gameweek. There are two sets: the
   * first expires at the GW19 deadline, a fresh set unlocks in
   * GW20. A chip used in the first set therefore reads
   * "available — 2nd set (1st used GWn)" from GW20 (decisions.js
   * still blocks a Free Hit played in GW19 from repeating in
   * GW20); a chip used in the same half as the target reads
   * "used GWn". Without a gameweek, the target is the week after
   * the last history event. */
  function deriveChips(history, gameweek) {
    var chips = {
      free_hit: "available",
      wildcard: "available",
      bench_boost: "available",
      triple_captain: "available",
    };
    var target = gameweek;
    if (!target) {
      var events = (history.current || []).map(function (e) { return e.event; });
      target = events.length ? Math.max.apply(null, events) + 1 : 1;
    }
    var usedEvents = {};
    (history.chips || []).forEach(function (chip) {
      var name = CHIP_NAMES[chip.name];
      if (name && typeof chip.event === "number") {
        (usedEvents[name] = usedEvents[name] || []).push(chip.event);
      }
    });
    Object.keys(usedEvents).forEach(function (name) {
      var events = usedEvents[name].sort(function (a, b) { return a - b; });
      var sameHalf = events.filter(function (event) {
        return (event <= 19) === (target <= 19);
      });
      if (sameHalf.length) {
        chips[name] = "used GW" + sameHalf[sameHalf.length - 1];
      } else if (target > 19) {
        chips[name] =
          "available — 2nd set (1st used GW" + events[events.length - 1] + ")";
      }
    });
    return chips;
  }

  /* Free transfers for the next gameweek from history. GW1 is
   * unlimited setup (nothing banked; first weekly transfer is
   * GW2), unused transfers roll up to five in total, and a
   * Wildcard/Free Hit week retains the available count unchanged
   * for the following week instead of spending or earning. */
  function deriveFreeTransfers(history) {
    var current = history.current || [];
    if (!current.length) {
      return 1;
    }
    var chipEvents = {};
    (history.chips || []).forEach(function (chip) {
      if (chip.name === "wildcard" || chip.name === "freehit") {
        chipEvents[chip.event] = true;
      }
    });
    var nextAvailable = 1;
    current
      .slice()
      .sort(function (a, b) { return a.event - b.event; })
      .forEach(function (event) {
        if (event.event <= 1) return;
        var available = nextAvailable;
        if (chipEvents[event.event]) {
          nextAvailable = available;
          return;
        }
        var paid = Math.floor((event.event_transfers_cost || 0) / 4);
        var freeUsed = (event.event_transfers || 0) - paid;
        freeUsed = Math.max(0, Math.min(available, freeUsed));
        nextAvailable = Math.min(
          MAX_BANKED_TRANSFERS, available - freeUsed + 1);
      });
    return nextAvailable;
  }

  /* Display status, from the API's status code and news line. */
  function statusText(player) {
    var status = player.status || "a";
    if (status === "a") {
      return "available";
    }
    if (player.news) {
      return player.news;
    }
    var labels = {
      i: "injured",
      d: "doubtful",
      u: "unavailable",
      s: "suspended",
      n: "not available",
    };
    return labels[status] || status;
  }

  /* A missing form or xGI counts as zero, the same default the
   * Python metrics use, rather than printing NaN in the hero. */
  function finiteOrZero(value) {
    return typeof value === "number" && isFinite(value) ? value : 0;
  }

  function captainScore(form, xgi90, difficulty) {
    if (typeof difficulty !== "number" || !isFinite(difficulty)) {
      return 0;
    }
    return (
      ((finiteOrZero(form) + 1) * (6 - difficulty)) / 3 +
      2 * finiteOrZero(xgi90)
    );
  }

  function captainReason(player, fixture) {
    if (
      !fixture ||
      !fixture.opponent ||
      typeof fixture.difficulty !== "number" ||
      !isFinite(fixture.difficulty)
    ) {
      return player.name + " — no fixture next gameweek";
    }
    return (
      player.name +
      " — form " +
      finiteOrZero(player.form).toFixed(1) +
      " vs " +
      fixture.opponent +
      " (" +
      (fixture.home ? "home" : "away") +
      "), difficulty " +
      fixture.difficulty +
      ", " +
      finiteOrZero(player.xgi90).toFixed(2) +
      " xGI/90"
    );
  }

  function captainPicksForRows(rows, byId) {
    var picks = [];
    rows.forEach(function (row) {
      var player = byId[row.id];
      if (
        !player ||
        typeof player.name !== "string" ||
        !player.name.trim() ||
        player.status === "i"
      ) {
        return;
      }
      var fixture = player.next_fixture || null;
      var difficulty = fixture ? fixture.difficulty : null;
      picks.push({
        name: player.name,
        score: round1(captainScore(player.form, player.xgi90, difficulty)),
        reason: captainReason(player, fixture),
      });
    });
    picks.sort(function (a, b) {
      return b.score - a.score;
    });
    return picks.slice(0, 3);
  }

  function sellScore(player) {
    var score = 0;
    if (player.status === "i") {
      score += 10;
    } else if (player.status === "d") {
      score += 6;
    } else if (player.status !== "a") {
      score += 4;
    }
    score += Math.max(0, 5 - finiteOrZero(player.form));
    if (typeof player.ease === "number" && isFinite(player.ease)) {
      score += Math.max(0, 3 - player.ease);
    }
    return score;
  }

  function sellReason(player) {
    var parts = [];
    if (player.status !== "a") {
      parts.push(player.news || "not available");
    }
    parts.push("form " + finiteOrZero(player.form).toFixed(1));
    if (typeof player.ease === "number" && isFinite(player.ease)) {
      parts.push("fixtures ease " + player.ease.toFixed(1));
    }
    parts.push(finiteOrZero(player.points) + " pts total");
    return player.name + " — " + parts.join(", ");
  }

  function clubCounts(rows) {
    var counts = {};
    rows.forEach(function (row) {
      counts[row.team_short] = (counts[row.team_short] || 0) + 1;
    });
    return counts;
  }

  function replacementsFor(rows, byId, players, sell, bank) {
    var owned = {};
    rows.forEach(function (row) {
      owned[row.id] = true;
    });
    var counts = clubCounts(rows);
    var results = [];
    players.forEach(function (player) {
      if (player.position !== sell.position) {
        return;
      }
      if (owned[player.id]) {
        return;
      }
      if ((player.minutes || 0) < 90) {
        return;
      }
      if (player.status === "i") {
        return;
      }
      if (player.price > sell.cost + bank + 1e-9) {
        return;
      }
      if (
        player.team !== sell.team_short &&
        (counts[player.team] || 0) >= MAX_PER_CLUB
      ) {
        return;
      }
      results.push(player);
    });
    results.sort(function (a, b) {
      return b.score - a.score;
    });
    return results.slice(0, 3).map(function (player) {
      return {
        name: player.name,
        team: player.team,
        price: player.price,
        reason: player.reason,
      };
    });
  }

  function transferPlanForRows(rows, byId, players, bank) {
    var sells = rows
      .map(function (row) {
        return byId[row.id];
      })
      .filter(function (player) {
        return Boolean(player);
      })
      .map(function (player) {
        return { player: player, score: sellScore(player) };
      });
    sells.sort(function (a, b) {
      return b.score - a.score;
    });
    return sells.slice(0, 3).map(function (sell) {
      var player = sell.player;
      return {
        sell_name: player.name,
        sell_team: player.team,
        sell_price: player.price,
        sell_reason: sellReason(player),
        options: replacementsFor(
          rows,
          byId,
          players,
          {
            position: player.position,
            cost: player.price,
            team_short: player.team,
          },
          bank
        ),
      };
    });
  }

  /* Build a dashboard-shaped data object for a foreign entry, from
   * this dashboard's own data.json plus the three entry calls. The
   * scout list and fixtures are the same for everyone; only the team,
   * captain picks and transfer suggestions change. */
  function buildForeignData(data, entryData) {
    var entryId = entryData.entry.id;
    var byId = {};
    (data.players || []).forEach(function (player) {
      byId[player.id] = player;
    });
    var rows = [];
    var missing = 0;
    (entryData.picks.picks || []).forEach(function (pick) {
      var player = byId[pick.element];
      if (!player) {
        missing += 1;
        return;
      }
      rows.push({
        id: player.id,
        web_name: player.name,
        team_short: player.team,
        position: player.position,
        cost: player.price,
        total_points: player.points,
        form: player.form,
        next_fixture: player.next_fixture || null,
        status: statusText(player),
        is_captain: Boolean(pick.is_captain),
        is_vice_captain: Boolean(pick.is_vice_captain),
      });
    });
    var bank = round2((entryData.entry.last_deadline_bank || 0) / 10);
    var squadValue = round1(
      rows.reduce(function (sum, row) {
        return sum + row.cost;
      }, 0)
    );
    var notes = [
      "Team loaded from entry " +
        entryId +
        " through a public proxy — prices, form and fixtures come " +
        "from this dashboard's daily data.",
    ];
    if (missing) {
      notes.push(
        missing +
          " player(s) in the picks were not in the dashboard data; " +
          "refresh the dashboard and try again."
      );
    }
    return {
      meta: {
        generated_at: data.meta.generated_at,
        current_gameweek: data.meta.current_gameweek,
        next_gameweek: data.meta.next_gameweek,
        next_deadline: data.meta.next_deadline,
        team_source: "entry " + entryId,
        notes: notes,
      },
      team: {
        rows: rows,
        squad_value: squadValue,
        bank: bank,
        total_value: round1(squadValue + bank),
        free_transfers: deriveFreeTransfers(entryData.history),
        chips: deriveChips(entryData.history, data.meta.next_gameweek),
      },
      scout: data.scout,
      captain: {
        squad: captainPicksForRows(rows, byId),
        pool:
          data.captain && Array.isArray(data.captain.pool)
            ? data.captain.pool
            : [],
      },
      transfers: transferPlanForRows(rows, byId, data.players || [], bank),
      fixtures: data.fixtures,
      players: data.players,
    };
  }

  return {
    validateEntryId: validateEntryId,
    fetchEntryData: fetchEntryData,
    deriveChips: deriveChips,
    deriveFreeTransfers: deriveFreeTransfers,
    statusText: statusText,
    buildForeignData: buildForeignData,
  };
});
