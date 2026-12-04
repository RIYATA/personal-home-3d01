import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ROOM_ITEMS } from "./catalog.js";

const require = createRequire(import.meta.url);
const compiled = transformSync(readFileSync(new URL("./ItemGlyph.jsx", import.meta.url), "utf8"), { loader: "jsx", format: "cjs" }).code;
const module = { exports: {} };
runInNewContext(compiled, { module, exports: module.exports, require });

test("every backpack icon renders with the project's classic JSX transform", () => {
  for (const item of [...ROOM_ITEMS, { id: "import-test", imported: true }]) {
    const html = renderToStaticMarkup(React.createElement(module.exports.default, item));
    assert.match(html, /<svg/); assert.match(html, /aria-hidden="true"/);
  }
});
