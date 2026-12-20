/* Exercise the inline hero renderer without starting a browser or fetching team data. */
"use strict";
var assert = require("node:assert/strict");
var fs = require("node:fs");
var vm = require("node:vm");
var html = fs.readFileSync(__dirname + "/../docs/index.html", "utf8");
var stats = {};
var context = {
  document: { getElementById: function () { return stats; } },
  FplDecisions: { CHIPS: [] }
};
var helpers = html.slice(html.indexOf("function fmtPrice("), html.indexOf('fetch("data.json")'));
var renderer = html.match(/  function renderStats\(v\) \{[\s\S]*?\n  \}/)[0];
vm.runInNewContext(helpers + "\n" + renderer, context);

function text(values) {
  context.renderStats(Object.assign({ squadValue: 100, bank: 1.5 }, values));
  return stats.innerHTML.replace(/<[^>]+>/g, "");
}

var changed = text({ bankStart: 3.3, freeTransfersRemaining: 1, freeTransfersNextWeek: 2 });
assert.ok(changed.includes("£1.5m · was £3.3m"), changed);
assert.ok(changed.includes("1 left · 2 next week"), changed);
var single = text({ bankStart: 1.5, freeTransfersRemaining: 0 });
assert.ok(single.includes("0 left") && !single.includes("·"), single);
var nextOnly = text({ freeTransfersNextWeek: 1 });
assert.ok(nextOnly.includes("1 next week") && !nextOnly.includes("·"), nextOnly);
assert.ok(!text({}).includes("·"));
console.log("Hero stat labels passed");
