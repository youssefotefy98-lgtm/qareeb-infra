// Which address each page belongs to. No database, no browser.
// Usage: node --experimental-strip-types tests/web/hosts.test.mjs
import { isSplit, place, siteOf } from "../../app/lib/hosts.ts";
let pass = 0; const fails = [];
const same = (got, want, n) => (JSON.stringify(got) === JSON.stringify(want) ? pass++ : fails.push(`${n}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`));
const U = { customer: "https://care.test", nurse: "https://nurse.care.test", admin: "https://admin.care.test" };
const C = "care.test", N = "nurse.care.test", A = "admin.care.test";
const at = (h, p, q = "") => place(h, p, q, U);

// every page opens on its own address without moving, so a refresh stays put
for (const p of ["/", "/book", "/abroad", "/t/abc", "/join/abc", "/go/fb1", "/pharmacy/abc", "/api/bot"]) same(at(C, p), null, `customer ${p}`);
for (const p of ["/nurse", "/nurse/login", "/nurse/visits", "/api/version"]) same(at(N, p), null, `nurse ${p}`);
for (const p of ["/admin", "/admin/login", "/admin/requests", "/api/admin/staff", "/api/hiring/meet"]) same(at(A, p), null, `admin ${p}`);
// links sent before the split all used the management address
same(at(A, "/t/abc", "?new=1"), { to: "https://care.test/t/abc?new=1" }, "old tracking link");
same(at(A, "/join/abc"), { to: "https://care.test/join/abc" }, "old applicant link");
same(at(A, "/go/fb1"), { to: "https://care.test/go/fb1" }, "old marketing link");
same(at(A, "/", "?source=app"), { to: "https://care.test/?source=app" }, "installed customer app");
same(at(A, "/nurse", "?source=app"), { to: "https://nurse.care.test/nurse?source=app" }, "installed nurse app");
same(at(C, "/nurse/visits"), { to: "https://nurse.care.test/nurse/visits" }, "nurse page on the customer address");
// bare staff addresses and the shared sign-in page
same(at(A, "/"), { to: "https://admin.care.test/admin" }, "admin root");
same(at(N, "/"), { to: "https://nurse.care.test/nurse" }, "nurse root");
same(at(A, "/login"), { to: "https://admin.care.test/admin/login" }, "login on admin");
same(at(N, "/login"), { to: "https://nurse.care.test/nurse/login" }, "login on nurse");
same(at(C, "/login"), { to: "https://nurse.care.test/nurse/login" }, "login on customer");
// management does not exist elsewhere
for (const h of [C, N]) for (const p of ["/admin", "/admin/requests", "/api/admin/staff"]) same(at(h, p), "missing", `${h}${p}`);
// look-alikes and other hosts
same(at(C, "/administrator"), null, "not an admin path"); same(at(C, "/nursery"), null, "not a nurse path");
same(siteOf("ADMIN.care.test", U), "admin", "host in capitals"); same(siteOf("evil-care.test", U), null, "unknown host");
for (const p of ["/", "/admin", "/nurse", "/login", "/api/push"]) same(at("qareeb-app:3000", p), null, `inside the server ${p}`);
// before the addresses are set, nothing moves
const one = { customer: U.admin, nurse: U.admin, admin: U.admin };
same(isSplit(one), false, "one address"); for (const p of ["/", "/admin", "/nurse", "/login"]) same(place(A, p, "", one), null, `one address ${p}`);
console.log(`site addresses: ${pass} passed, ${fails.length} failed`); fails.forEach((f) => console.log("FAIL " + f)); process.exit(fails.length ? 1 : 0);
