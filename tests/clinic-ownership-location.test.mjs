import test from "node:test";import assert from "node:assert/strict";import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("Location intake catalogs match across clients and include all 34 Afghan provinces and 249 ISO codes",()=>{
 const mobile=read("apps/mobile/owner-location-catalog.ts"),web=read("packages/ui-web/src/owner-location-catalog.ts");
 assert.equal(mobile,web);
 const countries=JSON.parse(mobile.match(/export const countries=(.*) as const;/)[1]),provinces=JSON.parse(mobile.match(/export const afghanProvinces=(.*) as const;/)[1]);
 assert.equal(new Set(countries.map(x=>x[0])).size,249);assert.equal(new Set(provinces.map(x=>x[0])).size,34);
 assert.ok(provinces.some(x=>x[0]==="Kabul"&&x[1]==="کابل"));
 const api=read("apps/api/src/owner-application-router.ts");
 assert.deepEqual(JSON.parse(api.match(/const countryCodes=new Set\((.*)\);/)[1]),countries.map(x=>x[0]));
 assert.deepEqual(JSON.parse(api.match(/const afghanProvinceNames=new Set\((.*)\);/)[1]),provinces.map(x=>x[0]));
 assert.match(api,/key==="country"\?"AF":""/);
 assert.match(read("apps/api/src/owner-activation.ts"),/COUNTRY_ACTIVATION_NOT_AVAILABLE/);
 assert.match(read("apps/api/src/admin-owner-application-router.ts"),/COUNTRY_ACTIVATION_NOT_AVAILABLE/);
});
