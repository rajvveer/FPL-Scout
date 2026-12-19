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

console.log("\n" + passes + " passed, " + failures + " failed");
process.exit(failures ? 1 : 0);
