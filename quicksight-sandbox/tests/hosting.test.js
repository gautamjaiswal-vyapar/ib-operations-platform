import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { openHosting } from "../server/hosting.js";
import { defaultDefinition } from "../src/app/state.js";
import { alignSnapshot, parseCsv } from "../src/data/dataset.js";
import { renderApp } from "../src/components/shell.js";
import { createStore } from "../src/app/state.js";

const fixture = () => parseCsv("Region,Revenue\nWest,120\n", "Sales.csv");

test("owner and invited account exercise hosted revisions, access, and chatbot failure", async (t) => {
  const service = openHosting(":memory:", {
    runChatbot: async () => { throw Object.assign(new Error("Provider unavailable"), { statusCode: 502 }); }
  });
  t.after(service.close);
  const password = "a-local-test-password";
  service.createAccount("alice", password);
  service.createAccount("bob", password);

  async function call(path, { body, session, headers = {} } = {}, expected = 200) {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    Object.assign(req, { url: "/api/hosting" + path, method: body === undefined ? "GET" : "POST",
      headers: { host: "localhost", "content-type": "application/json", cookie: session, ...headers } });
    const output = {};
    const res = { statusCode: 200, setHeader(key, value) { output[key] = value; }, end(payload) { output.body = JSON.parse(payload); } };
    await service.middleware(req, res, () => assert.fail("API request was not handled"));
    assert.equal(res.statusCode, expected, `Request ${path}: ${JSON.stringify(output.body)}`);
    return output;
  }
  const login = async (login) => (await call("/session", { body: { login, password } }))["Set-Cookie"].split(";")[0];
  const alice = await login("alice");
  const bob = await login("bob");
  const a = (body) => ({ session: alice, body });
  const orig = defaultDefinition();
  const { body: project } = await call("/dashboards", a({ name: "Sales", definition: orig, snapshot: fixture() }));
  const path = "/dashboards/" + project.id;
  const get = async (action = "") => (await call(path + action, a())).body;
  const post = async (action, body) => (await call(path + "/" + action, a(body))).body;
  const initial = (await get()).branches.main;
  await call(path + "/view", {}, 404);
  await call(path + "/draft", { session: bob }, 404);
  await call(path + "/sharing", { ...a({ visibility: "public" }), headers: { origin: "https://somewhere.example" } }, 403);

  await post("branch", { name: "experiment", revision: initial });
  const alternate = defaultDefinition();
  alternate.sheets[0].visuals[0].title = "Test KPI";
  const theirs = (await post("commit", { branch: "experiment", head: initial, message: "Rename KPI", definition: alternate })).branches.experiment;
  const main = defaultDefinition();
  main.sheets[0].name = "Head office";
  const ours = (await post("commit", { branch: "main", head: initial, message: "Rename sheet", definition: main })).branches.main;
  await call(path + "/commit", a({ branch: "main", head: initial, message: "Stale", definition: main }), 409);
  const diff = await get(`/diff?before=${initial}&after=${theirs}`);
  assert.equal(diff.changes[0].after, "Test KPI");
  const comparison = await post("merge-preview", { branch: "main", from: "experiment" });
  assert.deepEqual(comparison.conflicts, []);
  const release = (await post("merge", { branch: "main", from: "experiment", ours, theirs })).branches.main;
  await post("publish", { revision: initial });
  await post("publish", { revision: release });
  await post("member", { login: "bob", role: "viewer" });
  await post("sharing", { visibility: "restricted" });
  await call(path + "/view", {}, 404);
  const published = () => call(path + "/view", { session: bob });
  const { body: output } = await published();
  assert.equal(output.definition.sheets[0].name, "Head office");
  assert.equal(output.definition.sheets[0].visuals[0].title, "Test KPI");
  assert.equal(output.snapshot.rows[0][1], 120);
  const viewer = createStore();
  Object.assign(viewer, output.definition, { mode: "dashboard", hosted: { readOnly: true, title: output.name },
    datasetId: "published", datasets: { published: output.snapshot } });
  const html = renderApp(viewer);
  assert.match(html, /Test KPI/);
  assert.doesNotMatch(html, /id="source-menu"|id="definition-menu"|id="hosting-menu"/);
  await call(path + "/draft", { session: bob }, 403);
  await call(path + "/publish", { session: bob, body: { revision: initial } }, 403);
  const fresh = defaultDefinition();
  fresh.sheets[0].name = "Unpublished";
  const draft = (await post("commit", { branch: "main", head: release, message: "Unpublished", definition: fresh })).branches.main;
  assert.equal((await published()).body.definition.sheets[0].name, "Head office");
  await post("rollback", { revision: initial });
  assert.equal((await published()).body.definition.sheets[0].name, "Overview");

  const { token } = await post("token", { label: "Provider", branch: "main", scope: "data" });
  const inbound = (body) => ({ body, headers: { authorization: "Bearer " + token } });
  await call(path + "/submit", inbound({ kind: "definition", definition: orig }), 403);
  const { body: proposal } = await call(path + "/submit", inbound({
    kind: "data", message: "Latest numbers", rows: [{ Revenue: 180, Region: "West" }]
  }));
  assert.equal((await get("/draft")).head, draft);
  assert.equal((await get(`/proposal?id=${proposal.id}`)).rowCount, 1);
  await post("review", { id: proposal.id, accept: true });
  const reviewed = await get("/draft");
  const revenue = fixture().fields[1].key;
  assert.equal(reviewed.snapshot.rows[0][reviewed.snapshot.fields.find((field) => field.key === revenue).index], 180);
  await call(path + "/chatbot", a({ provider: "chatgpt", prompt: "Get latest data", sourceText: "West,180" }), 502);
  assert.equal((await published()).body.snapshot.rows[0][1], 120);
  await post("member", { login: "bob", role: "revoke" });
  await call(path + "/view", { session: bob }, 404);

  const shared = await post("sharing", { visibility: "unlisted" });
  const oldKey = shared.sharePath.split("#")[1];
  await call(path + "/view", { headers: { "x-lensroom-share": oldKey } });
  await post("rotate", {});
  await call(path + "/view", { headers: { "x-lensroom-share": oldKey } }, 404);
  const copy = await post("duplicate", { name: "Private copy" });
  assert.notEqual(copy.id, project.id);
  const copied = (await call("/dashboards/" + copy.id, a())).body;
  assert.equal(copied.revisions.length, 1);
  assert.equal(copied.visibility, "private");
  assert.equal(copied.published, null);
  assert.deepEqual(copied.members, []);

  const mixedDefinition = defaultDefinition();
  mixedDefinition.sheets[0].visuals[0].datasetId = "sales";
  mixedDefinition.sheets[0].visuals[1].datasetId = "inventory";
  const mixed = (await call("/dashboards", a({ name: "Mixed sources", definition: mixedDefinition,
    snapshot: { defaultDatasetId: "sales", datasets: { sales: fixture(), inventory: parseCsv("Warehouse,Units\nDepot,8\n", "Stock.csv") } }
  }))).body;
  const mixedPath = "/dashboards/" + mixed.id;
  const mixedHead = (await call(mixedPath, a())).body.branches.main;
  await call(mixedPath + "/publish", a({ revision: mixedHead }));
  await call(mixedPath + "/sharing", a({ visibility: "public" }));
  const mixedView = (await call(mixedPath + "/view")).body;
  assert.deepEqual(Object.keys(mixedView.snapshot.datasets), ["sales", "inventory"]);
  assert.equal(mixedView.definition.sheets[0].visuals[1].datasetId, "inventory");
  assert.equal(mixedView.snapshot.datasets.inventory.rows[0][1], 8);
});

test("CSV refresh aligns existing columns by name while preserving visual IDs", () => {
  const current = fixture();
  const next = parseCsv("New metric,Revenue,Region\n3,200,West\n");
  const aligned = alignSnapshot(current, next);
  assert.equal(aligned.compatible, true);
  assert.equal(aligned.dataset.fields[1].key, current.fields[1].key);
  assert.equal(aligned.dataset.fields[2].key, current.fields[0].key);
  assert.equal(new Set(aligned.dataset.fields.map((field) => field.key)).size, 3);
});
