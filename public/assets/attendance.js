// Attendance: the Organizer's and co-organizers' page. Sign in, make a list (from a Voter List file or an uploaded sheet), make a session, then five steps: choose the list, sessions (and the self-mark window),
// show the list and mark attendance, see the count live, close and download the sheet.
// AT-4: marking and closing each have a second step on the page (a panel with "No, go back" and "Yes ..."; no browser dialog, no tick box), the list is paged and can be searched, the count refreshes by itself
// without redrawing the page (so focus and typed text stay), every read bypasses the browser cache (ui.js), a saved write never leaves a form that could be sent twice, and a sign-out by the server (401) clears everything of the person.
// Plain page, no framework. Every value goes in as text (no innerHTML). The server decides who may do what; the buttons only follow what the server says.
// Ported from the Voter List page (A9). Changed from the source: the list comes from a signed Voter List file or an uploaded sheet; an uploaded list is always labelled as not verified;
// the sheet preview and its refusal are shown and the button that makes the list stays off until a preview passes; there is no link to terms (none exist yet).
(function () {
  const { el, api, toast, fail } = window.VL;
  const root = document.getElementById("app");
  const S = { me: null, sid: null, sessions: [], sid2: null, detail: null, find: "", offset: 0, codeSent: false, email: "", open: "list", ep: 0, lt: 0, dt: 0, detailSid: null, busy: new Set(), pending: null, stale: false, timer: null, rows: new Map(), liveNode: null, listWin: null, lw: 0 };
  const POLL_MS = 20000;   // the count refreshes this often while a session that is open is on the screen AND the tab is in view (the line of step 4 says so)
  // 0.19.0: a hidden tab sends nothing and keeps no timer; each poll is a count-only read (counts and status), and the full read follows only when something changed.
  const hiddenTab = () => typeof document !== "undefined" && document.visibilityState === "hidden";
  // Stale answers: `ep` changes on sign-out and on every fresh start (boot), `lt` and `dt` count the loads of the sessions and of one session. An answer is used only when nothing of these moved since the request left; a late or out-of-order answer is dropped.
  // `S.busy` holds the writes in flight, so a second press of the same button (or of the same person's mark) sends nothing.
  /** The words that go with every uploaded list, wherever it is named. */
  const UPLOAD_LABEL = "Uploaded by the Organizer, not verified by a Voter List";
  const FILE_LABEL = "From a Voter List file, checked against its signature";
  const labelOf = (l) => (l.source === "upload" ? UPLOAD_LABEL : FILE_LABEL);
  const list = () => (S.me ? S.me.lists.find((l) => l.id === S.sid) || null : null);
  const isOrg = () => !!list() && list().role === "organizer";
  const base = () => `/api/lists/${S.sid}/attendance/sessions`;
  const linkOf = (l) => "/attend/" + l.verifySlug;
  const maskMail = (e) => (/@[^@.]+$/.test(e) ? e.replace(/^(.)[^@]*@/, "$1****@") : e.replace(/^(.).*(@)(.).*(\..+)$/, "$1****$2$3****$4"));
  const when = (s) => window.VL.localTime(s);
  // The one spoken status of the page (a polite live region that lives outside the parts the page redraws, so a screen reader hears each change once).
  const say = (msg) => { const n = document.getElementById("status"); if (n) n.textContent = msg; };
  /** A server refusal that says the person is signed out (401) clears everything of the person and shows the sign-in page. Returns true when it did. */
  function lost(e) {
    if (!e || e.status !== 401) return false;
    stopPoll(); S.ep++; S.lt++; S.dt++; S.me = null; S.sid = null; S.sessions = []; S.sid2 = null; S.detail = null; S.detailSid = null; S.pending = null; S.stale = false; S.find = ""; S.offset = 0; S.email = ""; S.codeSent = false; S.listWin = null; S.rows = new Map(); S.liveNode = null;
    drawSignIn(); say("Please sign in."); return true;
  }
  const bad = (e) => { if (!lost(e)) fail(e); };
  /** Forget what belongs to one session or list (a switch of either): the find box, the page, an open question, the stale mark. */
  function resetView() { stopPoll(); S.find = ""; S.offset = 0; S.pending = null; S.stale = false; S.rows = new Map(); S.liveNode = null; }

  // A first load that fails must never leave the bare "Loading…" line: it shows a plain, kind message and a button to try again. (No sign-in (401) is not a failure: that opens the sign-in page.)
  function drawFailed(e, again) {
    root.replaceChildren(el("div", { class: "page" }, el("div", { class: "hero" }, el("h1", {}, "Attendance")),
      el("section", { class: "card" }, el("p", { class: "note bad", role: "alert" }, "This page could not be opened just now. Nothing was changed. Please try again."), e && e.status !== undefined && e.message ? el("p", { class: "tiny muted" }, e.message) : null,
        el("div", { class: "row" }, el("button", { class: "btn brass", type: "button", on: { click: again } }, "Try again")))));
  }
  async function boot(pick) {
    const ep = ++S.ep;
    try {
      try { S.me = await api("GET", "/api/attendance/lists"); } catch (e) { if (e.status !== 401) throw e; S.me = null; }
      if (ep !== S.ep) return;
      if (!S.me) { drawSignIn(); return; }
      const want = pick || (location.hash.match(/^#\/(lst_[0-9a-f]+)/) || [])[1];
      S.sid = S.me.lists.some((l) => l.id === want) ? want : S.me.lists[0] ? S.me.lists[0].id : null;
      S.sid2 = null; S.detail = null; S.detailSid = null; S.lt++; S.dt++; S.listWin = null; resetView();
      S.open = S.sid ? "sessions" : "list";
      if (S.sid) await loadSessions(); else draw();
    } catch (e) { if (ep === S.ep && !lost(e)) drawFailed(e, () => boot(pick)); }
  }
  /** Load the sessions of the chosen list. Returns false (and changes nothing) when the answer is no longer wanted: another list was chosen, or the person signed out, since it was asked for. */
  async function loadSessions() {
    const ep = S.ep, sid = S.sid, tok = ++S.lt;
    const r = await api("GET", base());
    if (ep !== S.ep || sid !== S.sid || tok !== S.lt) return false;
    S.sessions = r.sessions;
    if (S.sid2) await loadDetail(S.sid2, true);
    if (ep !== S.ep || sid !== S.sid || tok !== S.lt) return false;
    draw(); return true;
  }
  /** Read one session (with the find box and the page). A read that fails because the person is signed out goes to the sign-in page; any other failure of a quiet read keeps what is on the screen and says that it may be out of date. */
  async function loadDetail(id, quiet) {
    const ep = S.ep, sid = S.sid, tok = ++S.dt;
    S.sid2 = id;
    try {
      const d = await api("GET", base() + "/" + id + "?find=" + encodeURIComponent(S.find) + (S.offset ? "&offset=" + S.offset : ""));
      if (ep !== S.ep || sid !== S.sid || tok !== S.dt) return;
      S.detail = d; S.detailSid = sid; S.stale = false;
    } catch (e) {
      if (ep !== S.ep || sid !== S.sid || tok !== S.dt) return;
      if (lost(e)) return;
      if (quiet && S.detail && S.detailSid === sid && S.detail.session.id === id && e.status !== 404 && e.status !== 403 && e.status !== 410) { S.stale = true; return; }   // what is shown stays, marked as possibly old
      S.sid2 = null; S.detail = null; S.detailSid = null; if (!quiet) fail(e);
    }
  }
  async function signOut() { try { await api("POST", "/api/auth/logout", {}); } catch { /* already out */ } stopPoll(); S.ep++; S.lt++; S.dt++; S.me = null; S.sid = null; S.sid2 = null; S.detail = null; S.detailSid = null; S.pending = null; S.stale = false; S.rows = new Map(); S.liveNode = null; S.listWin = null; drawSignIn(); say("You are signed out."); }

  // ------------------------------------------------------------------------------------------------ sign in
  function drawSignIn() {
    const err = window.VL.err(); const body = [];
    if (!S.codeSent) {
      const em = el("input", { id: "em", type: "email", autocomplete: "email", required: true, value: S.email, placeholder: "name@example.com" });
      const btn = el("button", { class: "btn brass big", type: "submit" }, "Send a code"); const cap = window.VL.captcha();
      body.push(el("p", { class: "muted" }, "We will e-mail a 6-digit code. There is no password."),
        el("form", { on: { submit: async (e) => { e.preventDefault(); err.clear(); S.email = em.value.trim(); await window.VL.busy(btn, async () => { try { await api("POST", "/api/auth/start", { email: S.email, turnstileToken: cap.token() }); S.codeSent = true; drawSignIn(); devHint(); } catch (x) { err.show(x.message); cap.reset(); } }); } } },
          el("label", { for: "em" }, "E-mail ID"), em, cap.node, err, el("div", { class: "row" }, btn)));
    } else {
      const cd = el("input", { id: "cd", class: "codebox", type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: "14", required: true, placeholder: "000000" });
      const btn = el("button", { class: "btn brass big", type: "submit" }, "Continue");
      body.push(el("p", {}, "If this e-mail ID is set up, a 6-digit code is on its way to ", el("b", {}, maskMail(S.email)), ". It works for 10 minutes."), el("p", { id: "devhint", class: "note hidden" }),
        el("form", { on: { submit: async (e) => { e.preventDefault(); err.clear(); await window.VL.busy(btn, async () => { try { await api("POST", "/api/auth/verify", { email: S.email, code: cd.value }); S.codeSent = false; await boot(); } catch (x) { err.show(x.message); cd.focus(); } }); } } },
          el("label", { for: "cd" }, "The code"), cd, err,
          el("div", { class: "row" }, btn, el("button", { class: "btn ghost", type: "button", on: { click: () => { S.codeSent = false; drawSignIn(); } } }, "Use a different e-mail ID"))));
    }
    root.replaceChildren(el("div", { class: "page" }, el("div", { class: "hero" }, el("h1", {}, "Attendance"), el("p", { class: "muted" }, "Make a session, mark who is present, close it and download the sheet. For Organizers and co-organizers.")),
      el("section", { class: "step now" }, el("header", {}, el("span", { class: "dot now" }, "1"), el("h2", {}, "Sign in")), el("div", { class: "body" }, body)),
      el("p", { class: "tiny muted center" }, "Voters do not sign in here. They use the link of the list.")));
    document.getElementById("who").replaceChildren();
  }
  async function devHint() {
    if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
    try { const j = await (await fetch(`/dev/code?to=${encodeURIComponent(S.email)}`)).json(); const n = document.getElementById("devhint"); if (n && j.code) { n.textContent = "Test mode: the code is " + j.code; n.classList.remove("hidden"); } } catch { /* not the dev server */ }
  }

  // ------------------------------------------------------------------------------------------------ the page
  function draw() {
    const who = document.getElementById("who");
    who.replaceChildren(el("span", { class: "tiny" }, S.me.email), " ", el("button", { class: "btn ghost small", type: "button", on: { click: signOut } }, "Sign out"));
    const l = list();
    const go = (k) => { S.open = k; S.pending = null; draw(); window.VL.focusStep(k); };
    const d = S.detail && S.detailSid === S.sid ? S.detail : null;
    const has = !!d;
    const live = has ? d.session.counts.present + " of " + d.session.counts.eligible + " present." : "";
    const steps = [
      { key: "list", short: "List", title: "Step 1. Choose or make the list", state: l ? "done" : "now", summary: l ? l.name : "", open: S.open === "list", body: listBody },
      { key: "sessions", short: "Sessions", title: "Step 2. Sessions", state: !l ? "locked" : S.sessions.length ? "done" : "now", summary: l ? window.VL.plural(S.sessions.length, "session") : "", open: S.open === "sessions", lockedNote: "Opens after a list is chosen", body: sessionsBody },
      { key: "mark", short: "Mark", title: "Step 3. Show the list and mark attendance", state: !has ? "locked" : "now", summary: has ? d.session.title : "", open: S.open === "mark", lockedNote: "Opens after a session is chosen", body: showBody },
      { key: "live", short: "Count", title: "Step 4. See the count live", state: !has ? "locked" : "todo", summary: live, open: S.open === "live", lockedNote: "Opens after a session is chosen", body: liveBody },
      { key: "close", short: "Close", title: "Step 5. Close the attendance and download", state: !has ? "locked" : d.session.status === "closed" ? "done" : "todo", summary: has ? (d.session.status === "open" ? "Open for marking" : "Closed") : "", open: S.open === "close", lockedNote: "Opens after a session is chosen", body: closeBody },
    ];
    root.replaceChildren(el("div", { class: "page" }, el("div", { class: "hero" }, el("h1", {}, "Attendance"), l ? el("p", { class: "muted" }, l.name, " (", l.role === "organizer" ? "Organizer" : "Co-organizer", ")") : null,
      l && l.source === "upload" ? el("p", { class: "note" }, UPLOAD_LABEL, ".") : null), window.VL.stepbar(steps, go), window.VL.stepcards(steps, go)));
    schedulePoll();
  }
  /** One line at the top of a step: where this step stands. */
  const statusLine = (text, bad2) => el("p", { class: "note" + (bad2 ? " bad" : "") }, text);

  function listBody() {
    const l = S.me.lists; const out = [];
    out.push(statusLine(list() ? ["Chosen: ", list().name] : "No list is chosen yet."));
    out.push(l.length ? el("p", {}, "Choose the list that people will be marked from.") : el("p", { class: "note" }, "There is no list yet. Bring in a Voter List file, or upload a sheet, below."));
    for (const x of l) out.push(el("div", { class: "row" }, el("button", { class: "btn" + (x.id === S.sid ? " brass" : " ghost"), type: "button", on: { click: async () => { S.sid = x.id; S.sid2 = null; S.detail = null; S.detailSid = null; S.lt++; S.dt++; S.listWin = null; S.lw++; resetView(); location.hash = "#/" + x.id; S.open = "sessions"; try { await loadSessions(); } catch (e) { if (S.sid === x.id) bad(e); } } } }, x.name), el("span", { class: "tiny muted" }, labelOf(x))));
    out.push(el("h3", {}, "From a Voter List file"), ...fileForm(), el("h3", {}, "Upload a sheet"), ...uploadForm());
    return out;
  }

  // A signed file from the Voter List. The server checks the signature, who it was issued to and its age; this page only sends it and shows the answer (there is no dry run for a file).
  function fileForm() {
    const err = window.VL.err(); const out = el("div"); const note = el("div");
    const file = el("input", { id: "sf", type: "file", accept: ".json,application/json" });
    const btn = el("button", { class: "btn brass", type: "button" }, "Check and use this file");
    let chosen = 0;   // counts changes of the chosen file: a file read for an earlier choice is never sent
    file.addEventListener("change", () => { chosen++; });
    btn.addEventListener("click", () => { if (S.busy.has("file")) return; S.busy.add("file"); return window.VL.busy(btn, async () => {
      err.clear(); window.VL.fill(note);
      const ep = S.ep, mine = chosen;
      try {
        const f = file.files && file.files[0]; if (!f) throw new Error("Please choose a file.");
        let doc; try { doc = JSON.parse(await f.text()); } catch { throw new Error("This is not a voter list file (we could not read it as JSON), so nothing was imported."); }
        if (mine !== chosen || file.files[0] !== f || ep !== S.ep) return;   // another file was chosen (or the person signed out) while this one was read: send nothing
        const x = await api("POST", "/api/attendance/lists/from-snapshot", doc);
        if (ep !== S.ep) return;   // signed out meanwhile: the late answer does not bring the page back
        toast(x.message || "The list is ready.");
        if (x.listId) await boot(x.listId); else draw();
      } catch (e) { if (ep === S.ep) err.show(e.message); }
    }).finally(() => { S.busy.delete("file"); }); });
    out.append(el("p", { class: "tiny muted" }, "The Organizer of a Voter List asks it for a file of the final list, and sends that file here. The file holds names and e-mail IDs, so please keep it private."),
      el("label", { for: "sf" }, "Voter List file"), file, err, note, el("div", { class: "row" }, btn));
    return [out];
  }

  function uploadForm() {
    const err = window.VL.err(); const out = el("div");
    const title = el("input", { id: "ut", type: "text", maxlength: "80", required: true });
    const country = el("select", { id: "uc" }, (S.me.countries || []).map((c) => el("option", { value: c }, c)));
    const fmt = el("select", { id: "uf" }, [["paste", "Paste the rows"], ["csv", "CSV file"], ["xlsx", "Excel file"]].map(([v, t]) => el("option", { value: v }, t)));
    const text = el("textarea", { id: "ux", rows: "6", placeholder: "Flat / House / Member ID, Name, E-mail ID" });
    const file = el("input", { id: "ufile", type: "file", accept: ".csv,.xlsx" });
    const read = () => new Promise((ok, no) => {
      if (fmt.value === "paste") return ok({ text: text.value });
      const f = file.files && file.files[0]; if (!f) return no(new Error("Please choose a file."));
      const r = new FileReader(); r.onerror = () => no(new Error("That file could not be read.")); r.onload = () => { const b = new Uint8Array(r.result); let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); ok(fmt.value === "csv" ? { text: new TextDecoder().decode(b) } : { base64: btoa(s) }); };
      r.readAsArrayBuffer(f);
    });
    const note = el("div", { id: "up-note" });
    // The button that makes the list stays off until a check of THIS input has passed, and it sends exactly the request that was checked.
    // `gen` moves on every change of the input, every new check, every make and every sign-out or fresh start (S.ep); an answer counts only if `gen` and S.ep are what they were when its request left.
    // `checked` is the request body of the check that passed (file bytes read at that time included): "Make the list" sends that body, not what the boxes hold now.
    const make = el("button", { class: "btn brass", type: "button", disabled: true }, "Make the list");
    let gen = 0, checked = null; const ep0 = S.ep;
    const live = (g) => g === gen && ep0 === S.ep;
    const reset = () => { gen++; checked = null; make.disabled = true; window.VL.fill(note); };
    const check = async () => {
      reset(); err.clear(); const g = gen;
      try {
        const body = { title: title.value, country: country.value, format: fmt.value, dryRun: true, ...(await read()) };
        if (!live(g)) return;   // the input changed while it was read
        const x = await api("POST", "/api/attendance/rosters", body);
        if (!live(g)) return;   // the answer is about an input that is no longer there
        checked = { body, answer: x }; showPreview(x);
      } catch (e) { if (live(g)) { reset(); err.show(e.message); } }   // a refusal clears the preview: the list is made only after a new check passes
    };
    const makeIt = async () => {
      const c = checked; if (!c || make.disabled) return;   // nothing checked, or the button is off
      checked = null; make.disabled = true; const g = ++gen;   // off at once: a second press finds nothing to send
      try {
        const x = await api("POST", "/api/attendance/rosters", { ...c.body, dryRun: false });
        if (!live(g)) { if (ep0 === S.ep) toast("The list is ready."); return; }   // the input changed while it was made: the page does not jump
        toast("The list is ready."); await boot(x.list && x.list.id);
      } catch (e) { if (live(g)) { reset(); err.show(e.message); } }
    };
    const prev = el("button", { class: "btn", type: "button", on: { click: check } }, "Check the sheet");
    make.addEventListener("click", makeIt);
    for (const n of [title, country, fmt, text, file]) { n.addEventListener("input", reset); n.addEventListener("change", reset); }
    const showPreview = (x) => {
      const sk = x.skipped; const bad = sk.noEmail + sk.noUnit + sk.badUnit + sk.noName + sk.duplicate;
      const refusal = x.attendCheck && x.attendCheck.wouldRefuse;
      make.disabled = !!refusal || !x.willAdd;
      window.VL.fill(note,
        el("p", { class: "note" }, UPLOAD_LABEL, ". Everyone on it is taken from the sheet as typed."),
        refusal ? el("p", { class: "note bad", role: "alert" }, refusal) : el("p", { class: "note ok" }, window.VL.plural(x.willAdd, "person", "people"), " will be added. ", window.VL.plural(bad, "row"), " will be left out."),
        !refusal && !x.willAdd ? el("p", { class: "note bad", role: "alert" }, "Nobody can be added from this sheet yet.") : null,
        x.cannotAttend ? el("p", { class: "small" }, window.VL.plural(x.cannotAttend, "person", "people"), " will be on the list but marked as not allowed to attend.") : null,
        bad ? el("ul", { class: "small" }, Object.keys(sk).filter((k) => sk[k]).map((k) => el("li", {}, window.VL.plural(sk[k], "row"), ": ", x.why[k]))) : null,
        x.problems && x.problems.length ? el("ul", { class: "small" }, x.problems.slice(0, 10).map((p) => el("li", {}, "Row " + p.row + ": " + p.message))) : null,
        x.sample && x.sample.length ? window.VL.table(["Flat / House / Member ID", "Name", "E-mail ID"], x.sample.map((p) => el("tr", {}, el("td", {}, p.unit), el("td", {}, p.name), el("td", {}, p.email)))) : null,
        x.sample && x.sample.length ? el("p", { class: "tiny muted" }, "The first people, with names and e-mail IDs partly hidden.") : null);
    };
    out.append(el("p", { class: "note" }, UPLOAD_LABEL, ": use this only when there is no Voter List file."),
      el("label", { for: "ut" }, "Name of the list"), title, el("label", { for: "uc" }, "Country"), country, el("label", { for: "uf" }, "How to bring in the rows"), fmt,
      el("label", { for: "ux" }, "Rows"), text, el("label", { for: "ufile" }, "Or choose a file"), file,
      el("p", { class: "tiny muted" }, "Each row needs a Flat / House / Member ID, a Name and an e-mail ID. The e-mail ID is how a person signs in."),
      el("p", { class: "small" }, "Get the template: ", el("a", { href: "/api/attendance/template.xlsx" }, "Excel"), " or ", el("a", { href: "/api/attendance/template.csv" }, "CSV"), "."),
      err, note, el("div", { class: "row" }, prev, make));
    return [out];
  }

  // ------------------------------------------------------------------------------------------------ the self-mark window (a setting; the server checks the numbers and the page shows its words)
  const FROM_WORDS = { session: "Set for this session.", list: "Set for the list.", default: "The built-in values are used." };
  /** The two boxes of the window. `rules` is what the server sent (the built-in values and the bounds), so no number is written into this page. `forList` changes only the help line. */
  function windowFields(idp, rules, early, late, forList) {
    const e = el("input", { id: idp + "e", type: "text", inputmode: "numeric", maxlength: "5", autocomplete: "off", value: early == null ? "" : String(early) });
    const l = el("input", { id: idp + "l", type: "text", inputmode: "numeric", maxlength: "5", autocomplete: "off", value: late == null ? "" : String(late) });
    const b = rules.bounds;
    e.setAttribute("placeholder", b.earlyMin[0] + "-" + b.earlyMin[1]); l.setAttribute("placeholder", b.lateMin[0] + "-" + b.lateMin[1]);   // the allowed numbers, from the server
    const help = forList ? "Whole minutes only. Left empty, the built-in values are used." : "Whole minutes only. Left empty, the setting of the list is used, and if it has none, the built-in values.";
    return { node: el("div", {}, el("label", { for: idp + "e" }, "Minutes before the start"), e, el("label", { for: idp + "l" }, "Minutes after the start"), l, el("p", { class: "tiny muted" }, help)), e, l, body: () => ({ selfMarkEarlyMin: e.value, selfMarkLateMin: l.value }) };
  }
  /** What a window is now, as two labelled numbers (no sentence with a number inside, so every word of it has its own Hindi line). */
  const windowLines = (w) => el("ul", { class: "small" }, el("li", {}, "Minutes before the start", ": ", String(w.earlyMin)), el("li", {}, "Minutes after the start", ": ", String(w.lateMin)));
  async function loadListWin() {
    if (S.lwBusy || !S.sid) return;
    S.lwBusy = true; const ep = S.ep, sid = S.sid, tok = S.lw;
    try {
      const r = await api("GET", `/api/lists/${sid}/attendance/window`);
      if (ep !== S.ep || sid !== S.sid || tok !== S.lw) return;
      if (!r || !r.window || !r.bounds || !r.defaults) return;
      S.listWin = r; if (S.open === "sessions") draw();
    } catch (e) { if (ep === S.ep && sid === S.sid) lost(e); }   // any other failure: the window parts stay out of the page; the sessions work as before
    finally { S.lwBusy = false; }
  }
  /** The window of the whole list (the Organizer types it; a co-organizer only reads it). */
  function listWindowBox() {
    const r = S.listWin; if (!r) return null;
    const w = r.window; const out = [el("h3", {}, "Self-mark window for the whole list")];
    out.push(windowLines({ earlyMin: w.earlyMin ?? r.defaults.earlyMin, lateMin: w.lateMin ?? r.defaults.lateMin }), el("p", { class: "tiny muted" }, w.earlyMin === null && w.lateMin === null ? FROM_WORDS.default : FROM_WORDS.list));
    if (!isOrg()) return el("div", {}, out);
    const err = window.VL.err(); const fields = windowFields("lw", r, w.earlyMin, w.lateMin, true); const btn = el("button", { class: "btn", type: "submit" }, "Save for the list");
    const sid = S.sid, ep = S.ep, tok = S.lw;
    out.push(el("form", { on: { submit: async (e) => {
      e.preventDefault(); if (S.busy.has("lwin") || ep !== S.ep || sid !== S.sid) return; S.busy.add("lwin"); err.clear();
      await window.VL.busy(btn, async () => {
        try { const x = await api("POST", `/api/lists/${sid}/attendance/window`, fields.body()); if (ep !== S.ep) return; toast("The window is saved."); say("The window is saved."); if (sid === S.sid && tok === S.lw) { S.listWin = x; if (S.sid2) await loadDetail(S.sid2, true); draw(); } }
        catch (x) { if (ep !== S.ep) return; if (!lost(x)) err.show(x.message); }
      }).finally(() => { S.busy.delete("lwin"); });
    } } }, fields.node, err, el("div", { class: "row" }, btn)));
    return el("div", {}, out);
  }

  function sessionsBody() {
    const l = list(); const out = [];
    if (l && !S.listWin) loadListWin();
    out.push(statusLine(window.VL.plural(S.sessions.length, "session")));
    if (l) out.push(el("p", { class: "small" }, "Voters sign in and mark present at this link: ", el("a", { href: linkOf(l), target: "_blank", rel: "noopener" }, location.origin + linkOf(l)), " ", el("button", { class: "btn ghost small", type: "button", on: { click: () => window.VL.copy(location.origin + linkOf(l)) } }, "Copy the link")));
    if (isOrg()) out.push(newSession());
    else out.push(el("p", { class: "note" }, "Only the Organizer makes or closes a session. A co-organizer can mark people present."));
    const lb = listWindowBox(); if (lb) out.push(lb);
    if (!S.sessions.length) out.push(el("p", { class: "muted" }, "There is no session yet."));
    else out.push(window.VL.table(["Title", "Date and time", "Place", "How", "Status", "Present", ""], S.sessions.map((s) => el("tr", {},
      el("td", {}, s.title), el("td", {}, when(s.startsAt)), el("td", {}, s.place), el("td", {}, s.modeText), el("td", {}, s.status === "open" ? "Open for marking" : "Closed"), el("td", {}, s.counts.present + " of " + s.counts.eligible),
      el("td", {}, el("button", { class: "btn ghost small", type: "button", on: { click: async () => { const sid = S.sid, ep = S.ep; resetView(); await loadDetail(s.id); if (ep !== S.ep || sid !== S.sid) return; S.open = "mark"; draw(); window.VL.focusStep("mark"); } } }, "Open"))))));
    return out;
  }

  function newSession() {
    const err = window.VL.err();
    const title = el("input", { id: "st", type: "text", maxlength: "80", required: true });
    const at = el("input", { id: "sa", type: "datetime-local", required: true });
    const place = el("input", { id: "sp", type: "text", maxlength: "120" });
    const mode = el("select", { id: "sm" }, [["in_person", "In person"], ["online", "Online"], ["offline", "Offline"]].map(([v, t]) => el("option", { value: v }, t)));
    const btn = el("button", { class: "btn brass", type: "submit" }, "Create the session");
    const fields = S.listWin ? windowFields("nw", S.listWin, null, null, false) : null;
    const sid = S.sid, ep = S.ep, url = base();   // the session goes to the list this form was drawn for, whatever is chosen later
    return el("form", { on: { submit: async (e) => { e.preventDefault(); if (S.busy.has("new")) return; if (ep !== S.ep || sid !== S.sid) return; S.busy.add("new"); err.clear(); await window.VL.busy(btn, async () => { try { await api("POST", url, { title: title.value, startsAt: at.value, place: place.value, mode: mode.value, ...(fields ? fields.body() : {}) }); if (ep !== S.ep) return; toast("Session created."); if (sid === S.sid) await loadSessions(); } catch (x) { if (ep === S.ep && !lost(x)) err.show(x.message); } }).finally(() => { S.busy.delete("new"); }); } } },
      el("h3", {}, "New session"), el("label", { for: "st" }, "Title"), title, el("label", { for: "sa" }, "Date and time"), at, el("label", { for: "sp" }, "Place"), place,
      el("label", { for: "sm" }, "How people are checked"), mode,
      el("p", { class: "tiny muted" }, "In an online session, voters mark themselves present after they sign in. In an in person or offline session, the Organizer or a co-organizer marks them."),
      fields ? [el("h4", {}, "Self-mark window (optional)"), fields.node] : null, err, el("div", { class: "row" }, btn));
  }

  // ------------------------------------------------------------------------------------------------ step 3: show the list and mark attendance
  const HOW = { organizer: "By the team", email: "By e-mail code" };
  /** The second step of an action that cannot be taken back: a panel on the page, not a browser dialog. Focus goes to "No, go back", so a held Enter cannot press "Yes"; a repeated key is ignored on "Yes"; Escape is "No". */
  function askPanel(p, title, text, who, yesLabel, onYes, backId) {
    const back = () => { if (S.pending !== p) return; S.pending = null; draw(); const n = document.getElementById(backId); if (n) n.focus(); };
    const no = el("button", { id: "pend-no", class: "btn", type: "button", on: { click: back } }, "No, go back");
    const yes = el("button", { id: "pend-yes", class: "btn brass", type: "button", on: {
      click: () => { if (S.pending !== p || S.ep !== p.ep || S.sid !== p.sid) return; S.pending = null; yes.disabled = true; no.disabled = true; onYes(); },
      keydown: (e) => { if (e.repeat) e.preventDefault(); },   // a key held down from the button before cannot press this one
    } }, yesLabel);
    return el("div", { id: "pend", class: "note warn", role: "group", "aria-labelledby": "pend-h", on: { keydown: (e) => { if (e.keyCode === 27) back(); } } },   // 27 is the Escape key
      el("h3", { id: "pend-h" }, title), el("p", {}, text), who, el("div", { class: "row" }, no, yes));
  }
  function askMark(sid, id, p) {
    S.pending = { kind: "mark", sid, id, voterId: p.voterId, unit: p.unit, email: p.email, ep: S.ep };
    draw(); const n = document.getElementById("pend-no"); if (n) n.focus();
  }
  function askClose(sid, s) {
    S.pending = { kind: "close", sid, id: s.id, ep: S.ep };
    draw(); const n = document.getElementById("pend-no"); if (n) n.focus();
  }
  const staleNote = () => (S.stale ? el("p", { id: "stale", class: "note bad", role: "alert" }, "This list may be out of date. Please press Refresh.") : null);
  const refreshBtn = () => el("button", { class: "btn small", type: "button", on: { click: refreshNow } }, "Refresh");

  function showBody() {
    const d = S.detail; if (!d || S.detailSid !== S.sid) return [];   // a session of another list is never shown
    const sid = S.detailSid; const s = d.session; const open = s.status === "open"; const out = [];
    S.rows = new Map();
    const pg = d.page || { offset: 0, size: 50, total: d.people.length, hasMore: false };
    out.push(el("p", { class: "note" }, pg.total ? ["Showing ", String(pg.offset + 1), " to ", String(pg.offset + d.people.length), " of ", window.VL.plural(pg.total, "person", "people"), "."] : "Nobody matches."), staleNote());
    out.push(el("p", {}, el("b", {}, s.title), " | ", when(s.startsAt), " | ", s.modeText, " | ", open ? "Open for marking" : "Closed"));
    // which view this is comes from the server (the Organizer sees names and e-mail IDs in full, a co-organizer partly hidden); the sheet and the find box follow it
    const limited = (d.view || (isOrg() ? "full" : "limited")) === "limited";
    out.push(el("p", { class: "note" }, limited ? "Limited view: names and e-mail IDs are partly hidden, here and in the downloaded sheet. Only the Organizer sees them in full." : "Full view: names and e-mail IDs are shown in full, here and in the downloaded sheet."));
    if (s.mode === "online" && d.window && d.windowRules) out.push(sessionWindowBox(sid, s, d));
    const find = el("input", { id: "fd", type: "search", value: S.find, maxlength: "60", placeholder: limited ? "Flat / House / Member ID" : "Flat / House / Member ID, Name or E-mail ID" });
    out.push(el("form", { on: { submit: async (e) => { e.preventDefault(); const sid2 = S.sid, ep = S.ep; S.find = find.value; S.offset = 0; S.pending = null; await loadDetail(s.id); if (ep === S.ep && sid2 === S.sid) { draw(); window.VL.focusStep("mark"); } } } }, el("label", { for: "fd" }, "Find a person"), find, el("div", { class: "row" }, el("button", { class: "btn small", type: "submit" }, "Find"))));
    if (S.pending && S.pending.kind === "mark" && S.pending.sid === sid && S.pending.id === s.id) {
      const p = S.pending;
      out.push(askPanel(p, "Mark this person present?", "Please check the person. A mark is kept in the signed log and cannot be taken back.", el("p", {}, el("b", {}, p.email), " | ", p.unit), "Yes, mark present", () => markOne(sid, s.id, p.voterId), "mk-" + p.voterId));
    }
    out.push(window.VL.table(["Flat / House / Member ID", "Name", "E-mail ID", "Status", "How marked", ""], d.people.map((p) => {
      const st = el("td", {}, p.present ? "Present" : "Not marked"), how = el("td", {}, p.present ? HOW[p.method] || "" : ""), act = el("td", {},
        !p.present && open ? el("button", { id: "mk-" + p.voterId, class: "btn small", type: "button", "aria-label": "Mark present: " + p.unit, on: { click: () => askMark(sid, s.id, p) } }, "Mark present") : null);
      S.rows.set(p.voterId, { st, how, act, done: p.present });
      return el("tr", {}, el("td", {}, p.unit), el("td", {}, p.name), el("td", {}, p.email), st, how, act);
    })));
    if (pg.total > pg.size) {
      const go = (to) => async () => { const sid2 = S.sid, ep = S.ep; S.offset = to; S.pending = null; await loadDetail(s.id); if (ep === S.ep && sid2 === S.sid) { draw(); window.VL.focusStep("mark"); } };
      const prev = el("button", { class: "btn small", type: "button", disabled: pg.offset <= 0, on: { click: go(Math.max(0, pg.offset - pg.size)) } }, "Previous page");
      const next = el("button", { class: "btn small", type: "button", disabled: !pg.hasMore, on: { click: go(pg.offset + pg.size) } }, "Next page");
      out.push(el("div", { class: "row" }, prev, next, refreshBtn()));
    } else out.push(el("div", { class: "row" }, refreshBtn()));
    out.push(el("p", { class: "tiny muted" }, "Mark only a person who is present in the room or on paper."), el("p", { class: "tiny muted" }, "Pressing Mark present records the entry in the signed log."));
    return out;
  }
  const windowShown = (w) => [windowLines(w), el("p", { class: "tiny muted" }, FROM_WORDS[w.earlyFrom === "session" || w.lateFrom === "session" ? "session" : w.earlyFrom === "list" || w.lateFrom === "list" ? "list" : "default"])];
  const sameWindow = (a, b) => !!a && !!b && a.earlyMin === b.earlyMin && a.lateMin === b.lateMin && a.earlyFrom === b.earlyFrom && a.lateFrom === b.lateFrom;
  /** The window of this session changed somewhere else (another device saved it, or the window of the list moved). The numbers shown change in place, with no redraw. A box that still holds what the page put in
   *  takes the new value; a box the person has typed in keeps what was typed (it is theirs until they save it or clear it). The list's own window is read again the next time that step is shown. */
  function applyWindow(w) {
    S.detail.window = w; S.listWin = null;
    const b = S.winBox; if (!b || b.id !== S.detail.session.id) return;
    b.show.replaceChildren(...windowShown(w));
    if (!b.e) return;
    const own = (v, from) => (from === "session" ? String(v) : "");
    const next = [own(w.earlyMin, w.earlyFrom), own(w.lateMin, w.lateFrom)];
    [b.e, b.l].forEach((inp, i) => { if (inp.value === b.synced[i]) inp.value = next[i]; b.synced[i] = next[i]; });
  }
  /** The window of one online session: what it is now, and (the Organizer, while the session is open) the two boxes to change it. The answer of the server is what is shown afterwards. */
  function sessionWindowBox(sid, s, d) {
    const w = d.window; const show = el("div", {}, windowShown(w)); const out = [el("h3", {}, "Self-mark window for this session"), show];
    S.winBox = { id: s.id, show, e: null, l: null, synced: [] };
    if (!isOrg() || s.status !== "open") return el("div", {}, out);
    const err = window.VL.err(); const own = (v, from) => (from === "session" ? v : null);
    const fields = windowFields("sw", d.windowRules, own(w.earlyMin, w.earlyFrom), own(w.lateMin, w.lateFrom), false); S.winBox = { id: s.id, show, e: fields.e, l: fields.l, synced: [fields.e.value, fields.l.value] }; const btn = el("button", { class: "btn", type: "submit" }, "Save for this session");
    const ep = S.ep;
    out.push(el("form", { on: { submit: async (e) => {
      e.preventDefault(); const key = "swin:" + sid + s.id; if (S.busy.has(key) || ep !== S.ep || sid !== S.sid) return; S.busy.add(key); err.clear();
      await window.VL.busy(btn, async () => {
        try { const x = await api("POST", `/api/lists/${sid}/attendance/sessions/${s.id}/window`, fields.body()); if (ep !== S.ep) return; toast("The window is saved."); say("The window is saved."); if (sid === S.sid && S.detail && S.detail.session.id === s.id) { S.detail.window = x.window; draw(); } }
        catch (x) { if (ep !== S.ep) return; if (!lost(x)) err.show(x.message); }
      }).finally(() => { S.busy.delete(key); });
    } } }, fields.node, err, el("div", { class: "row" }, btn)));
    return el("div", {}, out);
  }

  // ------------------------------------------------------------------------------------------------ step 4: the count, live
  function liveBody() {
    const d = S.detail; if (!d || S.detailSid !== S.sid) return [];
    const s = d.session; const open = s.status === "open";
    S.liveNode = el("p", { id: "live", class: "big" }, s.counts.present + " of " + s.counts.eligible + " present.");
    return [statusLine(open ? "Open for marking" : "Closed"), staleNote(), S.liveNode,
      el("p", { class: "tiny muted" }, "This is a count of marks only. It does not say whether any meeting rule is met."),
      el("p", { class: "tiny muted" }, open ? "The count refreshes by itself every 20 seconds while this page is open and in view." : "This session is closed, so the count no longer changes."),
      el("div", { class: "row" }, refreshBtn())];
  }
  // The count refreshes without redrawing the page: the numbers and the rows already on the screen change in place, so focus, a typed word and an open question stay where they are.
  function stopPoll() { if (S.timer !== null) { clearTimeout(S.timer); S.timer = null; } }
  /** Is there a session on the screen whose count should move now? (open, shown on a step that has the count, signed in, the tab in view) */
  const pollable = () => { const d = S.detail; return !!S.me && !!d && S.detailSid === S.sid && d.session.status === "open" && (S.open === "mark" || S.open === "live" || S.open === "close") && !hiddenTab(); };
  function schedulePoll() {
    stopPoll();
    if (!pollable()) return;   // a hidden tab keeps no timer at all
    const ep = S.ep, sid = S.sid, id = S.detail.session.id;
    S.timer = setTimeout(() => pollOnce(ep, sid, id), POLL_MS);
  }
  /** The tab came back into view: one refresh at once (when the usual conditions hold and no read is on its way), then every 20 seconds again. The tab going out of view cancels the timer. */
  function onVisibility() {
    if (hiddenTab()) { stopPoll(); return; }
    if (S.polling || !pollable()) return;   // a read in flight schedules the next one itself when it ends
    stopPoll(); pollOnce(S.ep, S.sid, S.detail.session.id);
  }
  async function pollOnce(ep, sid, id) {
    S.timer = null;
    if (ep !== S.ep || sid !== S.sid || !S.detail || S.detail.session.id !== id || hiddenTab()) return;
    if (S.busy.size || S.polling) { schedulePoll(); return; }   // a write or another read is on its way: not now
    S.polling = true; const tok = S.dt;
    try {
      // the small read first: counts and status only. The rows are read in full only when the numbers or the status moved (or the screen is already known to be out of date).
      const c = await api("GET", base() + "/" + id + "/count");
      if (ep !== S.ep || sid !== S.sid || tok !== S.dt || !S.detail || S.detail.session.id !== id) return;
      if (c.window && !sameWindow(c.window, S.detail.window)) applyWindow(c.window);   // a window saved on another device (or the list's): shown in place, typed words kept
      const was = S.detail.session;
      if (!S.stale && c.status === was.status && c.counts.present === was.counts.present && c.counts.eligible === was.counts.eligible) return;   // nothing moved: the rows on the screen are right
      const find = S.find, offset = S.offset;
      const d = await api("GET", base() + "/" + id + "?find=" + encodeURIComponent(find) + (offset ? "&offset=" + offset : ""));
      if (ep !== S.ep || sid !== S.sid || tok !== S.dt || find !== S.find || offset !== S.offset) return;   // something newer happened: this answer is dropped
      applyLive(d);
    } catch (e) { if (ep === S.ep && sid === S.sid && !lost(e)) { S.stale = true; say("This list may be out of date. Please press Refresh."); } }
    finally { S.polling = false; if (ep === S.ep && sid === S.sid) schedulePoll(); }
  }
  function applyLive(d) {
    const before = S.detail.session.counts, c = d.session.counts, wasClosed = S.detail.session.status === "closed";
    S.detail = d; S.detailSid = S.sid; S.stale = false;
    const stale = document.getElementById("stale"); if (stale) stale.remove();
    const line = c.present + " of " + c.eligible + " present.";
    if (S.liveNode) S.liveNode.textContent = line;
    if (c.present !== before.present || c.eligible !== before.eligible) say(line);
    for (const p of d.people) { const n = S.rows.get(p.voterId); if (n && p.present && !n.done) { n.done = true; n.st.textContent = "Present"; n.how.textContent = HOW[p.method] || ""; n.act.replaceChildren(); } }
    const row = S.sessions.find((x) => x.id === d.session.id); if (row) { row.counts = c; row.status = d.session.status; }
    if (d.session.status === "closed" && !wasClosed) { S.pending = null; draw(); say("Closed"); }   // somebody else closed it: the page shows that
  }
  /** The Refresh button: read again, keep what is shown if the read fails (and say so). */
  async function refreshNow() {
    if (S.busy.has("refresh") || !S.sid) return; S.busy.add("refresh"); const ep = S.ep, sid = S.sid;
    try {
      await loadSessions();
      if (ep !== S.ep || sid !== S.sid) return;
      if (S.stale) say("This list may be out of date. Please press Refresh."); else say(S.detail ? S.detail.session.counts.present + " of " + S.detail.session.counts.eligible + " present." : "");
    } catch (e) { if (ep === S.ep && sid === S.sid && !lost(e)) { S.stale = true; draw(); say("This list may be out of date. Please press Refresh."); } }
    finally { S.busy.delete("refresh"); }
  }

  // ------------------------------------------------------------------------------------------------ step 5: close, and download the sheet
  function closeBody() {
    const d = S.detail; if (!d || S.detailSid !== S.sid) return [];
    const sid = S.detailSid, s = d.session, open = s.status === "open"; const out = [statusLine(open ? "Open for marking" : "Closed"), staleNote(), el("p", {}, el("b", {}, s.title), " | ", s.counts.present + " of " + s.counts.eligible + " present.")];
    if (S.pending && S.pending.kind === "close" && S.pending.sid === sid && S.pending.id === s.id) out.push(askPanel(S.pending, "Close this session?", "Nobody can be marked after it is closed.", null, "Yes, close it", () => closeIt(sid, s), "close-btn"));
    const row = el("div", { class: "row" }, el("a", { class: "btn ghost", href: `/api/lists/${sid}/attendance/sessions/${s.id}/sheet.csv` }, "Download the sheet (CSV)"));
    if (isOrg() && open) row.append(el("button", { id: "close-btn", class: "btn", type: "button", on: { click: () => askClose(sid, s) } }, "Close the session"));
    out.push(row);
    if (!isOrg() && open) out.push(el("p", { class: "note" }, "Only the Organizer makes or closes a session. A co-organizer can mark people present."));
    return out;
  }

  // A write goes to the list and session its button was drawn for (sid, id), never to whatever is chosen now; one press at a time for the same thing.
  // What the server answered is shown at once, so a person it saved is never offered as "not marked" again; the read that follows may fail and then says so, and offers Refresh only.
  async function markOne(sid, id, voterId) {
    const key = "mark:" + sid + id + voterId; if (S.busy.has(key)) return; S.busy.add(key); const ep = S.ep;
    try {
      let saved = false;
      try {
        await api("POST", `/api/lists/${sid}/attendance/sessions/${id}/mark`, { voterId });
        if (ep !== S.ep) return;
        saved = true;
        if (sid === S.sid && S.detail && S.detail.session.id === id) {
          const p = S.detail.people.find((x) => x.voterId === voterId); if (p && !p.present) { p.present = true; p.method = "organizer"; S.detail.session.counts.present++; }
          const row = S.sessions.find((x) => x.id === id); if (row) row.counts.present++;
          draw();
        }
        await loadSessions();
        if (ep === S.ep) { toast("Marked present."); say("Marked present."); }
      } catch (e) {
        if (ep !== S.ep || lost(e)) return;
        if (saved) { S.stale = true; if (sid === S.sid) draw(); toast("Marked present. The list could not be refreshed just now; please press Refresh."); say("Marked present. The list could not be refreshed just now; please press Refresh."); return; }
        fail(e); if (sid === S.sid) await loadSessions().catch(() => {});
      }
    } finally { S.busy.delete(key); }
  }
  async function closeIt(sid, s) {
    const key = "close:" + sid + s.id; if (S.busy.has(key)) return; S.busy.add(key); const ep = S.ep;
    try {
      let saved = false;
      try {
        await api("POST", `/api/lists/${sid}/attendance/sessions/${s.id}/close`, {});
        if (ep !== S.ep) return;
        saved = true;
        if (sid === S.sid && S.detail && S.detail.session.id === s.id) { S.detail.session.status = "closed"; const row = S.sessions.find((x) => x.id === s.id); if (row) row.status = "closed"; draw(); }
        await loadSessions();
        if (ep === S.ep) { toast("Session closed."); say("Session closed."); }
      } catch (e) {
        if (ep !== S.ep || lost(e)) return;
        if (saved) { S.stale = true; if (sid === S.sid) draw(); toast("Session closed. The list could not be refreshed just now; please press Refresh."); say("Session closed. The list could not be refreshed just now; please press Refresh."); return; }
        fail(e); if (sid === S.sid) draw();
      }
    } finally { S.busy.delete(key); }
  }

  if (typeof document !== "undefined" && document.addEventListener) document.addEventListener("visibilitychange", onVisibility);   // once, here: the page script runs once
  boot().catch(fail);
})();
