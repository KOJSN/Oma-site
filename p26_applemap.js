/* ══ Apple's map, with OpenStreetMap standing behind it ══════════════════
   Kamsy, 30 Dec 2026: "apple map on the web app then".

   The two screens with a map (home, and "Where to go" on a ticket) were
   written against Leaflet. Rather than write each of them twice, this gives
   Apple's map the same small set of moves Leaflet has: map, marker, divIcon,
   polyline, setView, fitBounds. waitForMap() hands back whichever is working,
   and the screens do not need to know which one they got.

   Apple's script is fetched only when a map or an address is actually needed.
   If the key is missing, the script is blocked, Apple refuses the key or the
   day's free allowance runs out, everything goes on with OpenStreetMap. A
   customer never sees an empty map because of Apple. */
const APPLE = { bad: false, why: "", ready: null, lib: null };
let MLIB = null;                     // the library the map on screen was drawn with

function appleWanted() {
  const c = window.OMA_MAPS;
  if (!c || !c.key || APPLE.bad) return false;
  if (c.live) return true;
  try {
    const q = new URLSearchParams(location.search).get("map");
    if (q === "apple") sessionStorage.setItem("oma-map", "apple");
    if (q === "osm") sessionStorage.removeItem("oma-map");
    return sessionStorage.getItem("oma-map") === "apple";
  } catch (e) { return false; }
}

/* Something went wrong with Apple. Remember it for this visit, and if one of
   its maps is on the screen right now, draw that screen again without it. */
function appleFailed(why) {
  if (APPLE.bad) return;
  APPLE.bad = true; APPLE.why = String(why || "unknown");
  console.warn("Apple map off, using OpenStreetMap: " + APPLE.why);
  if (!MAP || !MAP.isApple) return;
  if (document.getElementById("plMap")) placePaint();
  else if (document.getElementById("map")) paint();
}

/* maps-key.js is deferred, so on a quick phone the first screen is drawn before
   it has arrived. Without this wait the first map would always be the old one. */
let KEYWAIT = null;
function keyFile() {
  if (window.OMA_MAPS) return Promise.resolve();
  return KEYWAIT || (KEYWAIT = new Promise((res) => {
    const t0 = Date.now();
    const tick = setInterval(() => {
      if (window.OMA_MAPS || Date.now() - t0 > 2500) { clearInterval(tick); res(); }
    }, 40);
  }));
}

async function appleReady() {
  await keyFile();
  if (!appleWanted()) return null;
  if (APPLE.ready) return APPLE.ready;
  APPLE.ready = new Promise((res) => {
    let over = false;
    const end = (ok, why) => {
      if (over) return;
      over = true;
      if (!ok) { appleFailed(why); return res(null); }
      try { APPLE.lib = APPLE.lib || appleLib(window.mapkit); res(APPLE.lib); }
      catch (e) { appleFailed(e.message); res(null); }
    };
    window.omaMapKit = () => {
      const mk = window.mapkit;
      if (!mk || !mk.Map || !mk.Annotation) return end(false, "library did not load");
      mk.addEventListener("error", (e) => {
        const why = (e && e.status) || "error";
        if (over) appleFailed(why); else end(false, why);
      });
      mk.addEventListener("configuration-change", () => end(true));
      mk.init({ authorizationCallback: (done) => done(window.OMA_MAPS.key), language: "en" });
      // No word either way: go ahead. A late refusal still switches back.
      setTimeout(() => end(true), 2500);
    };
    const s = document.createElement("script");
    s.src = "https://cdn.apple-mapkit.com/mk/6/mapkit.core.js";
    s.async = true; s.crossOrigin = "anonymous";
    s.dataset.callback = "omaMapKit";
    s.dataset.libraries = "map,annotations,overlays,services";
    s.onerror = () => end(false, "script blocked");
    document.head.appendChild(s);
    setTimeout(() => { if (!window.mapkit) end(false, "too slow"); }, 6000);
  });
  return APPLE.ready;
}

/* The one the screens call. */
async function waitForMap(ms) {
  MLIB = (await appleReady()) || (await waitForL(ms));
  return MLIB;
}

/* ── the same moves as Leaflet, made on Apple's map ── */
const merc = {
  size: (z) => 256 * Math.pow(2, z),
  px(lat, lng, z) {
    const s = merc.size(z), r = Math.max(-85, Math.min(85, lat)) * Math.PI / 180;
    return { x: (lng + 180) / 360 * s,
             y: (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * s };
  },
  ll(x, y, z) {
    const s = merc.size(z);
    return { lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y / s))) * 180 / Math.PI,
             lng: x / s * 360 - 180 };
  },
};
function mapPoint(x, y) { return { x, y, add: (d) => mapPoint(x + d[0], y + d[1]) }; }
function asLL(p) { return Array.isArray(p) ? { lat: +p[0], lng: +p[1] } : { lat: +p.lat, lng: +p.lng }; }

function appleLib(mk) {
  const at = (p) => { const q = asLL(p); return new mk.Coordinate(q.lat, q.lng); };
  const isDark = () => {
    const t = document.documentElement.dataset.theme;
    return t ? t === "dark" : matchMedia("(prefers-color-scheme:dark)").matches;
  };

  class AMap {
    constructor(el, o) {
      this.isApple = true;
      this.el = el;
      const fixed = o && o.dragging === false;
      this.pad = { top: 0, right: 0, bottom: this.under(), left: 0 };
      this.m = new mk.Map(el, {
        colorScheme: isDark() ? "dark" : "light",
        padding: new mk.Padding(this.pad.top, this.pad.right, this.pad.bottom, this.pad.left),
        showsMapTypeControl: false, showsZoomControl: false,
        showsUserLocationControl: false, isRotationEnabled: false,
        isScrollEnabled: !fixed, isZoomEnabled: !(o && o.touchZoom === false),
      });
      // A still map on a phone must let her finger scroll the page past it.
      if (fixed) el.style.pointerEvents = "none";
      this.pins = new Map();
      this.m.addEventListener("select", (e) => {
        const p = e.annotation && this.pins.get(e.annotation);
        if (!p) return;
        // Let go at once, so tapping the same pin again is a new tap.
        setTimeout(() => { try { e.annotation.selected = false; } catch (x) { /* gone */ } }, 0);
        if (p.tap) p.tap();
      });
      this.touched = false;
      this.mark = () => { this.touched = true; };
      ["pointerdown", "wheel"].forEach((n) => el.addEventListener(n, this.mark, { passive: true, capture: true }));
      this.box = this.size();
    }
    /* Apple's name and "Legal" sit at the bottom and must stay readable, so the
       part the sheet covers is declared as padding. */
    under() {
      const s = this.el.id === "map" && document.getElementById("msheet");
      if (!s) return 0;
      // Where the sheet is going, not where it is: it slides, and measuring it
      // half way gave the wrong answer.
      const a = this.el.getBoundingClientRect(), b = s.getBoundingClientRect();
      return Math.round(Math.max(0, Math.min(a.height * 0.7, a.bottom - b.bottom + snapPx(SNAP))));
    }
    /* The sheet went up or down. Move Apple's name with it and keep the
       streets where they are. */
    sheetMoved() {
      const n = this.under();
      if (Math.abs(n - this.pad.bottom) < 2) return;
      const c = this.middle(), z = this.getZoom(), last = this.last;
      this.pad.bottom = n;
      this.m.padding = new mk.Padding(0, 0, n, 0);
      this.setView(c, z);
      this.last = last;
    }
    middle() {
      const g = this.m.region, z = this.getZoom(), s = this.size(), d = this.pad;
      const n = merc.px(g.center.latitude + g.span.latitudeDelta / 2, g.center.longitude, z);
      const b = merc.px(g.center.latitude - g.span.latitudeDelta / 2, g.center.longitude, z);
      return merc.ll(n.x + (d.right - d.left) / 2, (n.y + b.y) / 2 + (d.bottom - d.top) / 2, z);
    }
    size() {
      const r = this.el.getBoundingClientRect();
      return { w: Math.max(80, r.width), h: Math.max(80, r.height) };
    }
    /* Leaflet's centre is the centre of the whole box, sheet or no sheet.
       Apple's region is what shows inside the padding. Same picture, said the
       other way round. */
    setView(c, z, o) {
      this.last = () => this.setView(c, z);
      const p = asLL(c), s = this.size(), d = this.pad, k = merc.px(p.lat, p.lng, z);
      const a = merc.ll(k.x - s.w / 2 + d.left, k.y - s.h / 2 + d.top, z);
      const b = merc.ll(k.x + s.w / 2 - d.right, k.y + s.h / 2 - d.bottom, z);
      const region = new mk.CoordinateRegion(
        new mk.Coordinate((a.lat + b.lat) / 2, (a.lng + b.lng) / 2),
        new mk.CoordinateSpan(Math.abs(a.lat - b.lat), Math.abs(b.lng - a.lng)));
      this.m.setRegionAnimated(region, !!(o && o.animate));
      return this;
    }
    fitBounds(pts, o) {
      o = o || {};
      const tl = o.paddingTopLeft || o.padding || [0, 0], br = o.paddingBottomRight || o.padding || [0, 0];
      const q = pts.map((p) => { const l = asLL(p); return merc.px(l.lat, l.lng, 0); });
      const xs = q.map((p) => p.x), ys = q.map((p) => p.y), s = this.size();
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const rw = Math.max(40, s.w - tl[0] - br[0]), rh = Math.max(40, s.h - tl[1] - br[1]);
      const z = Math.min(o.maxZoom || 18,
        Math.log2(rw / Math.max(x1 - x0, 1e-9)), Math.log2(rh / Math.max(y1 - y0, 1e-9)));
      const f = Math.pow(2, z);
      const c = merc.ll((x0 + x1) / 2 * f + (br[0] - tl[0]) / 2, (y0 + y1) / 2 * f + (br[1] - tl[1]) / 2, z);
      this.setView(c, z);
      this.last = () => this.fitBounds(pts, o);
      return this;
    }
    getZoom() {
      const w = Math.max(40, this.size().w - this.pad.left - this.pad.right);
      return Math.log2(w * 360 / (256 * Math.max(1e-9, this.m.region.span.longitudeDelta)));
    }
    project(p, z) { const l = asLL(p), k = merc.px(l.lat, l.lng, z); return mapPoint(k.x, k.y); }
    unproject(p, z) { return merc.ll(p.x, p.y, z); }
    /* The box settles late on a phone. Apple redraws itself; what it cannot
       know is that the opening picture was worked out for the old size. */
    invalidateSize() {
      const s = this.size();
      if (Math.abs(s.w - this.box.w) < 2 && Math.abs(s.h - this.box.h) < 2) return this;
      this.box = s;
      this.pad.bottom = this.under();
      this.m.padding = new mk.Padding(0, 0, this.pad.bottom, 0);
      if (!this.touched && this.last) this.last();
      return this;
    }
    remove() {
      ["pointerdown", "wheel"].forEach((n) => this.el.removeEventListener(n, this.mark, { capture: true }));
      this.pins.clear();
      this.m.destroy();
    }
  }

  /* Apple stands the bottom middle of an element on the spot. A shop's pin
     wants exactly that; a round one wants its middle there, so its picture is
     let down by half its own height. */
  const dress = (box, icon) => {
    const n = icon.iconSize, mid = icon.iconAnchor[1] < n[1];
    box.style.cssText = `width:${n[0]}px;height:${n[1]}px`;
    box.innerHTML = `<div style="${mid ? `transform:translateY(${n[1] - icon.iconAnchor[1]}px)` : ""}">${icon.html}</div>`;
  };
  class AMarker {
    constructor(p, o) {
      const live = o.interactive !== false;
      this.ll = asLL(p); this.icon = o.icon;
      this.box = document.createElement("div");
      dress(this.box, this.icon);
      if (live && o.title) {
        this.box.setAttribute("role", "button");
        this.box.setAttribute("aria-label", o.title);
        this.box.style.cursor = "pointer";
      }
      this.a = new mk.Annotation(at(p), () => this.box, {
        title: o.title || "", calloutEnabled: false, animates: false, enabled: live,
        displayPriority: 1000,
      });
      if (live) this.box.style.cursor = "pointer";
    }
    addTo(map) { this.map = map; map.pins.set(this.a, this); map.m.addAnnotation(this.a); return this; }
    on(name, fn) { if (name === "click") this.tap = fn; return this; }
    setIcon(i) {
      this.icon = i;
      const c = this.box.style.cursor;
      dress(this.box, i); this.box.style.cursor = c;
      return this;
    }
    getLatLng() { return this.ll; }
    setLatLng(p) { this.ll = asLL(p); this.a.coordinate = at(p); return this; }
  }
  class ALine {
    constructor(pts, o) {
      this.o = new mk.PolylineOverlay(pts.map(at), {
        enabled: false,
        style: new mk.Style({ lineWidth: o.weight, strokeColor: o.color, strokeOpacity: o.opacity,
          lineDash: String(o.dashArray || "").split(" ").filter(Boolean).map(Number) }),
      });
    }
    addTo(map) { map.m.addOverlay(this.o); return this; }
    setLatLngs(pts) { this.o.points = pts.map(at); return this; }
  }
  const none = { addTo() { return this; } };      // Apple brings its own tiles and its own credit
  return {
    isApple: true,
    Browser: { mobile: matchMedia("(pointer:coarse)").matches },
    map: (el, o) => new AMap(el, o),
    marker: (p, o) => new AMarker(p, o || {}),
    polyline: (p, o) => new ALine(p, o || {}),
    divIcon: (o) => o,
    tileLayer: () => none,
    control: { attribution: () => none },
  };
}

/* ── a street name for a position ─────────────────────────────────────────
   One way in for the four places that ask. OpenStreetMap first, on purpose:
   tried side by side on 30 Dec 2026, it knows our areas (Wuse II, Gwarinpa,
   New Haven Layout) where Apple only says "Abuja" or the council area. Apple
   adds the street when OpenStreetMap has none, and answers alone when
   OpenStreetMap does not. */
async function appleAddress(lat, lng) {
  try {
    if (!(await appleReady())) return null;
    const mk = window.mapkit;
    const r = await Promise.race([
      new mk.Geocoder({ language: "en" }).reverseLookup(new mk.Coordinate(lat, lng)),
      new Promise((_, no) => setTimeout(() => no(new Error("slow")), 5000)),
    ]);
    const p = r && r.results && r.results[0];
    if (!p || !p.administrativeArea) return null;
    return { display_name: p.formattedAddress || "", address: {
      house_number: p.subThoroughfare || "", road: p.thoroughfare || "",
      neighbourhood: p.subLocality || (p.dependentLocalities || [])[0] || "",
      city: p.locality || "", state: p.administrativeArea } };
  } catch (e) { return null; }
}
async function addressAt(lat, lng) {
  let j = null, bad = null;
  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&addressdetails=1`,
      { headers: { "Accept-Language": "en" } });
    if (!r.ok) throw new Error("address lookup " + r.status);
    j = await r.json();
  } catch (e) { bad = e; }
  if (j && j.address && j.address.road) return j;
  const a = await appleAddress(lat, lng);
  if (j && j.address) {
    if (a && a.address.road) j.address.road = a.address.road;
    return j;
  }
  if (a) return a;
  if (bad) throw bad;
  return j;
}
