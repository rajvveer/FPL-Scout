/* Captain hero — the captain card, its alternates and the wider
 * pool line on the FPL Scout dashboard.
 *
 * The HTML is built here, away from docs/index.html, so the exact
 * markup the page ships is the markup the tests run.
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

  /* view is the derived view from FplDecisions.applyDecisions;
   * captainData is data.captain ({squad, pool}) for the rank
   * numbers and the wider pool line. */
  function captainHeroHtml(view, captainData) {
    var capHtml = "";
    var top = view.captain;
    if (top) {
      var tags = "★ Captain";
      if (view.captainIsOverride) tags += " · Your pick";
      if (view.captainTripled) tags += " · Triple Captain ×2";
      capHtml +=
        "<div class='captain-hero'><span class='captain-star'>" + tags + "</span>" +
        "<div class='captain-name'>" + esc(top.name) + "</div>" +
        "<div class='captain-score'>Captain score " +
          (top.score != null ? top.score : "—") + "</div>" +
        "<div class='reason'>" + esc(top.reason) + "</div>" +
        (view.viceCaptain
          ? "<div class='reason'>Vice-captain: <b>" + esc(view.viceCaptain.name) +
            "</b> — takes the ×" + view.viceCaptain.multiplier +
            " if the captain plays no minutes.</div>"
          : "") +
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
    }
    var pool = captainData.pool.map(function (c) {
      return esc(c.name) + " (" + c.score + ")";
    }).join(", ");
    return capHtml + "<p class='muted'>Wider pool: " + pool + "</p>";
  }

  return {
    captainHeroHtml: captainHeroHtml,
  };
});
