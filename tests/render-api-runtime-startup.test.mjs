import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("Render startup uses precompiled API and matching workspace database exports",()=>{
 const api=JSON.parse(read("apps/api/package.json")),db=JSON.parse(read("packages/db/package.json"));
 assert.equal(api.scripts.start,"node --conditions=dandanlink-compiled scripts/start.mjs");
 assert.match(api.scripts.typecheck,/tsc --noEmit.*compile-runtime\.mjs/);
 assert.equal(db.exports["."].default,"./src/client.ts");
 assert.equal(db.exports["."]["dandanlink-compiled"],"./dist/client.js");
 assert.match(read("apps/api/scripts/start.mjs"),/import\("\.\.\/dist\/server\.js"\)/);
 assert.match(read("apps/api/src/server.ts"),/app\.listen\(port, "0\.0\.0\.0"/);
 assert.match(read("apps/api/src/server.ts"),/assertProductionConfiguration\(\)/);
});
