import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { readJson, queryChatbot, parseChatbotRows } from "./chatbot.js";
import { datasetFromRecords, alignSnapshot } from "../src/data/dataset.js";
import { requireValue as check, validateDefinition, validateSnapshot, validateSnapshotBundle, requireVisualDatasets, diffDefinitions, mergeDefinitions } from "./hosting-data.js";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const secret = () => randomBytes(32).toString("base64url");
const name = (value, label, limit = 100) => {
  check(typeof value === "string" && value.trim() && value.trim().length <= limit, `Enter a valid ${label}.`);
  return value.trim();
};
const cookie = "lensroom_session";
const maxAge = 60 * 60 * 24 * 7;

export function openHosting(file, { origin, env = {}, runChatbot = queryChatbot } = {}) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, login TEXT UNIQUE, salt TEXT, password TEXT);
    CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, account TEXT, expires INTEGER);
    CREATE TABLE IF NOT EXISTS dashboards (id TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS snapshots (id TEXT PRIMARY KEY, dashboard TEXT, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS revisions (id TEXT PRIMARY KEY, dashboard TEXT, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS proposals (id TEXT PRIMARY KEY, dashboard TEXT, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS tokens (id TEXT PRIMARY KEY, dashboard TEXT, body TEXT NOT NULL);
  `);
  const get = (table, id, dashboard) => {
    if (typeof id !== "string") return null;
    const row = dashboard
      ? db.prepare(`SELECT body FROM ${table} WHERE id = ? AND dashboard = ?`).get(id, dashboard)
      : db.prepare(`SELECT body FROM ${table} WHERE id = ?`).get(id);
    return row ? JSON.parse(row.body) : null;
  };
  const put = (table, value, dashboard) => {
    if (dashboard) db.prepare(`INSERT INTO ${table} VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET body=excluded.body`)
      .run(value.id, dashboard, JSON.stringify(value));
    else db.prepare("INSERT INTO dashboards VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET body=excluded.body")
      .run(value.id, JSON.stringify(value));
    return value;
  };
  const list = (table, dashboard) => (dashboard
    ? db.prepare(`SELECT body FROM ${table} WHERE dashboard = ? ORDER BY rowid DESC`).all(dashboard)
    : db.prepare(`SELECT body FROM ${table} ORDER BY rowid DESC`).all()).map(({ body }) => JSON.parse(body));
  const tx = (run) => {
    db.exec("BEGIN IMMEDIATE");
    try { const result = run(); db.exec("COMMIT"); return result; }
    catch (error) { db.exec("ROLLBACK"); throw error; }
  };
  const account = (login) => typeof login === "string" ?
    db.prepare("SELECT * FROM accounts WHERE login = ?").get(login.toLowerCase().trim()) : null;
  const sanitizeAccount = (user) => user ? { id: user.id, login: user.login } : null;
  function createAccount(login, password) {
    login = name(login, "account name").toLowerCase();
    check(/^[a-z0-9][a-z0-9_.-]{2,63}$/.test(login), "Use 3–64 letters, numbers, dots, hyphens or underscores.");
    check(typeof password === "string" && password.length >= 12 && password.length <= 200, "Use a password of 12–200 characters.");
    check(!account(login), "The account name is already in use.", 409);
    const salt = secret();
    const id = randomUUID();
    db.prepare("INSERT INTO accounts VALUES (?, ?, ?, ?)").run(id, login, salt, scryptSync(password, salt, 64).toString("hex"));
    return { id, login };
  }
  const attempts = new Map();
  function signIn(input, request, response) {
    const ip = request.socket?.remoteAddress || "local";
    const now = Date.now();
    for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key);
    const entry = attempts.get(ip) || { count: 0, until: now + 60_000 };
    check(entry.count < 15, "Too many sign-in attempts. Try again in a minute.", 429);
    entry.count++;
    attempts.set(ip, entry);
    const user = account(input.login);
    const pass = typeof input.password === "string" && input.password.length <= 200 ? input.password : "";
    const candidate = scryptSync(pass, user?.salt || "lensroom-invalid-account", 64);
    check(user && timingSafeEqual(candidate, Buffer.from(user.password, "hex")), "Account name or password is incorrect.", 401);
    const token = secret();
    db.prepare("DELETE FROM sessions WHERE expires <= ?").run(now);
    db.prepare("INSERT INTO sessions VALUES (?, ?, ?)").run(hash(token), user.id, now + maxAge * 1000);
    setCookie(response, token, maxAge);
    return sanitizeAccount(user);
  }
  function setCookie(response, value, age) {
    response.setHeader("Set-Cookie", `${cookie}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${origin?.startsWith("https:") ? "; Secure" : ""}`);
  }
  const session = (request) => request.headers.cookie?.match(/(?:^|;\s*)lensroom_session=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1];
  const userFor = (request) => db.prepare("SELECT a.id,a.login FROM sessions s JOIN accounts a ON a.id=s.account WHERE s.id=? AND s.expires>?")
    .get(hash(session(request) || ""), Date.now());
  const roleFor = (dashboard, user) => !user ? undefined : dashboard.owner === user.id ? "owner" :
    dashboard.members[user.id]?.role;
  const editor = (role) => role === "owner" || role === "editor";
  const canPublish = (dashboard, user) => roleFor(dashboard, user) === "owner" || dashboard.members[user?.id]?.publish === true;
  const revision = (dashboard, id) => {
    const result = get("revisions", id, dashboard.id);
    check(result, "Revision not found.", 404);
    return result;
  };
  const snapshot = (dashboard, id) => get("snapshots", id, dashboard.id)?.data;
  const state = (dashboard, commit) => ({ definition: commit.definition, snapshot: snapshot(dashboard, commit.snapshot) });
  const saveSnapshot = (dashboard, data) => put("snapshots", { id: randomUUID(), data }, dashboard.id).id;
  function commit(dashboard, author, message, definition, snapshotId, parents) {
    const saved = put("revisions", {
      id: randomUUID(), author: author.login, message, definition, snapshot: snapshotId, parents,
      timestamp: new Date().toISOString()
    }, dashboard.id);
    return saved;
  }
  function createDashboard(user, title, definition, data) {
    requireVisualDatasets(definition, data);
    const dashboard = {
      id: randomUUID(), name: title, owner: user.id, members: {}, branches: {},
      published: null, releases: [], visibility: "private", shareKey: secret()
    };
    dashboard.branches.main = commit(dashboard, user, "Initial version", definition, saveSnapshot(dashboard, data), []).id;
    return summary(put("dashboards", dashboard), user);
  }
  function summary(dashboard, user) {
    const role = roleFor(dashboard, user);
    return { id: dashboard.id, name: dashboard.name, role, published: Boolean(dashboard.published) };
  }
  function details(dashboard, user) {
    const role = roleFor(dashboard, user);
    const revisions = list("revisions", dashboard.id).map(({ definition, ...meta }) => meta);
    return {
      ...summary(dashboard, user), branches: dashboard.branches, revisions, releases: dashboard.releases,
      published: dashboard.published, canPublish: canPublish(dashboard, user), visibility: dashboard.visibility,
      sharePath: `/d/${dashboard.id}${dashboard.visibility === "unlisted" ? `#${dashboard.shareKey}` : ""}`,
      ...(role === "owner" ? {
        members: Object.entries(dashboard.members).map(([id, member]) => ({ id, ...member })),
        tokens: list("tokens", dashboard.id).map(({ id, label, branch, scope }) => ({ id, label, branch, scope }))
      } : {}),
      proposals: list("proposals", dashboard.id).filter((proposal) => proposal.status === "pending")
        .map(({ id, message, branch, kind, base }) => ({ id, message, branch, kind, base }))
    };
  }
  function branchHead(dashboard, branch) {
    check(typeof branch === "string" && Object.hasOwn(dashboard.branches, branch), "Branch not found.", 404);
    return dashboard.branches[branch];
  }
  function mergePreview(dashboard, input) {
    const ours = revision(dashboard, branchHead(dashboard, input.branch));
    const theirs = revision(dashboard, branchHead(dashboard, input.from));
    check(ours.id !== theirs.id, "Both branches already point to the same revision.", 409);
    const ancestors = (start) => {
      const result = new Map();
      const queue = [[start, 0]];
      for (const [id, depth] of queue) {
        if (result.has(id)) continue;
        result.set(id, depth);
        for (const parent of revision(dashboard, id).parents) queue.push([parent, depth + 1]);
      }
      return result;
    };
    const a = ancestors(ours.id);
    const b = ancestors(theirs.id);
    const [baseId] = [...a.keys()].filter((id) => b.has(id)).sort((x, y) => a.get(x) + b.get(x) - a.get(y) - b.get(y));
    const base = revision(dashboard, baseId);
    const result = mergeDefinitions(
      { definition: base.definition, snapshot: base.snapshot },
      { definition: ours.definition, snapshot: ours.snapshot },
      { definition: theirs.definition, snapshot: theirs.snapshot },
      input.resolutions
    );
    return { ...result, ours: ours.id, theirs: theirs.id };
  }

  async function route(request, response, url) {
    const method = request.method;
    const user = userFor(request);
    const write = method === "POST";
    if (write) {
      const expected = origin || `http://${request.headers.host}`;
      check(request.headers["sec-fetch-site"] !== "cross-site" &&
        (!request.headers.origin || request.headers.origin === expected), "This request must come from Lensroom.", 403);
      check(request.headers["content-type"]?.split(";")[0] === "application/json", "Use application/json.", 415);
    }
    if (url.pathname === "/api/hosting/session") {
      if (write) return signIn(await readJson(request, 16384, 400), request, response);
      if (method === "GET") return user ?? null;
    }
    if (url.pathname === "/api/hosting/signout" && write) {
      db.prepare("DELETE FROM sessions WHERE id=?").run(hash(session(request) || ""));
      setCookie(response, "", 0);
      return null;
    }
    const match = /^\/api\/hosting\/dashboards(?:\/([a-f0-9-]{36})(?:\/([a-z-]+))?)?$/.exec(url.pathname);
    check(match, "Route not found.", 404);
    const [, id, action] = match;
    if (!id) {
      check(user, "Sign in to use your workspace.", 401);
      if (method === "GET") return list("dashboards").filter((item) => roleFor(item, user)).map((item) => summary(item, user));
      check(write, "Method not allowed.", 405);
      const input = await readJson(request, 24 * 1024 * 1024, 400);
      return tx(() => createDashboard(user, name(input.name, "dashboard name"), validateDefinition(input.definition), validateSnapshotBundle(input.snapshot)));
    }
    let dashboard = get("dashboards", id);
    check(dashboard, "Dashboard not found.", 404);
    if (action === "view" && method === "GET") {
      const key = request.headers["x-lensroom-share"];
      const role = roleFor(dashboard, user);
      const listed = dashboard.visibility === "public" ||
        (dashboard.visibility === "unlisted" && typeof key === "string" && timingSafeEqual(Buffer.from(hash(key)), Buffer.from(hash(dashboard.shareKey))));
      const member = role && (dashboard.visibility !== "private" || editor(role));
      check(dashboard.published && (listed || member), "Dashboard unavailable. Sign in with an invited account if access is restricted.", 404);
      return { name: dashboard.name, ...state(dashboard, revision(dashboard, dashboard.published)) };
    }
    if (action === "submit" && write) {
      const token = request.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
      const credential = token && get("tokens", hash(token), id);
      check(credential, "This chatbot token cannot submit to the dashboard.", 403);
      const input = await readJson(request, 10 * 1024 * 1024, 400);
      return tx(() => {
        dashboard = get("dashboards", id);
        check(get("tokens", credential.id, id), "This chatbot token was revoked.", 403);
        const base = branchHead(dashboard, credential.branch);
        const kind = input.kind;
        check(kind === credential.scope, "This chatbot token does not allow this submission.", 403);
        const content = kind === "data"
          ? parseChatbotRows({ rows: input.rows }, "json") : validateDefinition(input.definition);
        const proposal = put("proposals", {
          id: randomUUID(), branch: credential.branch, base, kind, content, status: "pending",
          message: name(input.message, "proposal message", 200)
        }, id);
        return { id: proposal.id, status: proposal.status };
      });
    }
    check(user, "Sign in to use your workspace.", 401);
    const role = roleFor(dashboard, user);
    check(role, "Dashboard not found.", 404);
    if (action === "duplicate" && write && !editor(role)) {
      check(dashboard.visibility !== "private" && dashboard.published, "Dashboard unavailable.", 404);
      const source = state(dashboard, revision(dashboard, dashboard.published));
      const input = await readJson(request, 16_384, 400);
      dashboard = get("dashboards", id);
      check(roleFor(dashboard, user) && dashboard.visibility !== "private" && dashboard.published, "Dashboard unavailable.", 404);
      return tx(() => createDashboard(user, name(input.name, "dashboard name"), source.definition, source.snapshot));
    }
    check(editor(role), "Editing access is required.", 403);
    if (method === "GET" && !action) return details(dashboard, user);
    if (method === "GET" && action === "draft") {
      const head = revision(dashboard, branchHead(dashboard, url.searchParams.get("branch") || "main"));
      return { head: head.id, ...state(dashboard, head) };
    }
    if (method === "GET" && action === "diff") {
      const before = revision(dashboard, url.searchParams.get("before"));
      const after = revision(dashboard, url.searchParams.get("after"));
      return { changes: diffDefinitions(before.definition, after.definition), snapshotChanged: before.snapshot !== after.snapshot };
    }
    if (method === "GET" && action === "proposal") {
      const proposal = get("proposals", url.searchParams.get("id"), id);
      check(proposal?.status === "pending", "Proposal is no longer available.", 404);
      const before = revision(dashboard, proposal.base);
      return proposal.kind === "data" ? { rowCount: proposal.content.length, sample: proposal.content.slice(0, 5) } :
        { changes: diffDefinitions(before.definition, proposal.content) };
    }
    check(write, "Method not allowed.", 405);
    const input = await readJson(request, action === "commit" ? 24 * 1024 * 1024 : 256 * 1024, 400);
    if (action === "chatbot") {
      check(editor(roleFor(get("dashboards", id), user)), "Editing access is required.", 403);
      const provider = workspaceProvider(env, dashboard.owner);
      const rows = await runChatbot(input, provider, { signal: AbortSignal.timeout(60_000) });
      check(editor(roleFor(get("dashboards", id), user)), "Editing access is required.", 403);
      return { rows };
    }
    return tx(() => {
      dashboard = get("dashboards", id);
      check(editor(roleFor(dashboard, user)), "Editing access is required.", 403);
      return update(dashboard, action, input, user);
    });
  }

  function update(dashboard, action, input, user) {
    const id = dashboard.id;
    if (action === "duplicate") {
      const source = state(dashboard, revision(dashboard, branchHead(dashboard, input.branch || "main")));
      return createDashboard(user, name(input.name, "dashboard name"), source.definition, source.snapshot);
    }
    if (action === "commit") {
      const head = branchHead(dashboard, input.branch);
      check(head === input.head, "This branch advanced. Reload its latest revision before committing.", 409);
      const definition = validateDefinition(input.definition);
      const data = input.snapshot ? validateSnapshotBundle(input.snapshot) : null;
      const previous = revision(dashboard, head);
      requireVisualDatasets(definition, data ?? snapshot(dashboard, previous.snapshot));
      const snapshotId = data ? saveSnapshot(dashboard, data) : previous.snapshot;
      dashboard.branches[input.branch] = commit(dashboard, user, name(input.message, "commit message", 200), definition, snapshotId, [head]).id;
    } else if (action === "branch") {
      const branch = name(input.name, "branch name");
      check(/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(branch) && !["constructor", "prototype"].includes(branch), "Use letters, numbers, dots, hyphens or underscores.");
      check(!Object.hasOwn(dashboard.branches, branch), "A branch already has that name.", 409);
      dashboard.branches[branch] = revision(dashboard, input.revision).id;
    } else if (action === "merge-preview" || action === "merge") {
      const preview = mergePreview(dashboard, { ...input, resolutions: input.resolutions ?? {} });
      if (action === "merge-preview") return { ...preview, definition: undefined };
      check(input.ours === preview.ours && input.theirs === preview.theirs, "A branch advanced. Review the merge again.", 409);
      check(!preview.conflicts.length, "Resolve every listed conflict before merging.", 409);
      const merged = preview.definition;
      requireVisualDatasets(merged.definition, snapshot(dashboard, merged.snapshot));
      dashboard.branches[input.branch] = commit(dashboard, user, `Merge ${input.from} into ${input.branch}`,
        validateDefinition(merged.definition), merged.snapshot, [preview.ours, preview.theirs]).id;
    } else if (action === "publish" || action === "rollback") {
      check(canPublish(dashboard, user), "Publishing permission is required.", 403);
      const chosen = revision(dashboard, input.revision);
      if (action === "rollback") check(dashboard.releases.some((item) => item.revision === chosen.id), "Choose a previously published revision.");
      dashboard.published = chosen.id;
      dashboard.releases.unshift({ revision: chosen.id, action, by: user.login, timestamp: new Date().toISOString() });
    } else if (action === "review") {
      const proposal = get("proposals", input.id, id);
      check(proposal?.status === "pending", "Proposal is no longer pending.", 404);
      if (input.accept === true) {
        const head = branchHead(dashboard, proposal.branch);
        check(head === proposal.base, "The target branch advanced. Ask the chatbot to resubmit.", 409);
        const previous = revision(dashboard, head);
        let snapshotId = previous.snapshot;
        if (proposal.kind === "data") {
          const bundle = snapshot(dashboard, previous.snapshot);
          const current = bundle.datasets?.[bundle.defaultDatasetId] ?? bundle;
          const next = validateSnapshot(datasetFromRecords(proposal.content, current.name));
          const compatible = alignSnapshot(current, next);
          check(compatible.compatible, "The proposal changes column names or types. The current snapshot was kept.", 409);
          snapshotId = saveSnapshot(dashboard, bundle.datasets ? {
            ...bundle, datasets: { ...bundle.datasets, [bundle.defaultDatasetId]: compatible.dataset }
          } : compatible.dataset);
        }
        const definition = proposal.kind === "data" ? previous.definition : proposal.content;
        requireVisualDatasets(definition, snapshot(dashboard, snapshotId));
        dashboard.branches[proposal.branch] = commit(dashboard, user, proposal.message, definition, snapshotId, [head]).id;
      }
      put("proposals", { ...proposal, status: input.accept === true ? "accepted" : "rejected" }, id);
    } else {
      check(dashboard.owner === user.id, "Only the owner can change access or chatbot tokens.", 403);
      if (action === "sharing") {
        check(["private", "restricted", "unlisted", "public"].includes(input.visibility), "Choose a sharing mode.");
        dashboard.visibility = input.visibility;
      } else if (action === "rotate") {
        dashboard.shareKey = secret();
      } else if (action === "member") {
        const member = account(input.login);
        check(member && member.id !== user.id, "Choose another existing Lensroom account.");
        if (input.role === "revoke") delete dashboard.members[member.id];
        else {
          check(["editor", "viewer"].includes(input.role), "Choose viewer or editor access.");
          dashboard.members[member.id] = { login: member.login, role: input.role, publish: input.role === "editor" && input.publish === true };
        }
      } else if (action === "token") {
        branchHead(dashboard, input.branch);
        check(["data", "definition"].includes(input.scope), "Choose what the chatbot can submit.");
        const token = secret();
        put("tokens", { id: hash(token), label: name(input.label, "token label"), branch: input.branch, scope: input.scope }, id);
        return { token, ...details(dashboard, user) };
      } else if (action === "revoke-token") {
        check(get("tokens", input.id, id), "Token not found.", 404);
        db.prepare("DELETE FROM tokens WHERE id=? AND dashboard=?").run(input.id, id);
      } else {
        check(false, "Route not found.", 404);
      }
    }
    put("dashboards", dashboard);
    return details(dashboard, user);
  }

  async function middleware(request, response, next) {
    const url = new URL(request.url, "http://lensroom.local");
    if (!url.pathname.startsWith("/api/hosting/")) return next();
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "no-referrer");
    try {
      if (origin) check(request.headers.host === new URL(origin).host, "Open the configured Lensroom origin.", 403);
      const result = await route(request, response, url);
      response.end(JSON.stringify(result));
    } catch (error) {
      response.statusCode = error.statusCode || 500;
      response.end(JSON.stringify({ error: error.statusCode ? error.message : "Lensroom could not complete the request." }));
    }
  }
  return { middleware, createAccount, close: () => db.close() };
}

function workspaceProvider(env, owner) {
  // Operator-managed server settings. Workspace owners cannot set network destinations.
  const prefix = `LENSROOM_WORKSPACE_${owner.replaceAll("-", "_").toUpperCase()}_`;
  return Object.fromEntries(["OPENAI_API_KEY", "OPENAI_MODEL", "LENSROOM_CHATBOT_URL",
    "LENSROOM_CHATBOT_FORMAT", "LENSROOM_CHATBOT_API_KEY", "LENSROOM_CHATBOT_MODEL"]
    .map((key) => [key, env[prefix + key]]));
}
