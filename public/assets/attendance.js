// Attendance: the Organizer's and co-organizers' page. Sign in, make a list (from a Voter List file or an uploaded sheet), make a session, see who is marked, mark, close, download the sheet.
// Plain page, no framework. Every value goes in as text (no innerHTML). The server decides who may do what; the buttons only follow what the server says.
// Ported from the Voter List page (A9). Changed from the source: the list comes from a signed Voter List file or an uploaded sheet; an uploaded list is always labelled as not verified;
// the sheet preview and its refusal are shown and the button that makes the list stays off until a preview passes; there is no link to terms (none exist yet).
(function () {
  const { el, api, toast, fail } = window.VL;
  const root = document.getElementById("app");
  const S = { me: null, sid: null, sessions: [], sid2: null, detail: null, find: "", codeSent: false, email: "", open: "list", ep: 0, lt: 0, dt: 0, detailSid: null, busy: new Set() };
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
      S.sid2 = null; S.detail = null; S.detailSid = null; S.lt++; S.dt++;
      S.open = S.sid ? "sessions" : "list";
      if (S.sid) await loadSessions(); else draw();
    } catch (e) { if (ep === S.ep) drawFailed(e, () => boot(pick)); }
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
  async function loadDetail(id, quiet) {
    const ep = S.ep, sid = S.sid, tok = ++S.dt;
    S.sid2 = id;
    try {
      const d = await api("GET", base() + "/" + id + "?find=" + encodeURIComponent(S.find));
      if (ep !== S.ep || sid !== S.sid || tok !== S.dt) return;
      S.detail = d; S.detailSid = sid;
    } catch (e) { if (ep !== S.ep || sid !== S.sid || tok !== S.dt) return; S.sid2 = null; S.detail = null; S.detailSid = null; if (!quiet) fail(e); }
  }
  async function signOut() { try { await api("POST", "/api/auth/logout", {}); } catch { /* already out */ } S.ep++; S.lt++; S.dt++; S.me = null; S.sid = null; S.sid2 = null; S.detail = null; S.detailSid = null; drawSignIn(); }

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
    const go = (k) => { S.open = k; draw(); window.VL.focusStep(k); };
    const steps = [
      { key: "list", short: "List", title: "Step 1. Choose or make the list", state: l ? "done" : "now", summary: l ? l.name : "", open: S.open === "list", body: listBody },
      { key: "sessions", short: "Sessions", title: "Step 2. Sessions", state: !l ? "locked" : S.sessions.length ? "done" : "now", summary: l ? window.VL.plural(S.sessions.length, "session") : "", open: S.open === "sessions", lockedNote: "Opens after a list is chosen", body: sessionsBody },
      { key: "mark", short: "Mark", title: "Step 3. Mark present, close and download", state: !S.detail ? "locked" : "now", summary: S.detail ? S.detail.session.title : "", open: S.open === "mark", lockedNote: "Opens after a session is chosen", body: markBody },
    ];
    root.replaceChildren(el("div", { class: "page" }, el("div", { class: "hero" }, el("h1", {}, "Attendance"), l ? el("p", { class: "muted" }, l.name, " (", l.role === "organizer" ? "Organizer" : "Co-organizer", ")") : null,
      l && l.source === "upload" ? el("p", { class: "note" }, UPLOAD_LABEL, ".") : null), window.VL.stepbar(steps, go), window.VL.stepcards(steps, go)));
  }

  function listBody() {
    const l = S.me.lists; const out = [];
    out.push(l.length ? el("p", {}, "Choose the list that people will be marked from.") : el("p", { class: "note" }, "There is no list yet. Bring in a Voter List file, or upload a sheet, below."));
    for (const x of l) out.push(el("div", { class: "row" }, el("button", { class: "btn" + (x.id === S.sid ? " brass" : " ghost"), type: "button", on: { click: async () => { S.sid = x.id; S.sid2 = null; S.detail = null; S.detailSid = null; S.lt++; S.dt++; location.hash = "#/" + x.id; S.open = "sessions"; try { await loadSessions(); } catch (e) { if (S.sid === x.id) fail(e); } } } }, x.name), el("span", { class: "tiny muted" }, labelOf(x))));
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

  function sessionsBody() {
    const l = list(); const out = [];
    if (l) out.push(el("p", { class: "small" }, "Voters sign in and mark present at this link: ", el("a", { href: linkOf(l), target: "_blank", rel: "noopener" }, location.origin + linkOf(l)), " ", el("button", { class: "btn ghost small", type: "button", on: { click: () => window.VL.copy(location.origin + linkOf(l)) } }, "Copy the link")));
    if (isOrg()) out.push(newSession());
    else out.push(el("p", { class: "note" }, "Only the Organizer makes or closes a session. A co-organizer can mark people present."));
    if (!S.sessions.length) out.push(el("p", { class: "muted" }, "There is no session yet."));
    else out.push(window.VL.table(["Title", "Date and time", "Place", "How", "Status", "Present", ""], S.sessions.map((s) => el("tr", {},
      el("td", {}, s.title), el("td", {}, when(s.startsAt)), el("td", {}, s.place), el("td", {}, s.modeText), el("td", {}, s.status === "open" ? "Open for marking" : "Closed"), el("td", {}, s.counts.present + " of " + s.counts.eligible),
      el("td", {}, el("button", { class: "btn ghost small", type: "button", on: { click: async () => { const sid = S.sid, ep = S.ep; S.find = ""; await loadDetail(s.id); if (ep !== S.ep || sid !== S.sid) return; S.open = "mark"; draw(); window.VL.focusStep("mark"); } } }, "Open"))))));
    return out;
  }

  function newSession() {
    const err = window.VL.err();
    const title = el("input", { id: "st", type: "text", maxlength: "80", required: true });
    const at = el("input", { id: "sa", type: "datetime-local", required: true });
    const place = el("input", { id: "sp", type: "text", maxlength: "120" });
    const mode = el("select", { id: "sm" }, [["in_person", "In person"], ["online", "Online"], ["offline", "Offline"]].map(([v, t]) => el("option", { value: v }, t)));
    const btn = el("button", { class: "btn brass", type: "submit" }, "Create the session");
    const sid = S.sid, ep = S.ep, url = base();   // the session goes to the list this form was drawn for, whatever is chosen later
    return el("form", { on: { submit: async (e) => { e.preventDefault(); if (S.busy.has("new")) return; if (ep !== S.ep || sid !== S.sid) return; S.busy.add("new"); err.clear(); await window.VL.busy(btn, async () => { try { await api("POST", url, { title: title.value, startsAt: at.value, place: place.value, mode: mode.value }); if (ep !== S.ep) return; toast("Session created."); if (sid === S.sid) await loadSessions(); } catch (x) { if (ep === S.ep) err.show(x.message); } }).finally(() => { S.busy.delete("new"); }); } } },
      el("h3", {}, "New session"), el("label", { for: "st" }, "Title"), title, el("label", { for: "sa" }, "Date and time"), at, el("label", { for: "sp" }, "Place"), place,
      el("label", { for: "sm" }, "How people are checked"), mode,
      el("p", { class: "tiny muted" }, "In an online session, voters mark themselves present after they sign in. In an in person or offline session, the Organizer or a co-organizer marks them."), err, el("div", { class: "row" }, btn));
  }

  function markBody() {
    const d = S.detail; if (!d || S.detailSid !== S.sid) return [];   // a session of another list is never shown
    const sid = S.detailSid; const s = d.session; const open = s.status === "open"; const out = [];
    out.push(el("p", {}, el("b", {}, s.title), " | ", when(s.startsAt), " | ", s.modeText, " | ", open ? "Open for marking" : "Closed"), el("p", {}, s.counts.present + " of " + s.counts.eligible + " present."));
    // which view this is comes from the server (the Organizer sees names and e-mail IDs in full, a co-organizer partly hidden); the sheet and the find box follow it
    const limited = (d.view || (isOrg() ? "full" : "limited")) === "limited";
    out.push(el("p", { class: "note" }, limited ? "Limited view: names and e-mail IDs are partly hidden, here and in the downloaded sheet. Only the Organizer sees them in full." : "Full view: names and e-mail IDs are shown in full, here and in the downloaded sheet."));
    const find = el("input", { id: "fd", type: "search", value: S.find, maxlength: "60", placeholder: limited ? "Flat / House / Member ID" : "Flat / House / Member ID or Name" });
    out.push(el("form", { on: { submit: async (e) => { e.preventDefault(); const sid = S.sid, ep = S.ep; S.find = find.value; await loadDetail(s.id); if (ep === S.ep && sid === S.sid) draw(); } } }, el("label", { for: "fd" }, "Find a person"), find, el("div", { class: "row" }, el("button", { class: "btn small", type: "submit" }, "Find"))));
    out.push(window.VL.table(["Flat / House / Member ID", "Name", "E-mail ID", "Status", ""], d.people.map((p) => el("tr", {}, el("td", {}, p.unit), el("td", {}, p.name), el("td", {}, p.email), el("td", {}, p.present ? "Present" : "Not marked"),
      el("td", {}, !p.present && open ? el("button", { class: "btn small", type: "button", "aria-label": "Mark present: " + p.unit, on: { click: () => markOne(sid, s.id, p.voterId) } }, "Mark present") : null)))));
    if (d.people.length >= 50) out.push(el("p", { class: "tiny muted" }, "Only the first 50 matches are shown. Use the find box, or download the sheet."));
    out.push(el("p", { class: "tiny muted" }, "Mark only a person who is present in the room or on paper."), el("p", { class: "tiny muted" }, "Pressing Mark present records the entry in the signed log."));
    const row = el("div", { class: "row" }, el("a", { class: "btn ghost", href: `/api/lists/${sid}/attendance/sessions/${s.id}/sheet.csv` }, "Download the sheet (CSV)"));
    if (isOrg() && open) row.append(el("button", { class: "btn", type: "button", on: { click: () => closeIt(sid, s) } }, "Close the session"));
    out.push(row);
    return out;
  }
  // A write goes to the list and session its button was drawn for (sid, id), never to whatever is chosen now; one press at a time for the same thing.
  async function markOne(sid, id, voterId) {
    const key = "mark:" + sid + id + voterId; if (S.busy.has(key)) return; S.busy.add(key); const ep = S.ep;
    try {
      try { await api("POST", `/api/lists/${sid}/attendance/sessions/${id}/mark`, { voterId }); if (ep === S.ep) toast("Marked present."); if (ep === S.ep && sid === S.sid) await loadSessions(); }
      catch (e) { if (ep !== S.ep) return; fail(e); if (sid === S.sid) await loadSessions().catch(() => {}); }
    } finally { S.busy.delete(key); }
  }
  async function closeIt(sid, s) {
    const key = "close:" + sid + s.id; if (S.busy.has(key)) return; S.busy.add(key); const ep = S.ep;
    try {
      if (!(await window.VL.confirm("Close this session?", "Nobody can be marked after it is closed.", "Yes, close it"))) return;
      if (ep !== S.ep || sid !== S.sid) return;   // another list was chosen, or the person signed out, while the question was open: nothing is closed
      try { await api("POST", `/api/lists/${sid}/attendance/sessions/${s.id}/close`, {}); if (ep !== S.ep) return; toast("Session closed."); if (sid === S.sid) await loadSessions(); } catch (e) { if (ep === S.ep) fail(e); }
    } finally { S.busy.delete(key); }
  }

  boot().catch(fail);
})();
