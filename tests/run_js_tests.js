/* Run every JavaScript test suite in this folder.
 * Run: node tests/run_js_tests.js — no dependencies.
 *
 * Each suite is a standalone test_*.js file that exits non-zero on
 * failure. Running them one by one by hand is how a suite gets
 * skipped, so this discovers them all, runs every one even after a
 * failure, and exits non-zero if any suite failed.
 */
"use strict";

var fs = require("fs");
var path = require("path");
var spawnSync = require("child_process").spawnSync;

var suites = fs
  .readdirSync(__dirname)
  .filter(function (name) {
    return /^test_.*\.js$/.test(name);
  })
  .sort();

if (!suites.length) {
  console.log("no JavaScript test suites found");
  process.exit(1);
}

var failed = [];
suites.forEach(function (name) {
  console.log("\n== " + name);
  var result = spawnSync(process.execPath, [path.join(__dirname, name)], {
    stdio: "inherit",
  });
  if (result.status !== 0) failed.push(name);
});

console.log(
  "\n" + (suites.length - failed.length) + "/" + suites.length +
    " JavaScript suites passed" +
    (failed.length ? " — failed: " + failed.join(", ") : "")
);
process.exit(failed.length ? 1 : 0);
