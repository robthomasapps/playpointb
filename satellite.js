// Apple's satellite imagery under the globe: the web's stand-in for PointB/Globe/SatelliteImagery.swift.
//
// In the app the imagery is pictures the globe wears. A browser gets it only as Apple's own flat map (MapKit JS), so
// that map sits under the globe's canvas, shows nothing but imagery (the Satellite type has no roads or names), takes
// no touches of its own, and is put exactly where the globe's own flat projection says, every frame. Paint only: taps
// and scores never read it.
//
// Apple's terms for the map (Developer Program License Agreement, Attachment 6) shape two things here: the Apple Maps
// logo and the Legal link are never covered (the map is padded so they clear the page's own controls, and the touch
// layer leaves them reachable), and no imagery is ever copied out of the map (nothing here reads its pixels).

const TAU = Math.PI * 2;
const SCRIPT = 'https://cdn.apple-mapkit.com/mk/5.x.x/mapkit.core.js';
const TILE = /apple-mapkit\.com\/tile/;   // one of the map's own pictures, by its address

export class Satellite {
  // `host` is an empty element under the globe's canvas, the same size as the globe's container.
  constructor(globe, host, { token, onChange } = {}) {
    this.globe = globe; this.host = host; this.token = token; this.onChange = onChange;
    this.state = 'idle';                 // idle, loading, ready, failed
    this.padding = { top: 0, right: 0, bottom: 0, left: 0 };
    this.map = null; this.last = ''; this.showing = false;
    this.tiles = 0; this.counts = false;  // the map's pictures that have arrived, where the browser will say
    this.held = null; this.turn = 0; this.scouted = ''; this.dimmed = false;
    host.style.visibility = 'hidden';
  }

  // Starts loading Apple's map. Safe to call often; it loads once.
  want() {
    if (this.state !== 'idle' || !this.token) return;
    this.state = 'loading';
    const name = '__pointBMapKit' + Math.random().toString(36).slice(2);
    window[name] = () => {
      delete window[name];
      try { this.begin(); } catch (error) { this.fail(error); }
    };
    const script = document.createElement('script');
    script.src = SCRIPT; script.async = true; script.crossOrigin = 'anonymous';
    script.dataset.callback = name; script.dataset.libraries = 'map'; script.dataset.token = this.token;
    script.onerror = () => this.fail(new Error('Apple’s map did not load'));
    document.head.appendChild(script);
  }

  begin() {
    const mapkit = window.mapkit;
    // A token Apple refuses (the wrong site, or withdrawn) is reported here; the globe then simply stays a globe.
    mapkit.addEventListener('error', (event) => this.fail(new Error('Apple’s map: ' + (event && event.status))));
    const P = this.padding;
    this.map = new mapkit.Map(this.host, {
      mapType: mapkit.Map.MapTypes.Satellite,
      showsCompass: mapkit.FeatureVisibility.Hidden, showsScale: mapkit.FeatureVisibility.Hidden,
      showsZoomControl: false, showsMapTypeControl: false, showsUserLocationControl: false, showsPointsOfInterest: false,
      isRotationEnabled: false, isScrollEnabled: false, isZoomEnabled: false,
      padding: new mapkit.Padding(P.top, P.right, P.bottom, P.left),
    });
    // The browser's own record of what the page has fetched says when the map's pictures arrive. Nothing of the map
    // itself is read. Where a browser keeps no such record, the imagery comes in on the clock as before.
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) if (TILE.test(entry.name)) this.tiles++;
        this.release();
      }).observe({ type: 'resource', buffered: true });
      this.counts = true;
    } catch { this.counts = false; }
    this.state = 'ready';
    this.globe.flatReady = true;
    this.globe.invalidate();
    if (this.onChange) this.onChange(this);
  }

  fail(error) {
    if (this.state === 'failed') return;
    console.warn(String(error && error.message || error));
    this.state = 'failed';
    this.globe.flatReady = false; this.globe.imageryFade = 0;
    this.host.style.visibility = 'hidden';
    this.globe.invalidate();
    if (this.onChange) this.onChange(this);
  }

  // Room kept clear at the map's edges, in points: Apple's logo and Legal link sit inside it, above the page's controls.
  setPadding(padding) {
    this.padding = { ...this.padding, ...padding };
    if (this.map) { const P = this.padding; this.map.padding = new window.mapkit.Padding(P.top, P.right, P.bottom, P.left); this.last = ''; }
  }

  // Where Apple's logo and Legal link are, in the container's points: the touch layer leaves this corner to the map.
  get legalCorner() {
    const P = this.padding, H = this.globe.size.height;
    return { x: P.left, y: H - P.bottom - 34, width: 112, height: 34 };
  }

  // Puts the map where the globe's flat projection is. Called after each drawing of the globe, with its geometry.
  place(g) {
    if (this.state !== 'ready') return;
    // From well before any imagery shows, so the pictures for the place are already there when it does.
    const near = g.flat > 0.3;
    if (near !== this.showing) { this.showing = near; this.host.style.visibility = near ? 'visible' : 'hidden'; }
    if (!near) return;
    const P = this.padding, world = TAU * g.R * g.cos0;      // the whole world's width at this zoom, in points
    let x = (g.lon0 + Math.PI) / TAU - (g.cx - P.left) / world;
    x -= Math.floor(x);
    const y = 0.5 - g.m0 / TAU - (g.cy - P.top) / world;
    const w = (g.W - P.left - P.right) / world, h = (g.H - P.top - P.bottom) / world;
    if (!(w > 0 && h > 0)) return;                           // the page's own controls cover it all, or it is out of sight
    const key = [x, y, w, h].join();
    if (key !== this.last) {
      this.last = key;
      this.map.visibleMapRect = new window.mapkit.MapRect(x, y, w, h);
    }
    if (this.held) this.release();
    else if (!this.fading && this.globe.imageryFade < 1) this.fadeIn(700);
  }

  // Points the map, while it is out of sight, at a place the globe is about to fly in on, and keeps the imagery back
  // until its first pictures for that place have come: a flight from the whole globe would otherwise arrive over the
  // map's empty grid. The second time for a place nothing is kept back, since its pictures are already here.
  scout(lon, lat, zoom) {
    if (this.state !== 'ready' || this.showing) return;
    const P = this.padding, size = this.globe.size, phi = lat * Math.PI / 180;
    const world = TAU * this.globe.baseRadius * zoom * Math.cos(phi);
    const w = (size.width - P.left - P.right) / world, h = (size.height - P.top - P.bottom) / world;
    if (!(w > 0 && h > 0)) return;
    let x = (lon * Math.PI / 180 + Math.PI) / TAU - w / 2;
    x -= Math.floor(x);
    const y = 0.5 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / TAU - h / 2;
    this.map.visibleMapRect = new window.mapkit.MapRect(x, y, w, h);
    this.last = '';
    const key = [lon, lat, zoom].join();
    if (!this.counts || key === this.scouted) return;
    this.scouted = key;
    this.turn++; this.fading = true;
    this.globe.imageryFade = 0;
    this.held = { from: this.tiles, until: performance.now() + 2500 };
    this.globe.invalidate();
  }

  // Lets the imagery in once a few of the pictures asked for have come, or after a wait no flight should outlast.
  release() {
    if (!this.held) return;
    if (this.tiles - this.held.from < 3 && performance.now() < this.held.until) return;
    this.held = null;
    this.fadeIn(80);
  }

  // Takes the imagery away over a moment, leaving the globe's own map: for a flight out, which Apple's map could only
  // follow with its empty grid. `undim` brings it back once the flight is over.
  dim() {
    if (this.state !== 'ready') return;
    this.held = null; this.dimmed = true; this.fading = true;
    const turn = ++this.turn, from = this.globe.imageryFade, start = performance.now(), length = 220;
    const step = () => {
      if (this.state !== 'ready' || turn !== this.turn) return;
      const t = Math.min(1, (performance.now() - start) / length);
      this.globe.imageryFade = from * (1 - t * t * (3 - 2 * t));
      this.globe.invalidate();
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  undim() {
    if (!this.dimmed) return;
    this.dimmed = false;
    if (this.state === 'ready') this.fadeIn(80);
  }

  // The imagery comes in over a moment, a little after the map is put in place, so its first pictures have arrived.
  fadeIn(wait) {
    this.fading = true;
    const turn = ++this.turn;
    const start = performance.now() + wait, length = 350;
    const step = () => {
      if (this.state !== 'ready' || turn !== this.turn) return;
      const t = Math.max(0, Math.min(1, (performance.now() - start) / length));
      this.globe.imageryFade = t * t * (3 - 2 * t);
      this.globe.invalidate();
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}
