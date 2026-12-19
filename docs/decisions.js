/* My week — decision rules and storage for the FPL Scout dashboard.
 *
 * All of one gameweek's decisions live in a single versioned JSON
 * object (see emptyDecisions). The same shape maps 1:1 onto a future
 * docs/decisions.json in the repo, so syncing later means swapping
 * the storage backend, not rewriting the rules. Starting XI swaps
 * live in the same object (the `xi` field), so one save covers the
 * whole week.
 *
 * Prices are live prices from the FPL API, the same convention as
 * the transfer suggestions: FPL selling prices can differ slightly
 * from live prices when a player has risen since purchase.
 *
 * Works in the browser (window.FplDecisions) and under node
 * (module.exports) so the same code is tested and shipped.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.FplDecisions = api;
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var VERSION = 1;
  var MAX_BANKED_TRANSFERS = 5; /* Five free transfers in total: this week's one plus up to four banked (API max_extra_free_transfers). */
  var POINTS_PER_EXTRA_TRANSFER = 4;
  var CHIPS = ["wildcard", "free_hit", "bench_boost", "triple_captain"];
  var CHIP_LABELS = {
    wildcard: "Wildcard",
    free_hit: "Free Hit",
    bench_boost: "Bench Boost",
    triple_captain: "Triple Captain",
  };
  var MAX_PER_CLUB = 3;
  var MAX_TRANSFERS_PER_GAMEWEEK = 20; /* outside Wildcard/Free Hit */

  function round1(x) {
    return Math.round(x * 10) / 10;
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  /* ---------- State shape ---------- */

  function emptyDecisions(gameweek) {
    return {
      version: VERSION,
      gameweek: gameweek,
      transfers: [], // {out, outTeam, in, inTeam, position, outPrice, inPrice}
      rolled: false,
      chipsUsed: [], // this week's chips, subset of CHIPS
      captain: null, // web_name override, or null for the scout's pick
      viceCaptain: null, // web_name override, or null for the default vice
      xi: [], // Starting XI swaps: {out, outTeam, in, inTeam}
    };
  }

  function isWellFormedTransfer(t) {
    return (
      t &&
      typeof t.out === "string" &&
      typeof t.in === "string" &&
      typeof t.outTeam === "string" &&
      typeof t.inTeam === "string" &&
      typeof t.position === "string" &&
      typeof t.outPrice === "number" &&
      typeof t.inPrice === "number"
    );
  }

  function isWellFormedXiSwap(t) {
    return (
      t &&
      typeof t.out === "string" && t.out &&
      typeof t.outTeam === "string" && t.outTeam &&
      typeof t.in === "string" && t.in &&
      typeof t.inTeam === "string" && t.inTeam
    );
  }

  /* Validate a loaded decisions object. Anything off-spec is dropped
   * back to an empty week rather than trusted. */
  function validateDecisions(raw, gameweek) {
    var d = emptyDecisions(gameweek);
    if (!raw || typeof raw !== "object" || raw.version !== VERSION) return d;
    if (raw.gameweek !== gameweek) return d;
    if (Array.isArray(raw.transfers)) {
      d.transfers = raw.transfers.filter(isWellFormedTransfer).map(clone);
    }
    d.rolled = raw.rolled === true; /* intent only: unused transfers roll automatically, even after partial use */
    if (Array.isArray(raw.chipsUsed)) {
      d.chipsUsed = raw.chipsUsed.filter(function (c) {
        return CHIPS.indexOf(c) !== -1;
      });
      // One chip per gameweek in FPL.
      d.chipsUsed = d.chipsUsed.slice(0, 1);
    }
    if (!transfersAreFree(d)) {
      d.transfers = d.transfers.slice(0, MAX_TRANSFERS_PER_GAMEWEEK);
    }
    if (typeof raw.captain === "string" && raw.captain) {
      d.captain = raw.captain;
    }
    if (typeof raw.viceCaptain === "string" && raw.viceCaptain) {
      d.viceCaptain = raw.viceCaptain;
    }
    if (Array.isArray(raw.xi)) {
      d.xi = raw.xi.filter(isWellFormedXiSwap).map(clone);
    }
    return d;
  }

  /* ---------- Chips ---------- */

  /* Two sets of chips: the first set must be played by the GW19
   * deadline and does not carry over; a fresh set unlocks in GW20.
   * Wildcard and Free Hit cannot be played in GW1, and the two
   * Free Hits cannot be played in consecutive gameweeks (so a Free
   * Hit in GW19 blocks the second one in GW20). */
  var FIRST_SET_LAST_GAMEWEEK = 19;

  /* The gameweek a chip was last used, parsed from the dashboard
   * data (data.team.chips: "available", "used GW6", or
   * "available — 2nd set (1st used GW6)"). Null when never used. */
  function chipUsedEvent(baseChips, chip) {
    var text = baseChips && baseChips[chip];
    if (!text) return null;
    var match = /GW(\d+)/.exec(String(text));
    return match ? parseInt(match[1], 10) : null;
  }

  function chipState(baseChips, decisions, chip) {
    var gameweek = decisions.gameweek;
    if (decisions.chipsUsed.indexOf(chip) !== -1) {
      return { state: "used-this-week", note: "Used GW" + gameweek };
    }
    if (gameweek <= 1 && (chip === "wildcard" || chip === "free_hit")) {
      return {
        state: "blocked",
        note: CHIP_LABELS[chip] + " cannot be played in Gameweek 1",
      };
    }
    var usedEvent = chipUsedEvent(baseChips, chip);
    if (usedEvent != null) {
      var usedInFirstSet = usedEvent <= FIRST_SET_LAST_GAMEWEEK;
      var inSecondSet = gameweek > FIRST_SET_LAST_GAMEWEEK;
      if (chip === "free_hit" && usedEvent === gameweek - 1) {
        return {
          state: "blocked",
          note:
            "Free Hit used GW" + usedEvent +
            " — cannot be played in consecutive gameweeks",
        };
      }
      if (usedInFirstSet && inSecondSet) {
        return {
          state: "available",
          note: "2nd set — 1st used GW" + usedEvent,
        };
      }
      return { state: "used-earlier", note: "used GW" + usedEvent };
    }
    if (gameweek > FIRST_SET_LAST_GAMEWEEK) {
      return { state: "available", note: "2nd set" };
    }
    return { state: "available", note: "" };
  }

  function canUseChip(baseChips, decisions, chip) {
    if (CHIPS.indexOf(chip) === -1) {
      return { ok: false, reason: "Unknown chip." };
    }
    var state = chipState(baseChips, decisions, chip);
    if (state.state === "blocked") {
      return { ok: false, reason: state.note + "." };
    }
    if (state.state !== "available") {
      return { ok: false, reason: CHIP_LABELS[chip] + " is already used." };
    }
    if (decisions.chipsUsed.length > 0) {
      return {
        ok: false,
        reason:
          "Only one chip per gameweek — " +
          CHIP_LABELS[decisions.chipsUsed[0]] +
          " is already used this week.",
      };
    }
    return { ok: true, reason: "" };
  }

  function transfersAreFree(decisions) {
    return (
      decisions.chipsUsed.indexOf("wildcard") !== -1 ||
      decisions.chipsUsed.indexOf("free_hit") !== -1
    );
  }

  /* ---------- Transfers ---------- */

  /* Squad rows are the dashboard's team rows
   * ({web_name, team_short, position, cost, ...}). */
  function clubCounts(rows) {
    var counts = {};
    rows.forEach(function (r) {
      counts[r.team_short] = (counts[r.team_short] || 0) + 1;
    });
    return counts;
  }

  /* Check one swap against the FPL rules, given the running bank and
   * the squad as it stands after earlier decisions this week.
   * inPlayer: {name, team, position, price, status} — status is the
   * scout letter code ("a"/"d"/"i") when known, null when unknown. */
  function validateTransfer(rows, bank, outRow, inPlayer) {
    var reasons = [];
    if (!outRow) reasons.push("Pick a player to sell first.");
    if (!inPlayer) reasons.push("Pick a player to buy first.");
    if (reasons.length) return { ok: false, reasons: reasons };
    if (outRow.position !== inPlayer.position) {
      reasons.push(
        inPlayer.name +
          " is a " +
          inPlayer.position +
          " — replacements must be the same position as " +
          outRow.web_name +
          " (" +
          outRow.position +
          ")."
      );
    }
    var owned = rows.some(function (r) {
      return r.web_name === inPlayer.name && r.team_short === inPlayer.team;
    });
    if (owned) reasons.push(inPlayer.name + " is already in the squad.");
    if (inPlayer.price > outRow.cost + bank + 1e-9) {
      reasons.push(
        inPlayer.name +
          " costs £" +
          inPlayer.price.toFixed(1) +
          "m, only £" +
          round1(outRow.cost + bank).toFixed(1) +
          "m available (" +
          outRow.web_name +
          " £" +
          outRow.cost.toFixed(1) +
          "m + bank £" +
          bank.toFixed(1) +
          "m)."
      );
    }
    var counts = clubCounts(rows);
    if (inPlayer.team !== outRow.team_short) {
      if ((counts[inPlayer.team] || 0) >= MAX_PER_CLUB) {
        reasons.push(
          "That would be 4 players from " +
            inPlayer.team +
            " (max 3 per club)."
        );
      }
    }
    if (inPlayer.status === "i") {
      reasons.push(inPlayer.name + " is injured.");
    }
    return { ok: reasons.length === 0, reasons: reasons };
  }

  function pointsCost(base, decisions) {
    if (transfersAreFree(decisions)) return 0;
    var free = base.free_transfers || 0;
    var paid = Math.max(0, decisions.transfers.length - free);
    return paid * POINTS_PER_EXTRA_TRANSFER;
  }

  /* Cost of the NEXT transfer, before it is added. */
  function nextTransferCost(base, decisions) {
    if (transfersAreFree(decisions)) return 0;
    var free = base.free_transfers || 0;
    return decisions.transfers.length < free ? 0 : POINTS_PER_EXTRA_TRANSFER;
  }

  /* Rolling only banks a transfer below the cap. At 4 free
   * transfers rolling banks nothing — the extra transfer is
   * wasted — so the UI disables it and says so. */
  function canRoll(base, decisions) {
    if (decisions.transfers.length) {
      return { ok: false, reason: "Transfers already recorded this week." };
    }
    if ((base.free_transfers || 0) >= MAX_BANKED_TRANSFERS) {
      return {
        ok: false,
        reason:
          "Already at the " + MAX_BANKED_TRANSFERS +
          " free-transfer cap — rolling banks nothing.",
      };
    }
    return { ok: true, reason: "" };
  }

  /* At most 20 transfers in a gameweek, unless Wildcard/Free Hit
   * makes them unlimited. */
  function canAddTransfer(decisions) {
    if (transfersAreFree(decisions)) return { ok: true, reason: "" };
    if (decisions.transfers.length >= MAX_TRANSFERS_PER_GAMEWEEK) {
      return {
        ok: false,
        reason: "Maximum 20 transfers in a gameweek outside " +
          "Wildcard/Free Hit.",
      };
    }
    return { ok: true, reason: "" };
  }
  function freeTransfersRemaining(base, decisions) {
    var start = base.free_transfers || 0;
    if (transfersAreFree(decisions)) return start;
    return Math.max(0, start - decisions.transfers.length);
  }

  function freeTransfersNextWeek(base, decisions) {
    var remaining = freeTransfersRemaining(base, decisions);
    if (transfersAreFree(decisions)) return Math.min(MAX_BANKED_TRANSFERS, remaining + 1);
    if (decisions.rolled) return Math.min(MAX_BANKED_TRANSFERS, remaining + 1);
    return Math.min(MAX_BANKED_TRANSFERS, remaining + 1);
  }


  /* One captain pick from the dashboard data, cleaned for the
   * view: a pick with no name is dropped, a score that is not a
   * finite number becomes null (no score yet), and a missing
   * reason becomes "". The hero renders these fields as they are,
   * so nothing malformed may reach it. */
  function cleanCaptainPick(pick) {
    if (!pick || typeof pick.name !== "string" || !pick.name.trim()) {
      return null;
    }
    var cleaned = clone(pick);
    cleaned.score =
      typeof pick.score === "number" && isFinite(pick.score)
        ? pick.score
        : null;
    cleaned.reason = typeof pick.reason === "string" ? pick.reason : "";
    return cleaned;
  }

  /* ---------- Derived view ---------- */

  /* Apply one week of decisions to the dashboard data and return
   * everything the page renders from. `data` is docs/data.json.
   * base = {free_transfers, bank, chips}; rows = data.team.rows;
   * captainSquad = data.captain.squad; scout = data.scout. */
  function applyDecisions(data, decisions) {
    var base = data.team;
    var d = validateDecisions(decisions, data.meta.next_gameweek);
    var ignored = (decisions && Array.isArray(decisions.transfers)
      ? decisions.transfers.length
      : 0) - d.transfers.length;

    var rows = base.rows.map(clone);
    var removed = [];
    var bank = base.bank;
    d.transfers.forEach(function (t) {
      var idx = rows.findIndex(function (r) {
        return r.web_name === t.out && r.team_short === t.outTeam;
      });
      if (idx === -1) {
        ignored += 1;
        return;
      }
      removed.push(rows[idx]);
      rows.splice(idx, 1);
      bank = round1(bank + t.outPrice - t.inPrice);
      var scoutRow = (data.scout || []).find(function (s) {
        return s.name === t.in && s.team === t.inTeam;
      });
      /* The full player list carries next_fixture; the scout list
       * does not. Without this a new signing showed "No fixture"
       * even when his club plays. */
      var playerRow = (data.players || []).find(function (s) {
        return s.name === t.in && s.team === t.inTeam;
      });
      var known = playerRow || scoutRow;
      rows.push({
        web_name: t.in,
        team_short: t.inTeam,
        position: t.position,
        cost: t.inPrice,
        total_points: known ? known.points : null,
        form: known ? known.form : null,
        status: known
          ? { a: "available", d: "doubtful", i: "injured" }[known.status] ||
            "available"
          : "available",
        next_fixture: playerRow ? playerRow.next_fixture || null : null,
        isNew: true,
      });
    });

    var squadValue = round1(
      rows.reduce(function (sum, r) {
        return sum + (r.cost || 0);
      }, 0)
    );

    // Captain: override if it is still in the squad, else the
    // scout's top pick that is still in the squad.
    var inSquad = function (name) {
      return rows.some(function (r) {
        return r.web_name === name;
      });
    };
    var captainSquad =
      data.captain && Array.isArray(data.captain.squad)
        ? data.captain.squad
        : [];
    var captainList = captainSquad
      .map(cleanCaptainPick)
      .filter(function (c) {
        return c && inSquad(c.name);
      });
    var captain = null;
    var isOverride = false;
    if (d.captain && inSquad(d.captain)) {
      var known = captainList.find(function (c) {
        return c.name === d.captain;
      });
      captain = {
        name: d.captain,
        score: known ? known.score : null,
        reason: known && known.reason
          ? known.reason
          : "Your pick — no captain score calculated for new signings yet.",
      };
      isOverride = true;
    } else if (captainList.length) {
      captain = clone(captainList[0]);
    }
    var tripled = d.chipsUsed.indexOf("triple_captain") !== -1;

    /* Vice-captain: your override, else the squad's vice from the
     * API picks, else the scout's next captain pick. The vice
     * takes the multiplier (x2, or x3 on Triple Captain) only if
     * the captain plays no minutes. */
    var viceCaptain = null;
    var viceIsOverride = false;
    var captainName = captain ? captain.name : null;
    var viceName = null;
    if (d.viceCaptain && d.viceCaptain !== captainName && inSquad(d.viceCaptain)) {
      viceName = d.viceCaptain;
      viceIsOverride = true;
    } else {
      var apiVice = rows.find(function (r) {
        return r.is_vice_captain && r.web_name !== captainName;
      });
      var alt = captainList.find(function (c) { return c.name !== captainName; });
      viceName = apiVice ? apiVice.web_name : (alt ? alt.name : null);
    }
    if (viceName) {
      var viceKnown = captainList.find(function (c) { return c.name === viceName; });
      viceCaptain = {
        name: viceName,
        score: viceKnown ? viceKnown.score : null,
        multiplier: tripled ? 3 : 2,
      };
    }
    if (captain && captain.score != null && tripled) {
      captain.score = round1(captain.score * 3);
    }

    var chips = {};
    CHIPS.forEach(function (chip) {
      chips[chip] = chipState(base.chips, d, chip);
    });

    return {
      gameweek: d.gameweek,
      decisions: d,
      ignored: ignored,
      squadRows: rows,
      removedRows: removed,
      bank: bank,
      bankStart: base.bank,
      squadValue: squadValue,
      totalValue: round1(squadValue + bank),
      freeTransfersStart: base.free_transfers || 0,
      freeTransfersRemaining: freeTransfersRemaining(base, d),
      freeTransfersNextWeek: freeTransfersNextWeek(base, d),
      pointsCost: pointsCost(base, d),
      transfersFree: transfersAreFree(d),
      rolled: d.rolled,
      rollCheck: canRoll(base, d),
      captain: captain,
      captainIsOverride: isOverride,
      captainTripled: tripled,
      captainMultiplier: tripled ? 3 : 2,
      benchBoost: d.chipsUsed.indexOf("bench_boost") !== -1,
      viceCaptain: viceCaptain,
      viceCaptainIsOverride: viceIsOverride,
      captainAlts: captainList.filter(function (c) {
        return !captain || c.name !== captain.name;
      }),
      chips: chips,
    };
  }

  /* ---------- Storage ---------- */

  /* A scope namespaces one manager's decisions: the default view
   * uses no scope, so existing saved decisions keep their keys. A
   * foreign team loaded by entry ID uses scope "entry<id>", so one
   * visitor's decisions never touch another manager's. */
  function storageKey(gameweek, scope) {
    return (
      "fpl-scout.decisions.v1.gw" +
      gameweek +
      (scope ? "." + scope : "")
    );
  }

  /* A storage backend is {getItem(k), setItem(k, v), removeItem(k)}.
   * localStorage in the browser; an in-memory map under node/tests. */
  function memoryBackend() {
    var map = {};
    return {
      getItem: function (k) {
        return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null;
      },
      setItem: function (k, v) {
        map[k] = String(v);
      },
      removeItem: function (k) {
        delete map[k];
      },
    };
  }

  function defaultBackend() {
    try {
      if (typeof localStorage !== "undefined" && localStorage) {
        return localStorage;
      }
    } catch (e) {
      /* storage unavailable (private mode, blocked) — fall through */
    }
    return memoryBackend();
  }

  function createStore(backend, scope) {
    var store = backend || defaultBackend();
    return {
      load: function (gameweek) {
        var raw = null;
        try {
          raw = store.getItem(storageKey(gameweek, scope));
        } catch (e) {
          raw = null;
        }
        if (!raw) return emptyDecisions(gameweek);
        try {
          return validateDecisions(JSON.parse(raw), gameweek);
        } catch (e) {
          return emptyDecisions(gameweek);
        }
      },
      save: function (decisions) {
        try {
          store.setItem(
            storageKey(decisions.gameweek, scope),
            JSON.stringify(decisions)
          );
          return true;
        } catch (e) {
          return false;
        }
      },
      clear: function (gameweek) {
        try {
          store.removeItem(storageKey(gameweek, scope));
        } catch (e) {
          /* ignore */
        }
      },
      /* Serialise for the future repo-file sync (phase 2): the same
       * JSON shape, so docs/decisions.json is this object verbatim. */
      serialise: function (decisions) {
        return JSON.stringify(decisions, null, 2);
      },
    };
  }

  return {
    VERSION: VERSION,
    CHIPS: CHIPS,
    CHIP_LABELS: CHIP_LABELS,
    FIRST_SET_LAST_GAMEWEEK: FIRST_SET_LAST_GAMEWEEK,
    chipUsedEvent: chipUsedEvent,
    MAX_BANKED_TRANSFERS: MAX_BANKED_TRANSFERS,
    POINTS_PER_EXTRA_TRANSFER: POINTS_PER_EXTRA_TRANSFER,
    emptyDecisions: emptyDecisions,
    validateDecisions: validateDecisions,
    chipState: chipState,
    canUseChip: canUseChip,
    transfersAreFree: transfersAreFree,
    validateTransfer: validateTransfer,
    pointsCost: pointsCost,
    nextTransferCost: nextTransferCost,
    canAddTransfer: canAddTransfer,
    MAX_TRANSFERS_PER_GAMEWEEK: MAX_TRANSFERS_PER_GAMEWEEK,
    freeTransfersRemaining: freeTransfersRemaining,
    freeTransfersNextWeek: freeTransfersNextWeek,
    canRoll: canRoll,
    applyDecisions: applyDecisions,
    storageKey: storageKey,
    memoryBackend: memoryBackend,
    createStore: createStore,
  };
});
