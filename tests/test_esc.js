/* The esc() helper lives inline in docs/index.html; pull it out
 * and check apostrophes survive single-quoted option values
 * (O'Nien broke Add transfer). Run: node tests/test_esc.js */
"use strict";
var fs = require("fs");
var html = fs.readFileSync(__dirname + "/../docs/index.html", "utf8");
var match = html.match(/^function esc\(s\) .*$/m);
if (!match) { console.log("FAIL - esc not found"); process.exit(1); }
var esc = eval("(" + match[0].replace("function esc", "function") + ")");
var failures = 0;
function check(name, got, want) {
  if (got === want) { console.log("ok - " + name); }
  else { failures += 1; console.log("FAIL - " + name + ": " + got + " !== " + want); }
}
check("apostrophe escaped for option values", esc("O'Nien|SUN"), "O&#39;Nien|SUN");
check("angle brackets and quotes", esc('<a href="x">&'), "&lt;a href=&quot;x&quot;&gt;&amp;");
check("null is empty", esc(null), "");
console.log(failures ? failures + " failed" : "3 passed, 0 failed");
process.exit(failures ? 1 : 0);
