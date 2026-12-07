import { escapeHtml as e } from "../components/shell.js";

export function connectHosting(app, editor) {
  const panel = document.createElement("section");
  panel.className = "host-panel";
  panel.hidden = true;
  app.before(panel);
  let user, dashboard, branch, head, baseline, diff, merge, proposal, issued;
  const published = /^\/d\/([a-f0-9-]{36})$/.exec(location.pathname);
  const api = (path, options) => request(`/api/hosting${path}`, options);
  const path = (action = "") => `/dashboards/${dashboard.id}${action ? "/" + action : ""}`;
  const read = (action) => api(path(action));
  const write = (action, body = {}) => api(path(action), { body });
  const current = () => editor.capture();
  const dirty = () => baseline && baseline !== JSON.stringify(current());
  const notice = (message) => { panel.querySelector("[role=status]").textContent = message; };
  let entries = [];

  function screen(title, body, { back = true } = {}) {
    app.hidden = true;
    panel.hidden = false;
    panel.innerHTML = `<header><div><span>Lensroom workspace</span><h1>${e(title)}</h1></div>
      ${back ? '<button type="button" data-host-action="editor" onclick="void 0">Back to editor</button>' : ""}</header>
      <p class="host-status" role="status"></p>${body}`;
  }
  function auth(message = "") {
    screen(published ? "Sign in to view" : "Sign in to your workspace",
      form("signin", `<label>Account name<input name="login" autocomplete="username"></label>
        <label>Password<input name="password" type="password" autocomplete="current-password"></label>
        <label class="check-row"><input type="checkbox" data-show-password> Show password</label>`, "Sign in"),
      { back: !published });
    notice(message);
  }

  async function open() {
    if (!published && location.pathname !== "/workspace") history.replaceState(null, "", "/workspace");
    user = await api("/session");
    if (published) return viewPublished();
    if (!user) return auth();
    entries = await api("/dashboards");
    if (dashboard) dashboard = await read();
    workspace();
  }

  async function viewPublished() {
    try {
      const share = location.hash.slice(1);
      const result = await api(`/dashboards/${published[1]}/view`, { share });
      if (panel.contains(document.activeElement)) document.activeElement.blur();
      panel.hidden = true;
      app.hidden = false;
      editor.load(result, { readOnly: true, title: result.name });
      app.querySelector("#workspace")?.focus();
    } catch (error) {
      if (user) screen("Dashboard unavailable",
        form("signout", "<p>Sign in with a different account to try again.</p>", "Sign out"), { back: false });
      else auth();
      notice(error.message);
    }
  }

  function workspace() {
    const listing = entries.map((item) => `<li><span><strong>${e(item.name)}</strong><small>${e(item.role)} · ${item.published ? "Published" : "Private draft"}</small></span>
      ${item.role === "viewer" ? (item.published ? `<a href="/d/${item.id}">View dashboard</a>${form("duplicate-release",
        `<input type="hidden" name="id" value="${item.id}">` + label("Copy name", "name"), "Copy published version")}` : "") :
        `<button type="button" onclick="void 0" data-host-action="select" data-id="${item.id}">Manage</button>`}</li>`).join("");
    screen(dashboard?.name || "Your dashboards", `<div class="host-grid">
      <section class="host-card"><h2>Dashboards</h2><p>Signed in as ${e(user.login)}</p><ul class="host-list">${listing || "<li>No dashboards yet.</li>"}</ul>
      ${form("create", label("Dashboard name", "name") + "<p>Save the current editor and dataset as a private dashboard.</p>", "Create from editor")}
      ${form("signout", dirty() ? discard() : "", "Sign out")}</section>
      ${dashboard ? dashboardPanel() : '<section class="host-card"><h2>Publish a dashboard</h2><p>Create from your current analysis or return to the editor to load a dataset. A published revision stays available at its share link.</p></section>'}</div>`);
  }

  function dashboardPanel() {
    const branches = Object.keys(dashboard.branches);
    const revisions = dashboard.revisions.map((item) => [item.id,
      `${item.message} · ${item.author} · ${new Date(item.timestamp).toLocaleString("en-IN")} · ${item.id.slice(0, 7)}`]);
    const active = branch ? `${e(branch)} · ${head?.slice(0, 7)}${dirty() ? " · Uncommitted changes" : ""}` : "Open a branch to edit.";
    const versioning = `
      <section class="host-card"><h2>Branches and commits</h2><p>${active}</p>
      ${form("draft", select("Branch", "branch", branches, branch) + (dirty() ? discard() : ""), "Open committed version")}
      ${branch ? form("commit", label("Commit message", "message"), "Commit editor changes") : ""}
      ${form("branch", label("New branch name", "name") + select("Start from", "revision", revisions, head), "Create branch")}
      ${form("duplicate", label("Copy name", "name") + select("Branch to copy", "branch", branches, branch), "Create independent copy")}
      </section>
      <section class="host-card"><h2>Review changes</h2>
      ${form("diff", select("Compare from", "before", revisions, revisions.at(-1)?.[0]) + select("Compare to", "after", revisions), "Show diff")}
      ${diff ? changeList(diff.changes) + (diff.snapshotChanged ? "<p>Dataset snapshot changed.</p>" : "") : ""}
      ${branches.length > 1 ? form("merge-preview", select("Merge into", "branch", branches, branch) +
        select("From branch", "from", branches, branches.find((item) => item !== (branch || branches[0]))), "Review merge") : ""}
      ${merge ? form("merge", `<p>Merge ${e(merge.from)} into ${e(merge.branch)}. ${merge.conflicts.length ? "Choose a version for each conflict." : "No conflicting changes."}</p>` +
        merge.conflicts.map((item, index) => `<div class="host-conflict"><strong>${e(item.path)}</strong><pre>${e(JSON.stringify({ target: item.ours, source: item.theirs }, null, 2))}</pre>
          ${select("Keep", "resolve_" + index, [["", "Choose a version"], ["ours", "Target branch"], ["theirs", "Source branch"]])}</div>`).join("") +
        (dirty() ? discard() : ""), "Merge branches") : ""}</section>`;
    const sharing = `<section class="host-card"><h2>Publish and share</h2>
      <p>${dashboard.published ? `Published revision <code>${dashboard.published.slice(0, 7)}</code> · ${e(dashboard.visibility)}` : "This dashboard has no published revision."}</p>
      ${dashboard.published ? `<label>Viewer link<input readonly value="${e(location.origin + dashboard.sharePath)}"></label><a href="${e(dashboard.sharePath)}">Open published dashboard</a>` : ""}
      ${dashboard.canPublish ? form("publish", select("Revision", "revision", revisions) +
        approve("Publish this revision and its dataset snapshot to the current audience."), "Publish revision") : ""}
      ${dashboard.canPublish && dashboard.releases.length ? form("rollback", select("Previous release", "revision",
        [...new Set(dashboard.releases.map((item) => item.revision))].map((id) => revisions.find((item) => item[0] === id))) +
        approve("Replace the current release with this revision and its snapshot."), "Roll back release") : ""}
      ${dashboard.role === "owner" ? ownerAccess() : ""}</section>`;
    return `<div class="host-stack">${versioning}${sharing}${chatbotPanel(branches)}</div>`;
  }

  function ownerAccess() {
    return form("sharing", select("Audience", "visibility", [
      ["private", "Private · owner and editors"], ["restricted", "Restricted · invited accounts"],
      ["unlisted", "Unlisted · anyone with the link"], ["public", "Public · anyone"]
    ], dashboard.visibility) + approve("Apply this access policy to the published dataset."), "Save sharing policy") +
    form("rotate", approve("Disable the previous unlisted link."), "Rotate share link") +
    `<h3>Collaborators</h3><ul class="host-list">${dashboard.members.map((item) =>
      `<li>${e(item.login)} · ${e(item.role)}${item.publish ? " · can publish" : ""}</li>`).join("") || "<li>No collaborators added.</li>"}</ul>` +
    form("member", label("Existing account name", "login") + select("Access", "role", [["viewer","Viewer"],["editor","Editor"],["revoke","Revoke access"]]) +
      '<label class="check-row"><input type="checkbox" name="publish"> Allow editor to publish</label>' +
      approve("Apply this collaborator permission."), "Update collaborator");
  }

  function chatbotPanel(branches) {
    return `<section class="host-card"><h2>Chatbot proposals</h2><p>Open a branch and use Sources in the editor to load data from a configured provider. An external chatbot can also submit a proposal to a branch.</p>
      ${dashboard.role === "owner" ? form("token", label("Token label", "label") + select("Target branch", "branch", branches, branch) +
        select("Allowed submission", "scope", [["data","Dataset rows"],["definition","Dashboard definition"]]), "Create chatbot token") : ""}
      ${issued ? `<label>Copy this token now<input readonly value="${e(issued)}" autocomplete="off"></label>` : ""}
      ${dashboard.tokens?.length ? form("revoke-token", select("Chatbot token", "id", dashboard.tokens.map((item) =>
        [item.id, `${item.label} · ${item.branch} · ${item.scope}`])) + approve("Disable further submissions using this token."), "Revoke token") : ""}
      ${dashboard.proposals.length ? form("proposal", select("Pending proposal", "id", dashboard.proposals.map((item) =>
        [item.id, `${item.message} · ${item.branch} · ${item.kind}`]), proposal?.id), "Review proposal") : "<p>No pending proposals.</p>"}
      ${proposal ? `<h3>${e(proposal.message)}</h3>${proposal.changes ? changeList(proposal.changes) :
        `<p>${proposal.rowCount} rows. Preview of the first five.</p><pre>${e(JSON.stringify(proposal.sample, null, 2))}</pre>`}
        ${form("review", select("Decision", "decision", [["accept","Accept as a branch commit"],["reject","Reject proposal"]]) +
          (dirty() ? discard() : ""), "Record decision")}` : ""}
      </section>`;
  }

  function showEditor() {
    panel.hidden = true;
    app.hidden = false;
    editor.render();
    app.querySelector("#workspace")?.focus();
  }

  async function selectDashboard(id) {
    if (dashboard && id !== dashboard.id && dirty()) throw new Error("Commit your current branch changes before switching dashboards.");
    if (dashboard?.id !== id) {
      const next = await api(`/dashboards/${id}`);
      dashboard = next;
      branch = head = baseline = diff = merge = proposal = issued = null;
      editor.unbind();
    }
    workspace();
  }

  async function loadDraft(selected) {
    const result = await read(`draft?branch=${encodeURIComponent(selected)}`);
    branch = selected;
    head = result.head;
    editor.load(result, { dashboardId: dashboard.id, title: dashboard.name, branch });
    baseline = JSON.stringify(current());
  }

  let pending = false;
  async function perform(action, data) {
    if (action === "signin") {
      user = await api("/session", { body: data });
      return open();
    }
    if (action === "signout") {
      if (dirty() && !data.discard) throw new Error("Confirm discarding uncommitted editor changes.");
      await api("/signout", { body: {} });
      user = dashboard = branch = head = baseline = diff = merge = proposal = issued = null;
      editor.resetLocal();
      return auth();
    }
    if (action === "create") {
      if (dirty()) throw new Error("Commit the current branch changes before creating another dashboard.");
      const created = await api("/dashboards", { body: { ...current(), name: data.name } });
      entries = await api("/dashboards");
      await selectDashboard(created.id);
      await loadDraft("main");
      return showEditor();
    }
    if (action === "duplicate-release") {
      const copy = await api(`/dashboards/${data.id}/duplicate`, { body: { name: data.name } });
      entries = await api("/dashboards");
      workspace();
      return notice(`${copy.name} created as a private copy.`);
    }
    if (action === "draft") {
      if (dirty() && !data.discard) throw new Error("Confirm discarding uncommitted editor changes.");
      await loadDraft(data.branch);
      return showEditor();
    }
    if (action === "commit") {
      const captured = current();
      const saved = JSON.parse(baseline);
      const snapshot = JSON.stringify(captured.snapshot) === JSON.stringify(saved.snapshot) ? undefined : captured.snapshot;
      dashboard = await write("commit", { branch, head, message: data.message, definition: captured.definition, snapshot });
      await loadDraft(branch);
    } else if (action === "diff") {
      diff = await read(`diff?${new URLSearchParams(data)}`);
    } else if (action === "merge-preview") {
      merge = { ...data, ...await write(action, data) };
    } else if (action === "merge") {
      if (dirty() && !data.discard) throw new Error("Confirm discarding uncommitted editor changes.");
      const resolutions = Object.fromEntries(merge.conflicts.map((item, index) => [item.path, data["resolve_" + index]]));
      dashboard = await write(action, { ...merge, resolutions });
      if (branch === merge.branch) await loadDraft(branch);
      merge = null;
    } else if (action === "duplicate") {
      const copy = await write(action, data);
      entries = await api("/dashboards");
      workspace();
      return notice(`${copy.name} created as a private copy.`);
    } else if (action === "proposal") {
      const item = dashboard.proposals.find((item) => item.id === data.id);
      proposal = { ...item, ...await read(`proposal?id=${encodeURIComponent(data.id)}`) };
    } else if (action === "review") {
      if (dirty() && !data.discard) throw new Error("Confirm discarding uncommitted editor changes.");
      dashboard = await write(action, { id: proposal.id, accept: data.decision === "accept" });
      if (data.decision === "accept" && proposal.branch === branch) await loadDraft(branch);
      proposal = null;
    } else {
      if (["publish", "rollback", "sharing", "rotate", "member", "revoke-token"].includes(action) && !data.approve) {
        throw new Error("Confirm the change before applying it.");
      }
      const result = await write(action, { ...data, publish: Boolean(data.publish) });
      const { token, ...details } = result;
      dashboard = details;
      issued = token || null;
      if (["publish", "rollback"].includes(action)) entries = await api("/dashboards");
    }
    workspace();
    notice(({ commit: "Commit saved.", branch: "Branch created.", publish: "Revision published.", rollback: "Previous release restored.",
      merge: "Branches merged.", review: "Review recorded.", sharing: "Sharing updated.", rotate: "New share link created.",
      member: "Collaborator access updated.", token: "Chatbot token created.", "revoke-token": "Chatbot token revoked." })[action] || "");
  }

  async function task(run) {
    if (pending) return;
    pending = true;
    panel.setAttribute("aria-busy", "true");
    try { await run(); }
    catch (error) {
      if (panel.hidden || !panel.querySelector("[role=status]")) screen("Workspace unavailable", "", { back: !published });
      notice(error.message);
    } finally {
      pending = false;
      panel.removeAttribute("aria-busy");
    }
  }

  panel.addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.target;
    task(() => perform(form.dataset.hostForm, Object.fromEntries(new FormData(form))));
  });
  panel.addEventListener("click", (event) => {
    const button = event.target.closest("[data-host-action]");
    if (!button || pending) return;
    if (button.dataset.hostAction === "editor") {
      if (!published) history.replaceState(null, "", "/");
      showEditor();
    } else if (button.dataset.hostAction === "select") task(() => selectDashboard(button.dataset.id));
  });
  panel.addEventListener("change", (event) => {
    if (event.target.matches("[data-show-password]")) {
      event.target.form.elements.password.type = event.target.checked ? "text" : "password";
    }
  });
  return { open: () => task(open), start: () => (published || location.pathname === "/workspace") ? task(open) : showEditor() };
}

async function request(path, { body, share } = {}) {
  const result = await fetch(path, { method: body ? "POST" : "GET", cache: "no-store",
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(share ? { "X-Lensroom-Share": share } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}) });
  const payload = await result.json().catch(() => undefined);
  if (!result.ok || payload === undefined) {
    throw new Error(payload?.error || "Start the Lensroom hosting server to use this workspace.");
  }
  return payload;
}

function form(action, fields, button) {
  return `<form novalidate data-host-form="${action}">${fields}<button type="submit">${button}</button></form>`;
}
function label(text, key) { return `<label>${text}<input name="${key}" maxlength="200"></label>`; }
function select(text, key, options, selected) {
  return `<label>${text}<select name="${key}">${options.map((item) => {
    const [value, title] = Array.isArray(item) ? item : [item, item];
    return `<option value="${e(value)}" ${value === selected ? "selected" : ""}>${e(title)}</option>`;
  }).join("")}</select></label>`;
}
function approve(text) { return `<label class="check-row"><input name="approve" type="checkbox"> ${text}</label>`; }
function discard() { return '<label class="check-row"><input name="discard" type="checkbox"> Discard uncommitted editor changes if needed</label>'; }
function changeList(changes) {
  return changes.length ? `<ul class="host-diff">${changes.map((item) =>
    `<li><strong>${e(item.path)}</strong><pre>${e(JSON.stringify({ before: item.before, after: item.after }, null, 2))}</pre></li>`).join("")}</ul>` :
    "<p>No definition changes.</p>";
}
