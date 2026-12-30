/* ══ 14 the live lists ═══════════════════════════════════════════════════
   The screens the bottom bar leads to, reading the database rather than the
   phone.

   Everything here replaces a same-named screen from the era before Oma had a
   server. Those older screens read DB.bookings and DB.jobs — a private copy on
   each device — which is why a customer could book and a tech would never hear
   about it: two phones, two separate truths, nothing in between. The booking
   was real to her and did not exist to anyone else.

   One list function serves both sides. api_my_bookings already returns the
   rows for whoever is asking, tagged with 'role', so a tech's Requests screen
   and a customer's Bookings screen are the same query read from two ends.   */

/* Rows arrive newest-first by starts_at; these split them the way each screen
   wants to read them. An appointment an hour old is still "now" to the person
   sitting in the chair, hence the hour of grace. */
const GRACE = 36e5;
const upcoming = (list) => list.filter((b) => new Date(b.starts_at).getTime() >= Date.now() - GRACE)
  .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
const earlier = (list) => list.filter((b) => new Date(b.starts_at).getTime() < Date.now() - GRACE)
  .sort((a, b) => new Date(b.starts_at) - new Date(a.starts_at));

/* What the status means to the person reading it, which is not what it means
   to the database. A tech does not care that a row says 'awaiting_payment';
   she cares that she should not start yet. */
function statusWords(b, asTech) {
  switch (b.status) {
    case "awaiting_payment":
      return asTech ? ["waiting on payment", "warn"] : ["not paid yet", "warn"];
    case "paid":
      return asTech ? ["paid — go ahead", "good"] : ["paid and held", "good"];
    case "released":
      return asTech ? ["scanned, money released", "good"] : ["finished", "muted"];
    case "cancelled":  return ["cancelled", "muted"];
    case "expired":    return ["hold expired", "muted"];
    case "refunded":   return ["refunded", "muted"];
    case "disputed":   return ["being looked at", "warn"];
    default:           return [b.status.replace(/_/g, " "), "muted"];
  }
}

/* Filled by the list screens from API.threads(), read by bookingRow. Kept as a
   module value rather than threaded through every caller, because the row is
   rendered from four places. */
let UNREAD = {};

function bookingRow(b) {
  const asTech = b.role === "tech";
  const at = new Date(b.starts_at).getTime();
  const [words, tone] = statusWords(b, asTech);
  const who = asTech ? (b.customer_name || "A customer") : b.tech.business_name;
  return `
  <button class="card row" data-a="go" data-v="job" data-id="${esc(b.id)}"
          style="width:100%;text-align:left">
    <div class="avatar sq">${esc(initials(who))}</div>
    <div style="flex:1;min-width:0">
      <div class="ttl">${esc(who)}</div>
      <div class="tiny sub">${dayLabel(at)} · ${hhmm(at)} · ${
        b.items.map((i) => esc(i.name)).join(", ") || "—"}</div>
      <div class="tiny ${tone === "good" ? "ok" : tone === "warn" ? "warn" : "sub"}"
           style="margin-top:3px;font-weight:700">${esc(words)}</div>
    </div>
    <div style="text-align:right;display:flex;flex-direction:column;align-items:flex-end;gap:4px">
      <div style="font-weight:700">${kobo(b.total_kobo)}</div>
      ${UNREAD[b.id] ? `<span class="unread">${UNREAD[b.id] > 9 ? "9+" : UNREAD[b.id]}</span>`
                     : I.chev()}
    </div>
  </button>`;
}

function emptyCard(title, line) {
  return `<div class="empty"><div class="ic">${I.cal()}</div><b>${esc(title)}</b>${esc(line)}</div>`;
}

/* Every screen below needs to know who is asking. Signed out, the request goes
   to Supabase as the anonymous role, which is refused by design — and the
   person sees "permission denied for function api_my_bookings", which tells
   her nothing and reads like a broken app. It is not broken; it does not know
   her yet. Say that instead. */
function askToSignIn(what) {
  fillHost(`
    <div class="pad stack gap12">
      <div class="empty"><div class="ic">${I.user()}</div>
        <b>Sign in to see ${esc(what)}</b>
        This is kept on your account, not on this device.</div>
      <button class="btn" data-a="go" data-v="signin">Sign in</button>
    </div>`);
}

/* ── the customer's bookings ─────────────────────────── */
function vBookingsLive() {
  load(async () => {
    if (!API.signedIn()) return askToSignIn("your bookings");
    const [all, threads] = await Promise.all([
      API.bookings(true), API.threads().catch(() => []),
    ]);
    UNREAD = {};
    threads.forEach((t) => { if (t.unread) UNREAD[t.booking_id] = t.unread; });
    const up = upcoming(all), old = earlier(all);
    fillHost(`
      <div class="pad stack gap12">
        <div id="giftSlot" class="stack gap12" data-code="1"></div>
        <div id="rateNudge"></div>
        ${up.length ? `<div class="lbl">Coming up</div>${up.map(bookingRow).join("")}`
                    : emptyCard("Nothing booked yet",
                        "Find a tech under Salons and pick a time.")}
        ${old.length ? `<div class="lbl mt16">Earlier</div>${old.map(bookingRow).join("")}` : ""}
      </div>`);
    // Filled in afterwards and quietly: an appointment waiting to be rated is
    // worth offering, and never worth delaying the list she came to see.
    reviewNudge();
    loadPromos();
  });
  return head("Bookings", "Everything you have booked") + host();
}

/* ── the tech's requests ─────────────────────────────────
   This is the screen that was reading her own device. A booking made on
   another phone reaches her here, and nowhere else, until push lands.      */
function vRequestsLive() {
  load(async () => {
    if (!API.signedIn()) return askToSignIn("your requests");
    const [rows, threads] = await Promise.all([
      API.bookings(true), API.threads().catch(() => []),
    ]);
    UNREAD = {};
    threads.forEach((t) => { if (t.unread) UNREAD[t.booking_id] = t.unread; });
    const all = rows.filter((b) => b.role === "tech");
    const up = upcoming(all);
    const waiting = up.filter((b) => b.status === "awaiting_payment");
    const ready = up.filter((b) => b.status === "paid");
    const week = all.filter((b) => ["paid", "released"].includes(b.status) &&
      Math.abs(new Date(b.starts_at) - Date.now()) < 7 * 864e5);
    const held = week.reduce((a, b) => a + b.total_kobo, 0);

    fillHost(`
      <div class="pad stack gap12">
        <div class="hero" style="padding:18px">
          <div class="eyebrow" style="color:rgba(255,255,255,.85)">Paid, this week</div>
          <div style="font-size:32px;font-weight:800;letter-spacing:-.035em;margin-top:4px">${kobo(held)}</div>
          <div style="display:flex;gap:18px;margin-top:12px">
            <div><div style="font-size:16px;font-weight:800">${ready.length}</div>
              <div class="tiny" style="font-weight:600;opacity:.85">Ready</div></div>
            <div><div style="font-size:16px;font-weight:800">${waiting.length}</div>
              <div class="tiny" style="font-weight:600;opacity:.85">Awaiting payment</div></div>
          </div>
        </div>

        ${ready.length ? `<div class="lbl">Paid — you can start these</div>
          ${ready.map(bookingRow).join("")}` : ""}

        ${waiting.length ? `<div class="lbl mt16">Not paid yet</div>
          <div class="note"><div>The slot is held while she pays. If the money does
            not arrive, it frees itself and you keep the time.</div></div>
          ${waiting.map(bookingRow).join("")}` : ""}

        ${!up.length ? emptyCard("No requests yet",
            "When someone books you, it appears here.") : ""}
      </div>`);
  });
  return head("Requests", "What has come in") + host();
}

/* ── the tech's diary ────────────────────────────────── */
function vDiaryLive() {
  load(async () => {
    if (!API.signedIn()) return askToSignIn("your diary");
    const all = (await API.bookings(true)).filter((b) => b.role === "tech");
    const up = upcoming(all).filter((b) => ["paid", "awaiting_payment"].includes(b.status));
    // Grouped by day, because a diary is read a day at a time.
    const days = [];
    up.forEach((b) => {
      const d = new Date(b.starts_at); d.setHours(0, 0, 0, 0);
      const key = d.getTime();
      const found = days.find((x) => x.key === key);
      (found || days[days.push({ key, rows: [] }) - 1]).rows.push(b);
    });
    fillHost(`
      <div class="pad stack gap12">
        ${days.length ? days.map((d) => `
          <div class="lbl">${dayLabel(d.key)}</div>
          ${d.rows.map(bookingRow).join("")}`).join("")
          : emptyCard("Nothing in the diary", "Paid appointments show up here.")}
      </div>`);
  });
  return head("Diary", "Your week") + host();
}

/* ── one appointment, from whichever side ────────────── */
/* ── check-in, 9 Oct 2026 ─────────────────────────────────────────────
   While an appointment screen is open, from 3 hours before to 12 hours after
   the start, the phone says how far it is from the place. The server keeps
   only that distance and when, never coordinates, and deletes it 30 days
   after the appointment. It is what lets a no-show be settled fairly: a nail
   tech who says "she did not come" is believed only if her phone was at the
   place, and a client whose phone was at the place cannot be called a
   no-show. Nothing here ever blocks the screen: no location, no check-in. */
const CHECKIN_SEEN = {};
function currentPos() {
  return new Promise((res) => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(
      (p) => res({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => res(null),
      { timeout: 10000, maximumAge: 60000, enableHighAccuracy: true });
  });
}
function checkInWindow(b) {
  if (!b || b.status !== "paid" || !b.starts_at) return false;
  const at = new Date(b.starts_at).getTime(), now = Date.now();
  return now >= at - 3 * 3600e3 && now <= at + 12 * 3600e3;
}
/* The first call carries no position: it only finds out whether the server
   side exists yet (and that this appointment is hers). Only then is the phone
   asked where it is, and the explanation shown, so nobody is asked for
   location before the feature is switched on. A call without a position
   stores nothing and does not use up the 5-minute limit. */
function maybeCheckIn(b) {
  try {
    if (!checkInWindow(b) || !API.signedIn()) return;
    API.checkIn(b.id, null, null).then(() => {
      const slot = document.getElementById("checkinSlot");
      if (slot) slot.innerHTML = CHECKIN_NOTE;
      const now = Date.now();
      if (CHECKIN_SEEN[b.id] && now - CHECKIN_SEEN[b.id] < 5 * 60e3) return;
      CHECKIN_SEEN[b.id] = now;
      return currentPos().then((p) => { if (p) return API.checkIn(b.id, p.lat, p.lng); });
    }).catch(() => { /* not switched on yet, or not hers: stay quiet */ });
  } catch (e) { /* never in the way of the screen */ }
}
const CHECKIN_NOTE = `<div class="tiny sub" style="text-align:center">While this screen is open,
  your phone tells Oma only <b>how far you are from the place</b>, never where you are.
  It is used to settle a no-show fairly and is deleted after 30 days.</div>`;

/* "I'm here" (Kamsy, 5 Nov 2026, no-show rule, option 1; 6 Nov: for the nail tech too,
   and shown from the START of the appointment): an explicit button for the CLIENT and
   the NAIL TECH, shown from the start of the appointment to 12 hours after. She
   taps it when she gets to the place; the phone is asked for its position only
   then, and only how far it is from the place is kept. Same rule as the
   check-in above: the first call carries no position and only finds out whether
   the server side exists, so the button never shows (and nobody is asked for
   location) until the "I'm here button" SQL has been run. */
function hereWindow(b) {
  if (!b || b.status !== "paid" || !b.starts_at) return false;
  const at = new Date(b.starts_at).getTime(), now = Date.now();
  return now >= at && now <= at + 12 * 3600e3;
}
const HERE_CARD = (id, tech) => `
  <div class="stack gap12"><div class="note pink"><div><b>Got to the place?</b> Tap the button so Oma knows you came.
    If your ${tech ? "client" : "nail tech"} later says you did not come, Oma can see that you were there.
    Your phone sends only <b>how far you are from the place</b>, once, when you tap.</div></div>
  <button class="btn" data-a="here" data-id="${esc(id)}">I'm here</button></div>`;
function maybeHere(b) {
  try {
    if (!b || !hereWindow(b) || !API.signedIn()) return;
    API.arrived(b.id, null, null).then((r) => {
      const slot = document.getElementById("hereSlot");
      if (!slot || !r || !r.ready || !r.open) return;
      slot.innerHTML = HERE_CARD(b.id, b.role === "tech");
    }).catch(() => { /* not switched on yet, or not hers: stay quiet */ });
  } catch (e) { /* never in the way of the screen */ }
}

function vJob(bookingId) {
  load(async () => {
    if (!API.signedIn()) return askToSignIn("this appointment");
    const all = await API.bookings(true);
    const b = all.find((x) => x.id === bookingId);
    if (!b) return fillHost(`<div class="pad"><div class="note"><div>That appointment is gone.</div></div></div>`);

    const asTech = b.role === "tech";
    const at = new Date(b.starts_at).getTime();
    const [words] = statusWords(b, asTech);

    fillHost(`
      <div class="pad stack gap12">
        <div class="ticket"><div style="padding:18px" class="stack gap12">
          <div class="kv"><span class="k">${asTech ? "Customer" : "Tech"}</span>
            <span class="v">${esc(asTech ? (b.customer_name || "A customer")
                                        : b.tech.business_name)}</span></div>
          <div class="kv"><span class="k">When</span>
            <span class="v">${dayLabel(at)} · ${hhmm(at)}</span></div>
          <div class="kv"><span class="k">Services</span>
            <span class="v">${b.items.map((i) => esc(i.name)).join("<br>") || "—"}</span></div>
          ${b.note ? `<div class="kv"><span class="k">Her note</span>
            <span class="v">${esc(b.note)}</span></div>` : ""}
          ${b.scan_shape ? `<div class="kv"><span class="k">Her scan</span>
            <span class="v">${esc(b.scan_shape)}</span></div>` : ""}
          <div class="kv" style="padding-top:12px;border-top:1px solid var(--line)">
            <span class="k">${b.status === "released" ? "Paid out" : "Held"}</span>
            <span class="v" style="font-size:19px">${kobo(b.total_kobo)}</span></div>
          <div class="kv"><span class="k">Status</span><span class="v">${esc(words)}</span></div>
        </div></div>

        <!-- Where she is going, on a home appointment. Filled after the paint
             because the server decides how much of it either of them may see:
             the area now, the street once the money is in escrow. -->
        <div id="whereSlot"></div>

        <!-- Kamsy, 20 Sep 2026: "for no reason can the customer message when
             she hasn't paid, or report either." Before payment there is
             nothing between them yet — no money held, no promise either
             side has to keep — so neither the chat door nor the report door
             opens until that changes. Both now read the same status list:
             not yet paid, same as already-over.

             Kamsy, 23 Sep 2026: "I don't want customers to be messaging
             techs or techs messaging customers after a finished booking" —
             'released' was missing from this list entirely, so the Message
             button kept showing (and working) on every appointment marked
             "finished" here. Added, matching the same close vChat already
             uses in p15_chat.js. -->
        ${["awaiting_payment", "cancelled", "expired", "refunded", "released"].includes(b.status) ? "" : `
          <button class="btn ghost" data-a="go" data-v="chat" data-id="${esc(b.id)}"
                  style="display:flex;align-items:center;justify-content:center;gap:9px">
            ${I.chat()} Message ${esc(asTech ? (b.customer_name || "her")
                                             : b.tech.business_name)}</button>`}

        ${!asTech && b.status === "awaiting_payment"
          ? `<button class="btn" data-a="go-pay" data-id="${esc(b.id)}">Pay now</button>` : ""}
        ${!asTech && b.status === "paid"
          ? `<button class="btn" data-a="go" data-v="ticket" data-id="${esc(b.id)}">
               Show the code</button>` : ""}
        ${asTech && b.status === "paid"
          ? `<div class="note pink"><div>Do her nails first, then scan her code
               when you are done. Scanning is what pays you.</div></div>
             <button class="btn" data-a="go" data-v="scanner">Open the scanner</button>` : ""}
        ${asTech && b.status === "paid" && Date.now() >= at + 30 * 60000
          ? `<div class="note"><div>Waited 30 minutes and she has not come? If you are at the place,
               tap this and you are paid the whole price. Your phone must be at the place.</div></div>
             <button class="btn ghost" data-a="noshow" data-id="${esc(b.id)}">Client didn't come</button>` : ""}
        <div id="hereSlot"></div>
        <div id="checkinSlot"></div>
        ${asTech && b.status === "paid"
          ? `<div style="text-align:center"><button class="tag" data-a="cantmake" data-id="${esc(b.id)}"
               style="color:var(--bad)">I can't make this appointment</button></div>` : ""}
        <!-- No cancel button, deliberately. An unpaid hold expires on its own
             after 30 minutes, and a paid one is escrow's problem: the tech
             scans at the end, and money nobody scanned auto-refunds 12 hours
             after the appointment (refund-window.sql). A free cancel button
             is a way to hold a tech's slot and drop it at no cost, over and
             over; making a pest pay first and wait for it back is the
             deterrent. -->

        <!-- Both sides, through the same door.
             Kamsy, 20 Sep 2026: "as long as the appointment has occurred the
             customer can never report anything." Once a booking is
             'released' the appointment has happened AND been paid for —
             that status only exists because the tech scanned the customer's
             own code, which is proof the two of them really met. There is
             nothing left to report at that point that this button could act
             on, so it disappears exactly there. Also gone before payment,
             for the same "nothing has happened yet" reason as the chat
             button above.

             Kamsy, 20 Sep 2026 (later the same day): "customers can't be
             able to report till after a service is finished." So it is not
             enough that the booking is merely 'paid' — the door only opens
             once the appointment's own time has actually run out, service
             end = starts_at + minutes. Before that, whatever "went wrong"
             hasn't happened yet, or is still happening, and this is quiet
             specifically so a loud one cannot be used as a threat mid
             appointment. A no-show is still reportable here as "Did not
             turn up" — a no-show is only knowable once the booked time is
             over anyway, so this same rule already covers it. -->
        ${(() => {
          if (["awaiting_payment", "released"].includes(b.status)) return "";
          const finishesAt = at + Math.max(0, b.minutes || 0) * 60000;
          if (Date.now() < finishesAt) return "";
          return `
        <div style="margin-top:22px;text-align:center">
          <button class="tag" data-a="go" data-v="report" data-id="${esc(b.id)}"
                  style="color:var(--bad)">Report a problem with this appointment</button>
        </div>`;
        })()}
      </div>`);
    fillWhere(bookingId);
    maybeCheckIn(b);
    maybeHere(b);
  });
  return head("Appointment", "") + host();
}

/* ── home, as a map ───────────────────────────────────────
   Home and Salons are NOT the same screen, and now they are not even the same
   shape. Salons is the list, closest first. Home is the map: she opens Oma and
   sees where the techs are, the way she sees where the drivers are.

   Three things this screen has to survive, because all three happen here: the
   browser refuses location, the tiles do not load, and Leaflet itself never
   arrives. In each of them the screen must still be a screen you can book an
   appointment from — so with no location it says so and offers her state, never a guessed city, and no Leaflet
   falls back to the plain list this function used to be.                    */

let MAP = null;      // the map itself (Apple's or Leaflet's), while the map screen is on
let PINS = [];       // { id, m, t } per tech, so a tap can find its marker
let NEAR = [];       // the techs the map was drawn from
let NEXTUP = null;   // her next appointment, shown in the sheet
let HOMEPOS = null;  // where we centred, and whether we had to guess it
let PICKID = null;   // the tech whose card is open, or null
let MAPRO = null;    // watches the map's box, see drawMap

/* ── near me, or the whole state ───────────────────────
   Kamsy, 8 Sep 2026: "Oma should show all the techs in a state on the map,
   not only nearby techs — it can still be a feature though."

   So both, and she says which. NEAR ME is the default because it is the
   question somebody standing in Lekki is actually asking; the state is for
   the other one — is there anybody in Enugu at all — which is the question a
   new city gets judged on, and an empty map is a bad answer to it when there
   are eleven techs forty kilometres away.

   The state list is only the states that HAVE somebody. A picker offering all
   thirty-seven when thirty-five are empty teaches people the app is empty. */
let MSCOPE = { all: false, state: null, chosen: false };

/* Is she looking at a whole state? Either she asked for one, or Oma cannot tell
   where she is and she has said which state she is in. Oma never picks a city
   for her: with no fix and no state chosen, the map shows nobody and asks. */
function stateView() {
  return !!(MSCOPE.all ||
    (HOMEPOS && HOMEPOS.guessed && MSCOPE.chosen && MSCOPE.state));
}
let MSTATES = [];       // [{ state, techs }] — filled once per map screen

/* paint() replaces the whole view. Leaflet keeps listeners on window and a
   running animation frame, so an instance left behind after its container is
   gone leaks and, worse, fights the next one for the same div. Every
   navigation calls this first. */
function stopMap() {
  if (MAPRO) { try { MAPRO.disconnect(); } catch (e) { /* gone */ } MAPRO = null; }
  if (MAP) { try { MAP.remove(); } catch (e) { /* already torn down */ } }
  // MSCOPE deliberately survives: she chose it, and coming back to the map
  // after looking at one tech should not silently put her back on "near me".
  MAP = null; PINS = []; NEAR = []; NEXTUP = null; HOMEPOS = null; PICKID = null;
}

/* Leaflet is deferred, so it is genuinely absent when boot() paints the first
   screen. Poll briefly rather than block the page on it. */
function waitForL(ms) {
  return new Promise((res) => {
    if (window.L) return res(window.L);
    const t0 = Date.now();
    const tick = setInterval(() => {
      if (window.L || Date.now() - t0 > ms) {
        clearInterval(tick);
        res(window.L || null);
      }
    }, 60);
  });
}

function vHomeLive() {
  load(async () => {
    stopMap();

    // Location and her bookings in parallel; neither should wait on the other,
    // and a GPS fix that never comes must not hold up the whole screen.
    const [pos, mine] = await Promise.all([
      whereAmI(),
      API.signedIn() ? API.bookings(false).catch(() => []) : Promise.resolve([]),
    ]);
    HOMEPOS = pos;
    // Which states have anybody. Asked every time the map opens, because a
    // stale list is how a tech who joined this morning stays invisible.
    MSTATES = await API.states().catch(() => []);
    MSTATES = MSTATES.filter((r) => r.state && r.state !== "(not said)");
    if (!MSCOPE.state) MSCOPE.state = (DB.me && DB.me.state)
      || (pos.guessed ? null : (MSTATES[0] || {}).state) || null;
    if (MSCOPE.all && !MSCOPE.state) MSCOPE.all = false;

    NEAR = (stateView()
      ? await API.stateTechs(MSCOPE.state, pos.guessed ? null : pos.lat,
                             pos.guessed ? null : pos.lng).catch(() => [])
      : pos.guessed ? []
      : await API.nearby(pos.lat, pos.lng, 15).catch(() => []));
    /* A travelling tech who is closed has no pin (the database no longer says
       where she is), but she stays in the list, dimmed, and is bookable for a
       later time. Open techs come first. A tech with no position that is NOT
       closed is still dropped, as before. */
    NEAR = openFirst(NEAR.filter((t) => isClosed(t)
      || (Number.isFinite(+t.lat) && Number.isFinite(+t.lng))));
    NEXTUP = upcoming(mine).filter((b) => b.status !== "cancelled")[0] || null;

    const L = await waitForMap(6000);
    if (!L) return homeAsList();

    fillHost(`
      <div id="map"></div>
      <div class="mapbtns">
        <button class="mapbtn" data-a="map-me" aria-label="Centre the map on me">${I.pin()}</button>
        <button class="mapbtn pink" data-a="startscan" aria-label="Scan your hands">${I.scan()}</button>
        <button class="mapbtn" data-a="paste-tech"
                aria-label="Paste a nail tech's link">${I.clip()}</button>
      </div>
      <div class="mapsheet" id="msheet">
        <button class="mapgrip" id="mgrip" type="button"
                aria-label="Drag to resize the list, or tap to collapse it"><i></i></button>
        <div class="mapbody" id="mbody"></div>
      </div>`);

    // The sheet is painted first so the map can be fitted around it. Fitting
    // to a guessed height put the nearest tech — the one she most wants —
    // underneath the card that is supposed to be about her.
    SNAP = 1;
    paintSheet();
    wireSheetDrag();
    drawMap(pos, NEAR);
  });

  const me = DB.me || {};
  // The map comes FIRST and fills the whole view; the greeting is laid over it
  // rather than sitting in a bar above it. That is the difference between a map
  // in a rectangle and a map that is the screen.
  return `
  <div class="mapwrap" id="ahost">${spinner("Looking around you")}</div>
  <div class="maptop">
    <div class="mapgreet">
      <div class="who">
        <div class="small sub" style="font-weight:600">${greet()}</div>
        <div class="nm">${esc((me.name || "there").split(" ")[0])}</div>
      </div>
      <button class="avatar" data-a="go" data-v="more">${esc(initials(me.name))}</button>
    </div>
  </div>`;
}

/* THE SCOPE PILL IS GONE. It floated over the top of the map, which on the
   home screen means over the top of the scan card — a control almost nobody
   needed, covering the sentence that explains what a hand scan is. Two
   permanent buttons for a question that only arises when the map is empty.

   Where it went: "See other states" now lives in the empty state, which is
   the only moment the question is real, and the heading below carries the way
   back. Kamsy, 16 Sep 2026: "remove the near me and other states features but
   leave the 'other states' below". */

/* One pin. The initials rather than a dot, so a map of six techs is readable
   without tapping any of them.

   Kamsy, 23 Sep 2026: "let the techs without shops have circle pins on the
   map since they are not solid on the app anymore" — a shop is a fixed
   point, so it gets the squircle-with-a-corner pin, pointing at the exact
   spot. A travelling tech's pin is her hexagon's centre already (see
   hex.sql), not a fixed address, and now she is meant to be moving through
   her whole working window automatically (p20_live.js) rather than sitting
   still — a plain circle, with no corner pretending to point at one place. */
function pinIcon(t, on) {
  const n = on ? 44 : 36;
  const circle = t.has_salon === false;
  return (MLIB || window.L).divIcon({
    className: "",
    html: `<div class="tpin${on ? " on" : ""}${circle ? " circle" : ""}${isClosed(t) ? " dim" : ""}"><b><span>${esc(initials(t.business_name))}</span></b></div>`,
    iconSize: [n, n],
    iconAnchor: circle ? [n / 2, n / 2] : [n / 2, n],
  });
}

function drawMap(pos, list) {
  const el = document.getElementById("map");
  if (!el) return;
  const L = MLIB || window.L;      // Apple's map or Leaflet, see p26_applemap.js
  // Two quick paints can both get this far; the first map must not be left behind.
  if (MAP) { try { MAP.remove(); } catch (e) { /* already torn down */ } MAP = null; }
  list = list.filter((t) => Number.isFinite(+t.lat) && Number.isFinite(+t.lng));   // pins only for those who have a place

  MAP = L.map(el, { zoomControl: false, attributionControl: false });
  L.control.attribution({ position: "topleft" }).addTo(MAP);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, minZoom: pos.guessed ? 5 : 9,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(MAP);

  // Her own position is a dot, not a pin, and cannot be tapped — it is not a
  // place you can book.
  if (!pos.guessed) L.marker([pos.lat, pos.lng], {
    icon: L.divIcon({ className: "", html: '<div class="mepin"></div>',
                      iconSize: [16, 16], iconAnchor: [8, 8] }),
    interactive: false, keyboard: false,
  }).addTo(MAP);

  // This pin is the centre of her hexagon, not her address — see hex.sql.
  // The hexagon itself is deliberately NOT drawn: the customer sees an
  // ordinary pin and does not need a lesson in how the rounding works. The
  // rounding still happens, in the database, where it cannot be undone.
  //
  // Kamsy, 23 Sep 2026, from a screenshot: Ayo studio (10 m away, no shop)
  // was right there in the list under the sheet but never showed on the map
  // at all — only Emma studio's (37 m away) pin did. Nothing was wrong with
  // Ayo's data. hex.sql's "shown" grid rounds a published position to
  // roughly a 600 m cell on purpose, for privacy (a room in someone's house
  // must never be pinpointed) — so any two techs that close land on the
  // EXACT same published point, not just a nearby one. Two markers on the
  // identical pixel is one marker, and whichever got added to the map last
  // simply sits on top of the other, hiding it completely. This has nothing
  // to do with having a shop or not; it will happen to any two techs inside
  // the same rounding cell. Group the list by that shared point and nudge
  // duplicates into a small ring around it — a purely visual spread, not a
  // change to the coordinate the privacy rounding produced — so every tech
  // in a crowded cell gets her own visible, tappable pin.
  const groups = new Map();
  list.forEach((t) => {
    const key = (+t.lat).toFixed(5) + "," + (+t.lng).toFixed(5);
    (groups.get(key) || groups.set(key, []).get(key)).push(t);
  });
  PINS = [];
  groups.forEach((group) => {
    group.forEach((t, i) => {
      let lat = +t.lat, lng = +t.lng;
      if (group.length > 1) {
        // An 18 m ring — enough to separate a 36px pin from its neighbours
        // at any zoom the map opens at, still well inside the 600 m cell
        // they were already rounded to.
        const ang = (2 * Math.PI * i) / group.length;
        lat += (18 * Math.cos(ang)) / 111320;
        lng += (18 * Math.sin(ang)) / (111320 * Math.cos(lat * Math.PI / 180));
      }
      const m = L.marker([lat, lng], { icon: pinIcon(t, false), title: t.business_name })
        .addTo(MAP);
      // Leaflet stops marker clicks from reaching the page, so these cannot go
      // through the one delegated handler like everything else does.
      m.on("click", () => choosePin(t.id));
      PINS.push({ id: t.id, m, t });
    });
  });

  // Open on her and the five nearest rather than on the whole city. The extra
  // padding at the bottom is the sheet's; without it the nearest tech opens
  // underneath the card that is meant to be about her.
  if (list.length) {
    const sheet = document.getElementById("msheet");
    const room = el.getBoundingClientRect().height;
    const under = Math.min(room * 0.62,
      (sheet ? snapPx(SNAP) : 220) + 36);   // where the sheet will stop; it is still sliding
    // Near me opens on her and the five closest. A whole state has to open on
    // the STATE — fitting Lagos to her five nearest would show her the same
    // corner of Lekki and quietly answer a different question from the one she
    // asked. Her own position is still in the bounds, so she can see where she
    // sits in it.
    const me = pos.guessed ? [] : [[pos.lat, pos.lng]];
    const wholeState = stateView();
    const frame = wholeState
      ? [...me, ...list.map((t) => [+t.lat, +t.lng])]
      : [...me, ...list.slice(0, 5).map((t) => [+t.lat, +t.lng])];
    MAP.fitBounds(frame, {
      paddingTopLeft: [40, 132], paddingBottomRight: [40, under],
      maxZoom: wholeState ? 13 : 15,
    });
  } else if (pos.guessed) {
    MAP.setView([9.08, 8.68], 6);      // Nigeria as a whole, never one city
  } else {
    MAP.setView([pos.lat, pos.lng], 14);
  }
  /* Leaflet measures its container ONCE and only draws tiles for that box. On a
     phone the box is still settling when the map is built — the address bar
     hides, the safe area resolves — so a single delayed nudge is not enough:
     the map ends up with tiles across the top and a blank band underneath,
     which is exactly what happened. Watch the box instead and re-measure every
     time it actually changes. */
  const nudge = () => { if (MAP) MAP.invalidateSize({ animate: false }); };
  if (window.ResizeObserver) {
    MAPRO = new ResizeObserver(nudge);
    MAPRO.observe(el);
  }
  requestAnimationFrame(nudge);
  setTimeout(nudge, 120);
  setTimeout(nudge, 600);       // iOS settles late
}

function choosePin(id) {
  PICKID = PICKID === id ? null : id;
  PINS.forEach((p) => {
    p.m.setIcon(pinIcon(p.t, p.id === PICKID));
  });
  const hit = PINS.find((p) => p.id === PICKID);
  if (hit && SNAP === 0) setSnap(1);   // her card is no use behind a shut sheet
  if (hit && MAP) {
    // Close in on the tech she tapped, the way a ride app does. Never zoom
    // back out; she may have zoomed in herself.
    const z = Math.max(MAP.getZoom(), 15);
    // And put her ABOVE the sheet rather than in the middle of the map, which
    // is behind it. Shifting the centre down in world pixels moves her up the
    // screen by the same amount.
    const s = document.getElementById("msheet");
    const drop = s ? s.getBoundingClientRect().height / 2 : 0;
    MAP.setView(MAP.unproject(MAP.project(hit.m.getLatLng(), z).add([0, drop]), z),
                z, { animate: true });
  }
  paintSheet();
}

function recentreMap() {
  if (!MAP) return;
  whereAmI().then((p) => {
    if (p.guessed) return askLocation();     // explain, never guess a place
    HOMEPOS = p;
    if (MAP) MAP.setView([p.lat, p.lng], 15, { animate: true });
  });
}

/* ── the sheet over the map ─────────────────────────────
   Two states and no more: the short list of who is near, or the one tech whose
   pin was tapped. */
function paintSheet() {
  const b = document.getElementById("mbody");
  if (!b) return;
  const chosen = NEAR.find((t) => t.id === PICKID);
  b.innerHTML = chosen ? sheetOne(chosen) : sheetMany();
  b.scrollTop = 0;
}

/* ── the sheet slides ──────────────────────────────────
   Three positions: out of the way, half, and most of the screen. Snapping
   rather than free height means it always lands somewhere deliberate, and the
   map is never left with a useless sliver.                                  */
const SNAPS = [0.16, 0.46, 0.84];   // of the room between the map top and the bar
let SNAP = 1;

/* How tall the sheet is allowed to be. Measured rather than assumed: the gap
   under it belongs to the bottom bar, and that gap is different on a phone
   with a home indicator. */
function sheetRoom() {
  const wrap = document.querySelector(".mapwrap");
  const s = document.getElementById("msheet");
  if (!wrap || !s) return 0;
  const w = wrap.getBoundingClientRect(), r = s.getBoundingClientRect();
  return Math.max(120, w.height - (w.bottom - r.bottom) - 16);
}
const snapPx = (i) => Math.round(sheetRoom() * SNAPS[i]);

function setSnap(i) {
  SNAP = Math.max(0, Math.min(SNAPS.length - 1, i));
  const s = document.getElementById("msheet");
  if (s) s.style.height = snapPx(SNAP) + "px";
  if (MAP && MAP.sheetMoved) MAP.sheetMoved();
}

function wireSheetDrag() {
  const s = document.getElementById("msheet"), g = document.getElementById("mgrip");
  if (!s || !g) return;
  setSnap(SNAP);

  let from = null, startH = 0, moved = 0;

  g.addEventListener("pointerdown", (e) => {
    from = e.clientY;
    startH = s.getBoundingClientRect().height;
    moved = 0;
    s.classList.add("dragging");
    try { g.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
  });

  g.addEventListener("pointermove", (e) => {
    if (from === null) return;
    const dy = e.clientY - from;             // down is positive, so height falls
    moved = Math.max(moved, Math.abs(dy));
    s.style.height =
      Math.max(snapPx(0), Math.min(snapPx(SNAPS.length - 1), startH - dy)) + "px";
  });

  function land() {
    if (from === null) return;
    from = null;
    s.classList.remove("dragging");
    // A tap, not a drag: collapse it, or open it again if it is already down.
    if (moved < 6) return setSnap(SNAP === 0 ? 1 : 0);
    const h = s.getBoundingClientRect().height;
    let best = 0;
    SNAPS.forEach((_, i) => {
      if (Math.abs(snapPx(i) - h) < Math.abs(snapPx(best) - h)) best = i;
    });
    setSnap(best);
  }
  g.addEventListener("pointerup", land);
  g.addEventListener("pointercancel", land);

  // Up and down arrows do the same thing for anyone not using a finger.
  g.addEventListener("keydown", (e) => {
    if (e.key === "ArrowUp")   { e.preventDefault(); setSnap(SNAP + 1); }
    if (e.key === "ArrowDown") { e.preventDefault(); setSnap(SNAP - 1); }
  });
}

function sheetOne(t) {
  return `
    <div class="rowbetween" style="margin-bottom:8px">
      <div class="lbl" style="margin:0">Nail tech</div>
      <button class="tiny sub" data-a="map-clear" style="font-weight:700">Close</button>
    </div>
    ${techRowLive(t)}
    <div class="tiny sub" style="margin-top:8px">
      You get her address 30 minutes before your appointment.</div>
    <button class="btn mt12" data-a="tech-open" data-id="${esc(t.id)}"
            data-name="${esc(t.business_name)}">See what she does</button>`;
}

function sheetMany() {
  const n = NEAR.length;
  return `
    ${NEXTUP ? `<div class="lbl">Coming up</div>${bookingRow(NEXTUP)}
                <div style="height:14px"></div>` : ""}
    <div class="rowbetween" style="margin-bottom:8px">
      <div class="lbl" style="margin:0">${stateView()
        ? `Nail techs in ${esc(MSCOPE.state || "that state")}`
        : n ? `${n} nail tech${n > 1 ? "s" : ""} near you`
            : "Nail techs near you"}</div>
      <!-- The return journey. Without the pill, somebody who tapped through to
           a state and FOUND people had no way back — the empty state's "Back
           to near me" only appears when there is nothing there. -->
      ${stateView()
        ? `<span class="seeall" data-a="map-scope" data-v="near">Near me</span>`
        : n > 3 ? `<span class="seeall" data-a="go" data-v="salons">See all</span>` : ""}
    </div>
    ${HOMEPOS && HOMEPOS.guessed ? noPlaceNote() : ""}
    ${HOMEPOS && !HOMEPOS.guessed ? `
      <div class="locline ${HOMEPOS.acc > 150 ? "rough" : ""}">
        ${I.pin(true)}
        <span>${HOMEPOS.acc
          ? `Using your location, to about ${HOMEPOS.acc < 1000
               ? Math.round(HOMEPOS.acc) + " m"
               : (HOMEPOS.acc / 1000).toFixed(1) + " km"}`
          : "Using your location"}</span>
        <button class="lnk" data-a="ask-loc">Refresh</button>
      </div>` : ""}
    ${n ? NEAR.slice(0, 3).map(techRowLive).join("")
        : (HOMEPOS && HOMEPOS.guessed && !stateView()) ? "" : emptyNear(true)}
`;
}

/* Oma could not tell where she is. It says so and offers the two ways out —
   turn location on, or say which state she is in — and never picks a city for
   her. (It used to fall back to Lagos Island, which put Lagos on the map of
   somebody standing in Enugu.) */
function noPlaceNote() {
  const why = HOMEPOS && HOMEPOS.why;
  const says = why === "opted_out" ? "You turned location off in Oma's settings."
    : why === "denied" ? "Location is blocked for Oma in this browser."
    : "Oma could not get a fix on where you are just now.";
  if (stateView()) {
    return `<div class="note warn" style="margin-bottom:10px"><div>
      <b>These are not distances from you.</b> ${says}
      <button class="lnk" data-a="ask-loc">Use my location</button>
    </div></div>`;
  }
  const states = (MSTATES || []).slice()
    .sort((a, b) => String(a.state).localeCompare(String(b.state)));
  return `<div class="note warn" style="margin-bottom:10px"><div>
      <b>Oma can't tell where you are.</b> ${says} Turn location on to see
      nail techs near you.
      <button class="lnk" data-a="ask-loc">Use my location</button>
    </div></div>
    ${states.length ? `<div class="tiny sub" style="margin:4px 2px 6px">Or choose your state</div>
      <div style="margin-bottom:10px">${states.map((r) => `<button class="btn ghost sm"
        style="width:auto;margin:0 6px 6px 0" data-a="map-elsewhere"
        data-v="${esc(r.state)}">${esc(r.state)}</button>`).join("")}</div>` : ""}`;
}

/* ── the way out of an empty map ──────────────────────
   "No nail techs near you yet" and then nothing was a dead end, and it is the
   commonest screen Oma has: a marketplace is empty everywhere until it is full
   somewhere. A woman in Kano with nobody listed near her got a dashed box and
   no next move, when Oma had techs in Lagos the whole time.

   So the empty state carries the answer to "well, where ARE they?" — one tap
   to the busiest state, using the scope the map already has rather than a new
   idea. MSTATES is already loaded for the state picker; this reads the same
   list and needs no extra request.

   It is a LINK, not a button. A filled pink slab inside a dashed empty box is
   two competing shapes arguing in a space the size of a postcard, and it made
   the absence of nail techs look like the main event on the screen. The map is
   the screen; this is a footnote on it. And it says "other states" rather than
   naming one, because the point being made is that Oma has people elsewhere —
   which state is a detail she can change in the pill once she is there.

   It also settles the App Store problem. App Review runs in California: a
   reviewer who taps Allow on the location prompt gets Cupertino coordinates
   and an empty map, which reads as a broken app and is a Guideline 2.1
   rejection. Oma's fallback to Lagos Island only fires when location FAILS,
   so it never helps the reviewer who says yes. This does, and it does it by
   being the finished version of the screen rather than a thing bolted on for
   Apple. */
function busiestState() {
  if (!MSTATES || !MSTATES.length) return null;
  return MSTATES.reduce((a, b) => (Number(b.techs) || 0) > (Number(a.techs) || 0) ? b : a);
}

function emptyNear(pad) {
  const b = busiestState();
  // Already looking at a whole state, or nothing is listed anywhere yet. In
  // both cases there is nowhere better to send her, and a button that goes
  // somewhere equally empty is worse than no button.
  const out = !stateView() && b && (Number(b.techs) || 0) > 0;
  return `<div class="empty"${pad ? ` style="padding:18px 12px"` : ""}>
    <div class="ic">${I.pin()}</div>
    <b>${stateView() ? `No nail techs in ${esc(MSCOPE.state || "that state")} yet`
                    : "No nail techs near you yet"}</b>
    Oma shows nail techs who have listed themselves.
    ${out ? `<div style="margin-top:10px"><button class="lnk" style="margin-left:0"
      data-a="map-elsewhere" data-v="${esc(b.state)}">See other states</button></div>` : ""}
    ${stateView() ? `<div style="margin-top:10px"><button class="lnk" style="margin-left:0"
      data-a="map-scope" data-v="near">Back to near me</button></div>` : ""}
  </div>`;
}

/* ── home without a map ─────────────────────────────────
   Leaflet did not arrive. This is the screen home was before it was a map, and
   it books an appointment just as well. */
function homeAsList() {
  const last = DB.scans[0];
  fillHost(`
    <div class="maplist">
      <!-- The big pink "Hand scan" card was here and is gone — Kamsy,
           16 Sep 2026. Scanning is not orphaned by that: the pink button in
           the middle of the bottom bar does the same thing, from every screen
           rather than only this one, and it is the largest target in the app.
           The card was a second front door standing next to the first,
           spending the whole top of home on a thing you can already reach
           with your thumb without looking.

           The MAP version of home never had one; this is the fallback screen,
           and the two now agree about what the top of home is for. -->
      ${last ? `<div class="pad mt16">${scanCard(last)}</div>` : ""}

      ${NEXTUP ? `<div class="pad mt16"><div class="lbl">Coming up</div></div>
                  <div class="pad stack gap12">${bookingRow(NEXTUP)}</div>` : ""}

      <div class="seehead">
        <h3>${stateView() ? `Nail techs in ${esc(MSCOPE.state || "your state")}`
                          : "Nail techs near you"}</h3>
        ${stateView()
          ? `<span class="seeall" data-a="map-scope" data-v="near">Near me</span>`
          : NEAR.length > 3 ? `<span class="seeall" data-a="go" data-v="salons">See all</span>` : ""}
      </div>
      <div class="pad stack gap12">
        ${NEAR.length
          ? NEAR.slice(0, 3).map(techRowLive).join("")
          : emptyNear(false)}
      </div>
      <div style="height:16px"></div>
    </div>`);
}

/* Her position, or { guessed: true } with NO coordinates when a browser would
   not say where she is. It used to hand back Lagos Island so a screen was never
   empty, which showed Lagos to somebody standing in Enugu. Callers must check
   .guessed; there is no city in it to use by mistake. High accuracy is asked for on purpose:
   the question this screen answers is "which of these two streets", and a
   network-derived fix in Lagos can be a kilometre out — which is exactly the
   confusion this is meant to remove. It costs a few seconds, so the timeout is
   generous rather than the eight seconds it was. */
// A customer's off switch. There is no browser API to revoke a granted
// geolocation permission from the page, so "off" here means Oma stops
// asking — whereAmI() short-circuits below instead of ever calling
// navigator.geolocation. Never applies to a tech: her own live tracking is
// a different switch (LIVE.on) with its own meaning.
const GEO_OPT_KEY = "omaGeoOptOut";
function geoOptedOut() {
  if (typeof DB !== "undefined" && DB.role === "tech") return false;
  try { return localStorage.getItem(GEO_OPT_KEY) === "1"; } catch (e) { return false; }
}
function setGeoOptOut(v) {
  try {
    if (v) localStorage.setItem(GEO_OPT_KEY, "1");
    else localStorage.removeItem(GEO_OPT_KEY);
  } catch (e) { /* private mode */ }
}

function whereAmI() {
  const NOWHERE = { lat: null, lng: null, guessed: true, why: "unavailable" };
  if (geoOptedOut()) return Promise.resolve(Object.assign({}, NOWHERE, { why: "opted_out" }));
  return new Promise((res) => {
    if (!navigator.geolocation) return res(NOWHERE);
    navigator.geolocation.getCurrentPosition(
      (p) => res({
        lat: p.coords.latitude, lng: p.coords.longitude, guessed: false,
        // Metres. Worth showing when it is bad: a 900 m fix makes "400 m away"
        // a lie, and she should be able to see that rather than trust it.
        acc: Math.round(p.coords.accuracy || 0),
      }),
      (err) => res(Object.assign({}, NOWHERE, {
        why: err && err.code === 1 ? "denied"
           : err && err.code === 3 ? "timeout" : "unavailable",
      })),
      // maximumAge was a minute, so the browser could hand back a fix from
      // wherever she was a minute ago. Zero means this really does ask the
      // phone. Spamming the GPS is prevented one level up instead — the
      // search screen reuses its answer for two minutes — which is the right
      // place for it, because that layer knows whether a distance is even
      // being shown.
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}

/* granted | prompt | denied | unknown. Worth knowing before offering a button:
   once a browser has been told no, asking again does nothing at all, and a
   button that silently does nothing is worse than no button. */
function locState() {
  return new Promise((res) => {
    try {
      if (!navigator.permissions || !navigator.permissions.query) return res("unknown");
      navigator.permissions.query({ name: "geolocation" })
        .then((p) => res(p.state)).catch(() => res("unknown"));
    } catch (e) { res("unknown"); }
  });
}

/* The button on the "Oma can't tell where you are" note, and the arrow on the map. */
async function askLocation() {
  if (await locState() === "denied") {
    return toast("Location is blocked for Oma. Turn it back on in your browser's "
               + "settings for this site, then try again.");
  }
  toast("Looking for you\u2026");
  const p = await whereAmI();
  if (p.guessed) {
    return toast(p.why === "denied"
      ? "Oma cannot see your location, so it cannot show who is near you. Choose your state instead."
      : "Could not get a fix. Outdoors, or with Wi-Fi on, usually does it.");
  }
  HOMEPOS = p;
  paint();                       // redraw home around where she actually is
}
