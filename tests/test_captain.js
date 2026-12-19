/* Tests for the captain hero card (docs/captain.js).
 * Run: node tests/test_captain.js — no dependencies.
 */
"use strict";

var C = require("../docs/captain.js");

var failures = 0;
var passes = 0;

function test(name, fn) {
  try {
    fn();
    passes += 1;
    console.log("ok - " + name);
  } catch (err) {
    failures += 1;
    console.log("FAIL - " + name + ": " + err.message);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || "assertion failed");
}

function assertIncludes(html, needle) {
  assert(html.indexOf(needle) !== -1,
    "expected " + JSON.stringify(needle) + " in " + JSON.stringify(html));
}

function assertEqual(a, b) {
  assert(a === b, "expected " + JSON.stringify(b) + ", got " + JSON.stringify(a));
}

function assertNotIncludes(html, needle) {
  assert(html.indexOf(needle) === -1,
    "did not expect " + JSON.stringify(needle) + " in " + JSON.stringify(html));
}

function view(overrides) {
  var v = {
    captain: { name: "Wirtz", score: 14.3, reason: "Wirtz — form 9.0 vs SUN (home)" },
    captainIsOverride: false,
    captainTripled: false,
    viceCaptain: { name: "Van Hecke", score: 9.4, multiplier: 2 },
    captainAlts: [
      { name: "Van Hecke", score: 9.4, reason: "Van Hecke — form 5.7 vs FUL (home)" },
      { name: "N.Jackson", score: 7, reason: "N.Jackson — form 5.0 vs EVE (home)" },
    ],
  };
  if (overrides) {
    Object.keys(overrides).forEach(function (k) { v[k] = overrides[k]; });
  }
  return v;
}

function captainData() {
  return {
    squad: [
      { name: "Wirtz", score: 14.3, reason: "Wirtz — form 9.0 vs SUN (home)" },
      { name: "Van Hecke", score: 9.4, reason: "Van Hecke — form 5.7 vs FUL (home)" },
      { name: "N.Jackson", score: 7, reason: "N.Jackson — form 5.0 vs EVE (home)" },
    ],
    pool: [
      { name: "Wirtz", score: 14.3 },
      { name: "Emegha", score: 12.1 },
      { name: "Gibbs-White", score: 11.4 },
    ],
  };
}

test("hero shows the captain, score, reason, vice and alternates", function () {
  var html = C.captainHeroHtml(view(), captainData());
  assertIncludes(html, "<span class='captain-star'>★ Captain</span>");
  assertIncludes(html, "<div class='captain-name'>Wirtz</div>");
  assertIncludes(html, "Captain score 14.3");
  assertIncludes(html, "Wirtz — form 9.0 vs SUN (home)");
  assertIncludes(html, "Vice-captain: <b>Van Hecke</b> — takes the ×2");
  assertIncludes(html, "<span class='rank'>2</span>");
  assertIncludes(html, "<span class='rank'>3</span>");
  assertIncludes(html, "Wider pool: Wirtz (14.3), Emegha (12.1), Gibbs-White (11.4)");
});

test("override and triple captain tags join with one separator each", function () {
  var html = C.captainHeroHtml(
    view({ captainIsOverride: true, captainTripled: true }), captainData());
  assertIncludes(html, "★ Captain · Your pick · Triple Captain ×2</span>");
});

test("names and reasons are escaped", function () {
  var html = C.captainHeroHtml(view({
    captain: { name: "O'Nien <b>", score: 5, reason: "form & fixtures" },
    viceCaptain: null,
    captainAlts: [],
  }), { squad: [], pool: [] });
  assertIncludes(html, "O'Nien &lt;b&gt;");
  assertIncludes(html, "form &amp; fixtures");
  assertNotIncludes(html, "<b> — takes");
});

/* No rendered hero may ever carry a missing field literally, or a
 * separator with nothing after it. */
function assertClean(html) {
  ["null", "undefined", "NaN", "· </", "· <", ", </", "( )", "()",
   "<div class='reason'></div>", "<div class='captain-name'></div>"]
    .forEach(function (bad) { assertNotIncludes(html, bad); });
}

test("no captain says so instead of leaving an empty hero", function () {
  [null, undefined, {}, { name: null }, { name: "" }, { name: "  " },
   { name: "·" }, { score: 9.4, reason: "form" }].forEach(function (captain) {
    var html = C.captainHeroHtml(
      view({ captain: captain, captainAlts: [] }), captainData());
    assertIncludes(html, "No captain pick available yet.");
    assertNotIncludes(html, "captain-hero");
    assertClean(html);
  });
  var html = C.captainHeroHtml(null, captainData());
  assertIncludes(html, "No captain pick available yet.");
  assertClean(html);
});

test("a captain with no score yet shows a placeholder, not null", function () {
  [null, undefined, NaN, Infinity, "14.3"].forEach(function (score) {
    var html = C.captainHeroHtml(view({
      captain: { name: "Barry", score: score, reason: "Your pick" },
      captainIsOverride: true,
      captainTripled: true,
      viceCaptain: null,
      captainAlts: [],
    }), captainData());
    assertIncludes(html, "Captain score —");
    assertIncludes(html, "★ Captain · Your pick · Triple Captain ×2</span>");
    assertClean(html);
  });
  assertEqual(C.formatScore(0), "0");
  assertEqual(C.formatScore(null), "—");
});


test("a missing or separator-only reason leaves no empty line", function () {
  [null, undefined, "", "   ", "—", " · "].forEach(function (reason) {
    var html = C.captainHeroHtml(view({
      captain: { name: "Wirtz", score: 14.3, reason: reason },
      viceCaptain: null,
      captainAlts: [],
    }), captainData());
    assertNotIncludes(html, "<div class='reason'>");
    assertClean(html);
  });
  var html = C.captainHeroHtml(view({
    captain: { name: "Wirtz", score: 14.3, reason: "form 9.0 · " },
    viceCaptain: null,
    captainAlts: [],
  }), captainData());
  assertIncludes(html, "<div class='reason'>form 9.0</div>");
});

test("a vice with no name is left out; no multiplier, no ×undefined", function () {
  [null, undefined, {}, { name: null, multiplier: 2 },
   { name: "", multiplier: 2 }].forEach(function (viceCaptain) {
    var html = C.captainHeroHtml(
      view({ viceCaptain: viceCaptain, captainAlts: [] }), captainData());
    assertNotIncludes(html, "Vice-captain:");
    assertClean(html);
  });
  [undefined, null, NaN, 0, "2"].forEach(function (multiplier) {
    var html = C.captainHeroHtml(view({
      viceCaptain: { name: "Van Hecke", multiplier: multiplier },
      captainAlts: [],
    }), captainData());
    assertIncludes(html,
      "Vice-captain: <b>Van Hecke</b> — takes the armband if the captain plays no minutes.");
    assertClean(html);
  });
});

test("a vice without a captain is still named", function () {
  var html = C.captainHeroHtml(view({
    captain: null,
    captainAlts: [],
    viceCaptain: { name: "Van Hecke", multiplier: 3 },
  }), captainData());
  assertIncludes(html, "No captain pick available yet.");
  assertIncludes(html, "Vice-captain: <b>Van Hecke</b> — takes the ×3");
  assertClean(html);
});

test("alternates with missing fields drop out or show placeholders", function () {
  var html = C.captainHeroHtml(view({
    captainAlts: [
      null,
      undefined,
      {},
      { name: null, score: 9.4 },
      { name: "Van Hecke" },
      { name: "N.Jackson", score: null, reason: null },
      { name: "Rogers", score: NaN, reason: " · " },
    ],
  }), captainData());
  assertIncludes(html, "<span class='name'>Van Hecke</span><span class='score'>—</span>");
  assertIncludes(html, "<span class='name'>N.Jackson</span><span class='score'>—</span>");
  assertIncludes(html, "<span class='name'>Rogers</span><span class='score'>—</span>");
  assertEqual((html.match(/captain-alt/g) || []).length, 3);
  assertClean(html);
});

test("missing alternates, squad or captain data never throw", function () {
  [null, undefined, "Wirtz", 3].forEach(function (captainAlts) {
    var html = C.captainHeroHtml(view({ captainAlts: captainAlts }), captainData());
    assertNotIncludes(html, "captain-alt");
    assertClean(html);
  });
  [null, undefined, {}, { squad: null, pool: null },
   { squad: [null, { name: "Van Hecke" }], pool: "Wirtz" }].forEach(function (data) {
    var html = C.captainHeroHtml(view(), data);
    assertIncludes(html, "<div class='captain-name'>Wirtz</div>");
    assertClean(html);
  });
  // No squad to rank against: the rank is a dash, not a guess.
  var html = C.captainHeroHtml(view(), { pool: [] });
  assertIncludes(html, "<span class='rank'>–</span>");
  assertClean(html);
});

test("alternates still show when there is no captain", function () {
  var html = C.captainHeroHtml(view({ captain: null }), captainData());
  assertIncludes(html, "No captain pick available yet.");
  assertIncludes(html, "<span class='name'>Van Hecke</span>");
  assertClean(html);
});

test("an empty wider pool leaves no label or trailing separator", function () {
  [[], null, undefined, [null], [{}], [{ name: "" }], [{ score: 12.1 }]]
    .forEach(function (pool) {
      var data = captainData();
      data.pool = pool;
      var html = C.captainHeroHtml(view({ captainAlts: [] }), data);
      assertNotIncludes(html, "Wider pool");
      assertClean(html);
    });
});

test("wider pool joins only named picks, brackets only with a score", function () {
  var data = captainData();
  data.pool = [
    { name: "Wirtz", score: 14.3 },
    null,
    { name: null, score: 12.1 },
    { name: "Emegha" },
    { name: "Gibbs-White", score: null },
    { name: "Rogers", score: NaN },
  ];
  var html = C.captainHeroHtml(view({ captainAlts: [] }), data);
  assertIncludes(html, "Wider pool: Wirtz (14.3), Emegha, Gibbs-White, Rogers</p>");
  assertNotIncludes(html, ", ,");
  assertClean(html);
});

/* The page itself is inline script with no test harness of its
 * own, so guard the wiring: the hero must come from this module,
 * and the Triple Captain note must go through formatScore rather
 * than printing a scoreless captain's null. */
test("index.html loads the hero module and never prints a raw score", function () {
  var fs = require("fs");
  var path = require("path");
  var html = fs.readFileSync(
    path.join(__dirname, "..", "docs", "index.html"), "utf8");
  assertIncludes(html, '<script src="captain.js"></script>');
  assertIncludes(html, "FplCaptain.captainHeroHtml(v, viewData.captain)");
  assertIncludes(html, "FplCaptain.formatScore(v.captain.score)");
  assertNotIncludes(html, '" + v.captain.score + "');
  assertNotIncludes(html, "Wider pool: \" + pool");
});

console.log("\n" + passes + " passed, " + failures + " failed");
process.exit(failures ? 1 : 0);
