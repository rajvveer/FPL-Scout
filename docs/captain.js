/* Captain hero — the captain card, its alternates and the wider
 * pool line on the FPL Scout dashboard.
 *
 * The HTML is built here, away from docs/index.html, so the exact
 * markup the page ships is the markup the tests run.
 *
 * Every field is optional in practice: a captain override to a new
 * signing has no score yet, the vice may be missing, and a refresh
 * can land without captain picks. Missing fields render as a
 * placeholder or are left out entirely — never as the words null,
 * undefined or NaN, and never with a separator left dangling.
 *
 * Works in the browser (window.FplCaptain) and under node
 * (module.exports) so the same code is tested and shipped.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.FplCaptain = api;
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  /* A name or reason worth showing: a string with something in it
   * once surrounding whitespace and stray separators are trimmed.
   * Anything else (null, undefined, a number, " · ") is "". */
  function cleanText(value) {
    if (typeof value !== "string") return "";
    return value
      .replace(/^[\s·,;:—–-]+/, "")
      .replace(/[\s·,;:—–-]+$/, "");
  }

  /* Scores are numbers or null (no score calculated yet). */
  function formatScore(score) {
    return typeof score === "number" && isFinite(score)
      ? String(score)
      : "—";
  }

  function reasonHtml(reason) {
    var text = cleanText(reason);
    return text ? "<div class='reason'>" + esc(text) + "</div>" : "";
  }

  /* The vice line, or "" when there is no vice worth naming. The
   * multiplier is only quoted when it is a real number. */
  function viceHtml(vice) {
    var name = vice ? cleanText(vice.name) : "";
    if (!name) return "";
    var takes =
      typeof vice.multiplier === "number" &&
      isFinite(vice.multiplier) &&
      vice.multiplier > 0
        ? "takes the ×" + vice.multiplier
        : "takes the armband";
    return (
      "<div class='reason'>Vice-captain: <b>" + esc(name) + "</b> — " +
      takes + " if the captain plays no minutes.</div>"
    );
  }

  /* view is the derived view from FplDecisions.applyDecisions;
   * captainData is data.captain ({squad, pool}) for the rank
   * numbers and the wider pool line. */
  function captainHeroHtml(view, captainData) {
    view = view || {};
    var capHtml = "";
    var top = view.captain;
    var topName = top ? cleanText(top.name) : "";
    if (topName) {
      var tags = ["★ Captain"];
      if (view.captainIsOverride) tags.push("Your pick");
      if (view.captainTripled) tags.push("Triple Captain ×2");
      capHtml +=
        "<div class='captain-hero'><span class='captain-star'>" +
          tags.join(" · ") + "</span>" +
        "<div class='captain-name'>" + esc(topName) + "</div>" +
        "<div class='captain-score'>Captain score " +
          formatScore(top.score) + "</div>" +
        reasonHtml(top.reason) +
        viceHtml(view.viceCaptain) +
        "</div>";
      capHtml += view.captainAlts.map(function (c) {
        var rank = 0;
        captainData.squad.forEach(function (s, i) {
          if (s.name === c.name) rank = i + 1;
        });
        return (
          "<div class='captain-alt'><span class='rank'>" + (rank || "–") + "</span>" +
          "<span class='name'>" + esc(c.name) + "</span>" +
          "<span class='score'>" + c.score + "</span>" +
          "<div class='reason'>" + esc(c.reason) + "</div></div>"
        );
      }).join("");
    } else {
      capHtml += "<p class='muted'>No captain pick available yet.</p>" +
        viceHtml(view.viceCaptain);
    }
    var pool = captainData.pool.map(function (c) {
      return esc(c.name) + " (" + c.score + ")";
    }).join(", ");
    return capHtml + "<p class='muted'>Wider pool: " + pool + "</p>";
  }

  return {
    captainHeroHtml: captainHeroHtml,
    formatScore: formatScore,
  };
});
