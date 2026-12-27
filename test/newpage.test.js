const { describe, test } = require("node:test");
const assert = require("node:assert");
const http = require("http");
const { CHROME } = require("../skills/explaincast/scripts/lib/browser");
const { openWeb } = require("../skills/explaincast/scripts/lib/webstage");

const FRAME = { width: 1100, height: 620, bar: 0 };
const NEEDS = { skip: !CHROME && "Playwright's Chromium is not installed" };
const html = (body, head = "") => `<!doctype html><html><head><style>body{margin:0}</style>${head}</head><body>${body}</body></html>`;

// A stage on a site whose addresses answer with `routes`: a page, or
// { css, ms } for a stylesheet that takes `ms` (null: never answers).
async function stageOn(t, routes, opts = {}) {
  const hits = [];
  const server = http.createServer((req, res) => {
    const url = req.url.split("?")[0];
    hits.push(req.url);
    const route = routes[url];
    if (route === undefined) return res.writeHead(404).end();
    if (typeof route === "string") return res.writeHead(200, { "content-type": "text/html" }).end(route);
    if (route.ms === null) return;
    setTimeout(() => res.writeHead(200, { "content-type": route.type || "text/css" }).end(route.css || ""), route.ms);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let target;
  t.after(async () => {
    await target?.close();
    server.closeAllConnections();
    server.close();
  });
  target = await openWeb({ video: { target: { type: "web", url: `${base}/` } }, dir: __dirname, frame: FRAME, log: () => {} });
  const stage = target.stage({ log: () => {}, box: { x: 0, y: 0, w: 1100, h: 620 }, ...opts });
  await stage.install();
  const { page, context } = target.hooks;
  return { stage, page, context, hits, at: () => new URL(page.url()).pathname };
}

const HEADER = '<div class="gap"></div><button id="cart">Cart</button>';
const unstyled = (link) => html(HEADER, `<style>.gap{height:1500px}#cart{position:static}</style>${link}`);
const LATE = ".gap{height:20px !important}";

describe("a page that opens during a take", { ...NEEDS, concurrency: 3 }, () => {
  test("after a click opens a page, a target is placed where the late styles put it, without waiting for images", async (t) => {
    const { stage, at } = await stageOn(t, {
      "/": html('<a id="go" href="/shop">Shop</a>'),
      "/shop": unstyled('<link rel="stylesheet" href="/late.css">').replace("</body>", '<img src="/slow.jpg"></body>'),
      "/late.css": { css: LATE, ms: 900 },
      "/slow.jpg": { type: "image/jpeg", ms: null },
    });
    await stage.click("#go", { ms: 50 });
    const start = Date.now();
    const r = await stage.rectOf("#cart");
    assert.strictEqual(at(), "/shop");
    assert.strictEqual(r.y, 20);
    assert.ok(Date.now() - start < 3000, `took ${Date.now() - start} ms`);
    assert.deepStrictEqual(stage.notes, []);
  });

  test("a stylesheet a script adds is waited for, and one that failed, is for print or is switched off is not", async (t) => {
    const { stage, page } = await stageOn(t, {
      "/": html("Home"),
      "/shop": unstyled('<link rel="stylesheet" href="/gone.css"><link rel="stylesheet" media="print" href="/never.css?p"><link rel="alternate stylesheet" title="x" href="/never.css?a"><link rel="stylesheet" type="text/less" href="/never.css?l">'),
      "/late.css": { css: LATE, ms: 700 },
      "/never.css": { ms: null },
    });
    await page.goto(new URL("/shop", page.url()).href, { waitUntil: "domcontentloaded" });
    const start = Date.now();
    assert.strictEqual((await stage.locate("#cart")).y, 1500);
    const took = Date.now() - start;
    assert.ok(took < stage.stylesMs / 2, `took ${took} ms`);
    await page.evaluate(() => document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/late.css" })));
    assert.strictEqual((await stage.locate("#cart")).y, 20);
  });

  test("a stylesheet that never answers holds the take up once, for as long as it may, and is noted", async (t) => {
    const { stage, page } = await stageOn(t, { "/": html(HEADER), "/never.css": { ms: null } });
    await page.evaluate(() => document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/never.css" })));
    assert.strictEqual(stage.stylesMs, 5000);
    stage.stylesMs = 1000;
    const start = Date.now();
    assert.ok(await stage.locate("#cart"));
    const first = Date.now() - start;
    assert.ok(first >= 950 && first < 2500, `took ${first} ms`);
    assert.ok(await stage.locate("#cart"));
    assert.ok(Date.now() - start - first < 900, "the second look does not wait again");
    assert.deepStrictEqual([stage.warnings.length, stage.notes.length], [0, 1]);
    assert.match(stage.notes[0].message, /\/never\.css had not loaded after 1 s/);
  });

  // A busy computer is slow to answer the page's calls, which do count, so
  // this looks at the time taken off the clock and not at what is left on it.
  test("a check does not count the wait for styles as the take's time", async (t) => {
    const { stage, page } = await stageOn(t, { "/": html(HEADER), "/never.css": { ms: null } }, { fast: true });
    stage.stylesMs = 800;
    stage.jump(5000);
    const start = Date.now();
    const before = stage.now();
    await page.evaluate(() => document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/never.css" })));
    await stage.locate("#cart");
    const counted = stage.now() - before;
    const real = Date.now() - start;
    assert.ok(real - counted >= 750, `counted ${counted} of ${real} ms`);
  });

  test("a link, a named target, a <base> and window.open that would open a tab open in the recorded page, once", async (t) => {
    const ways = {
      blank: '<a id="go" target="_blank" rel="noopener" href="/b"><b>Report</b></a>',
      named: '<a id="go" target="help" href="/b">Help</a>',
      base: '<base target="_blank"><a id="go" href="/b">Report</a>',
      script: "<button id=\"go\" onclick=\"window.open('/b')\">Report</button>",
      noopener: "<button id=\"go\" onclick=\"window.open('/b', '_blank', 'noopener,noreferrer')\">Report</button>",
      later: "<button id=\"go\" onclick=\"const w = window.open('', '_blank'); setTimeout(() => { w.location.href = '/b'; }, 100)\">Report</button>",
      frame: '<iframe style="border:0;width:400px;height:200px" srcdoc="<a target=_blank href=/b style=font-size:60px>Report</a>"></iframe>',
    };
    await Promise.all(Object.entries(ways).map(async ([name, body]) => {
      const { stage, page, context, hits, at } = await stageOn(t, { "/": html(body), "/b": html('<h1 id="b">Report</h1>') });
      await stage.click(name === "frame" ? "iframe" : "#go", { ms: 50, ...(name === "frame" && { at: [0.2, 0.2] }), verify: "#b" });
      assert.deepStrictEqual([at(), context.pages().length, hits.filter((h) => h === "/b").length], ["/b", 1, 1], name);
      assert.ok(await page.evaluate(() => !!window.__lc), `${name}: the pointer is drawn on the new page`);
      assert.deepStrictEqual(stage.notes, [], name);
    }));
  });

  test("a sized window stays a window and is noted, and a link into a frame or to a download is left alone", async (t) => {
    const { stage, page, context, at } = await stageOn(t, {
      "/": html("<button id=\"in\" onclick=\"window.open('/login', 'login', 'width=400,height=500')\">Sign in</button> <a id=\"side\" target=\"side\" href=\"/b\">Side</a> <a id=\"file\" target=\"_blank\" download href=\"/b\">Save</a><iframe name=\"side\"></iframe>"),
      "/login": html("Sign in"),
      "/b": html("B"),
    });
    await stage.click("#in", { ms: 50 });
    await stage.click("#side", { ms: 50 });
    await page.locator("#file").evaluate((a) => a.addEventListener("click", (e) => e.preventDefault()));
    await stage.click("#file", { ms: 50 });
    assert.deepStrictEqual([at(), context.pages().length], ["/", 2]);
    assert.strictEqual(new URL(page.frame("side").url()).pathname, "/b");
    assert.strictEqual(await page.locator("#file").getAttribute("target"), "_blank");
    assert.deepStrictEqual([stage.warnings.length, stage.notes.length], [0, 1]);
    assert.match(stage.notes[0].message, /a second window opened at .*\/login and is not in the recording/);
  });
});
