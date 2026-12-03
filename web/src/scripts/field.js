{
  // The sky: soft colour fields in the AgentPit blues, each drawn on a canvas at a fraction of the screen's resolution
  // and scaled up by the browser, which is what makes it soft, under a grain. One file for every kind, so the CSP hashes
  // one script. Each field is an element holding a canvas and a [data-grain] layer, its pools in data-config
  // (components/chips/fields.ts):
  // - the curtain (<Page sky>, Page.astro): fixed behind the whole page; each copy of this script draws the element it
  //   sits in, as it always has;
  // - the lit top ([data-sky="top"], <Page sky="top">) and lit boxes ([data-sky-box], the Send card): one copy draws
  //   them all, below.
  const root = document.currentScript.parentElement;
  if (!root.dataset.sky && !root.hasAttribute("data-sky-box")) {
    // A soft colour field behind the whole page: light pools multiplied together on white; at night (the page's paper
    // dark, config.night) the same pools glowing out of that paper as screen light.
    // Smooth noise warps their edges, a slow drift keeps them alive, and scrolling moves them from one place to another.
    // Drawn at a fraction of the screen's resolution and scaled up by the browser, which is what makes it soft.
    // The pools, their colours and paths come from the page (data-config; components/chips/fields.ts).
    const config = JSON.parse(root.dataset.config);
    const canvas = root.querySelector("canvas");
    const grain = root.querySelector("[data-grain]");
    const ctx = canvas.getContext("2d", { alpha: false });
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const SCALE = 0.2;
    const FRAME = 1000 / 30;
    // Day or night, by the paper's own colour (the OS scheme picks it; a sky page follows it): read by painting the
    // body's background, and again whenever the scheme flips.
    let paper = [255, 255, 255];
    let night = false;
    const scheme = () => {
      const swatch = document.createElement("canvas").getContext("2d");
      swatch.canvas.width = swatch.canvas.height = 1;
      swatch.fillStyle = getComputedStyle(document.body).backgroundColor;
      swatch.fillRect(0, 0, 1, 1);
      const [r, g, b] = swatch.getImageData(0, 0, 1, 1).data;
      paper = [r, g, b];
      night = Boolean(config.night) && 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
    };
    scheme();

    // Value noise and two octaves of it, as smooth hills to bend the pools' edges with.
    const hash = (x, y) => {
      let n = (x * 374761393 + y * 668265263) | 0;
      n = Math.imul(n ^ (n >>> 13), 1274126177);
      n ^= n >>> 16;
      return (n >>> 0) / 4294967296;
    };
    const ease = (t) => t * t * (3 - 2 * t);
    const noise = (x, y) => {
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      const fx = ease(x - ix);
      const fy = ease(y - iy);
      const a = hash(ix, iy);
      const b = hash(ix + 1, iy);
      const c = hash(ix, iy + 1);
      const d = hash(ix + 1, iy + 1);
      return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    };
    const fbm = (x, y) => 0.5 * noise(x, y) + 0.25 * noise(x * 2.03 + 17.13, y * 2.03 + 9.71);

    const pick = (stops, u, out) => {
      for (let i = 1; i < stops.length; i++) {
        const [b, cb] = stops[i];
        if (u <= b) {
          const [a, ca] = stops[i - 1];
          const t = (u - a) / (b - a);
          out[0] = ca[0] + (cb[0] - ca[0]) * t;
          out[1] = ca[1] + (cb[1] - ca[1]) * t;
          out[2] = ca[2] + (cb[2] - ca[2]) * t;
          return;
        }
      }
      out[0] = out[1] = out[2] = 255;
    };

    let image = null;
    let w = 0;
    let h = 0;
    // How much colour each column keeps: full along the sides, fading to a faint tint in a calm middle
    // about as wide as the text. Phones keep most of it, since there the text runs edge to edge.
    let keep = new Float32Array(0);
    // Where each canvas column sits across the screen the pools are laid out on (0 to 1), and that screen's width in px.
    let across = new Float32Array(0);
    let span = 0;
    // Fitted to the text column (config.column, a selector): the pools and the calm middle are laid out as on a 1440px
    // screen, whose text column runs 480px either side of the centre, then that column is fitted to this screen's text
    // column and the sides to its margins. So on a smaller window or a phone the colour keeps to the margins and the
    // middle stays white, instead of the side colour growing across the text. Screens 1440px and wider draw as they are.
    const REF = 1440;
    const REF_HALF = 480;
    const REF_READ = 240;
    let fitted = 0;
    let columnEl = null;
    // A phone (below sm) has no margins to fit into: its text runs edge to edge, and the ramp squeezed into 16px read
    // as two thin dark rims. There the curtain hangs as on a screen STRETCH times as wide, cropped to its middle: only
    // the ramp's lighter part shows, broad and soft down the sides and in the top corners, and the calm middle keeps
    // the words on white.
    const PHONE = 640;
    const STRETCH = 3.4;
    let phone = false;
    const layout = (half) => {
      fitted = half;
      phone = Boolean(config.column) && innerWidth < PHONE;
      const fit = config.column && innerWidth < REF;
      span = config.column ? Math.max(innerWidth, REF) : innerWidth;
      // Fitted columns keep the calm middle as it is on the wide screen, phones included; the rest keep more on phones.
      const calm = config.calm ?? 0.25;
      const floor = !config.column && innerWidth < 768 ? Math.max(0.7, calm) : calm;
      const mid = Math.min(span * 0.32, 400);
      // A margin too thin for the whole ramp (a phone's 16px) shows only its lighter inner part, as if the curtain hung
      // just past the edge of the screen, rather than squeezing the navy into a dark rim.
      const margin = Math.max(1, innerWidth / 2 - half);
      const reach = (REF / 2 - REF_HALF) * Math.sqrt(Math.min(1, margin / 120));
      // Inside the column, the reading middle (the 480px note column, or all but the column's outer 24px where it is
      // narrower) keeps the wide screen's white middle, and only the band between it and the column's edge takes the
      // light blue that runs up to the margin. Text never sits on more colour than it does on the wide screen.
      const read = Math.max(1, Math.min(REF_READ, half - 24));
      const place = (dx) => {
        const d = Math.abs(dx);
        if (!fit) return d;
        if (d <= read) return (d * REF_READ) / read;
        if (d <= half) return REF_READ + ((d - read) * (REF_HALF - REF_READ)) / Math.max(1, half - read);
        return REF_HALF + ((d - half) * reach) / margin;
      };
      across = new Float32Array(w);
      keep = new Float32Array(w);
      if (phone) {
        span = innerWidth * STRETCH;
        for (let x = 0; x < w; x++) {
          const dx = ((x + 0.5) / w - 0.5) * innerWidth;
          across[x] = 0.5 + dx / span;
          keep[x] = calm + (1 - calm) * smooth(clamp((Math.abs(dx) / (innerWidth / 2) - 0.25) / 0.75));
        }
        return;
      }
      for (let x = 0; x < w; x++) {
        const dx = (x / w - 0.5) * innerWidth;
        across[x] = 0.5 + (Math.sign(dx) * place(dx)) / span;
        const t = clamp((place(((x + 0.5) / w - 0.5) * innerWidth) - mid * 0.55) / (mid * 0.45 + 320));
        keep[x] = floor + (1 - floor) * smooth(t);
      }
    };
    const size = () => {
      w = Math.max(2, Math.round(innerWidth * SCALE));
      h = Math.max(2, Math.round(innerHeight * SCALE));
      canvas.width = w;
      canvas.height = h;
      image = ctx.createImageData(w, h);
      // A first guess at the text column until the page's own column exists and is measured while drawing.
      const column = columnEl?.getBoundingClientRect().width;
      layout(column ? column / 2 : Math.min(REF_HALF, innerWidth * 0.45));
    };
    const smooth = (t) => t * t * (3 - 2 * t);
    const clamp = (x) => Math.max(0, Math.min(1, x));

    const color = [0, 0, 0];
    let phase = 0;
    const draw = () => {
      if (config.column) {
        columnEl ??= document.querySelector(config.column);
        const half = columnEl ? columnEl.getBoundingClientRect().width / 2 : 0;
        if (half && Math.abs(half - fitted) > 0.5) layout(half);
      }
      const room = document.documentElement.scrollHeight - innerHeight;
      const p = room > 0 ? clamp(scrollY / room) : 0;
      const ratio = w / h;
      // Across the pools' screen, in screen heights: the same as the canvas's own shape unless fitted to a column. A fitted
      // field never counts as narrower than its 1440x900 reference, so on a tall screen (a portrait tablet) the side
      // colour keeps to the margins instead of reaching into the text (without it, a 768 to 1024px portrait screen went
      // darker behind the words than the curtain promises).
      const wide = phone ? span / innerHeight : config.column ? Math.max(span / innerHeight, REF / 900) : ratio;
      const drift = phase * config.drift;
      // Where each pool's centre is now: along its path by scroll, plus a small wobble over time.
      // Pools hug the sides: each path is pulled out towards its nearer edge, so colour gathers left and right
      // and the middle, where the text is, stays calm.
      const pull = config.pull ?? 1;
      const edge = (x) => (x < 0.5 ? x * 0.4 - 0.04 : 1.04 - (1 - x) * 0.4);
      const side = (x) => x + (edge(x) - x) * pull;
      const pools = night ? config.night.pools : config.pools;
      const strength = night ? config.night.strength : config.strength;
      const centres = pools.map((pool, k) => [
        side(pool.from[0] + (pool.to[0] - pool.from[0]) * p) + 0.03 * Math.sin(drift * (0.7 + k * 0.13) + k),
        pool.from[1] + (pool.to[1] - pool.from[1]) * p + 0.03 * Math.cos(drift * (0.5 + k * 0.11) + k * 2),
      ]);
      const data = image.data;
      for (let y = 0; y < h; y++) {
        const ny = y / h;
        for (let x = 0; x < w; x++) {
          const nx = x / w;
          const ax = across[x];
          const warp = (fbm(nx * 2.2 * ratio + drift * 0.12, ny * 2.2 - drift * 0.08) - 0.37) * config.warp;
          const dither = (hash(x, y + 7919) - 0.5) * 0.012;
          let r = night ? paper[0] : 255;
          let g = night ? paper[1] : 255;
          let b = night ? paper[2] : 255;
          pools.forEach((pool, k) => {
            const [cx, cy] = centres[k];
            // Each pool has a mirror twin on the other side at the same height, so left and right match;
            // the noise that softens the edges is not mirrored, so the two sides still differ a little.
            const near = Math.min(Math.abs(ax - cx), Math.abs(ax - (1 - cx)));
            const d = Math.hypot(near * wide, ny - cy) / pool.radius + (k % 2 ? -warp * 0.8 : warp) + dither;
            pick(pool.stops, ease(clamp(d)), color);
            if (night) {
              // Screen: light added to the paper, never darker than it.
              r = 255 - ((255 - r) * (255 - color[0])) / 255;
              g = 255 - ((255 - g) * (255 - color[1])) / 255;
              b = 255 - ((255 - b) * (255 - color[2])) / 255;
            } else {
              r = (r * color[0]) / 255;
              g = (g * color[1]) / 255;
              b = (b * color[2]) / 255;
            }
          });
          const i = (y * w + x) * 4;
          const k = keep[x] * strength;
          if (night) {
            data[i] = paper[0] + (r - paper[0]) * k;
            data[i + 1] = paper[1] + (g - paper[1]) * k;
            data[i + 2] = paper[2] + (b - paper[2]) * k;
          } else {
            data[i] = 255 - (255 - r) * k;
            data[i + 1] = 255 - (255 - g) * k;
            data[i + 2] = 255 - (255 - b) * k;
          }
          data[i + 3] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);
    };

    // Grain as on superlogical.com: a 200px tile of mid-grey noise, values spread 80 either side of grey,
    // shown at 100px so each speck is half a pixel, blended with overlay at 16%.
    const tile = document.createElement("canvas");
    tile.width = tile.height = 200;
    const g = tile.getContext("2d");
    const dots = g.createImageData(200, 200);
    for (let y = 0; y < 200; y++) {
      for (let x = 0; x < 200; x++) {
        const i = (y * 200 + x) * 4;
        const v = 128 + (hash(x + 4096, y + 4096) - 0.5) * 2 * 80;
        dots.data[i] = dots.data[i + 1] = dots.data[i + 2] = v;
        dots.data[i + 3] = 255;
      }
    }
    g.putImageData(dots, 0, 0);
    grain.style.backgroundImage = `url(${tile.toDataURL()})`;

    // Drift at 30 frames a second while the tab is visible and motion is welcome; otherwise redraw only on scroll.
    let last = 0;
    let timer = 0;
    let dirty = true;
    const tick = (now) => {
      timer = 0;
      const moving = !still.matches && !document.hidden;
      if (moving && last) phase += Math.min(now - last, 250) / 1000;
      if (moving || dirty) {
        dirty = false;
        draw();
      }
      last = moving ? now : 0;
      if (moving) timer = setTimeout(() => requestAnimationFrame(tick), FRAME);
    };
    const wake = () => {
      dirty = true;
      if (!timer) timer = requestAnimationFrame(tick);
    };

    size();
    draw();
    root.toggleAttribute("data-ready", true);
    addEventListener("scroll", wake, { passive: true });
    // The text column and the page layout (reveal.js centres each sentence) only exist once the page has loaded and its
    // fonts have settled, so draw again then, even when the field is not drifting.
    document.addEventListener("DOMContentLoaded", wake);
    addEventListener("load", wake);
    document.fonts?.ready.then(wake);
    // Resizing clears the canvas (to black: it is opaque), so draw straight away rather than on the next tick.
    addEventListener("resize", () => {
      size();
      draw();
      wake();
    });
    document.addEventListener("visibilitychange", wake);
    still.addEventListener("change", wake);
    // The scheme flips without a reload: read the paper again and redraw.
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      scheme();
      draw();
      wake();
    });
    wake();
  } else if (!window.agentpitSky) {
    // The lit fields: the page's top ([data-sky="top"], Page's sky="top") and lit boxes ([data-sky-box], the Send card).
    // The top hangs from the top of the page down to the top of the first [data-sky-end] the page shows (the block after
    // its main visual), never more than one screen, and fades to paper over its last 240px (Page's fade). A box fills
    // its positioned parent and lights the element right after it: it draws on that element's fill (a Card's tint), and
    // the text in that element counts as over the field. Pools sit in the field: `at` is [x, y], x across its width and
    // y down from its top (or, with `bottom`, from its foot, so a positive y hangs below it), in units of its width but
    // never less than 720px, as is `radius`, so a phone shows a 720px screen's pools cropped to its width.
    // Each field has a light palette (pools multiplied onto the paper or fill under it, as the curtain does) and a night
    // palette (the same blues glowing out of dark paper as screen light), picked by the paper's own colour, so a page
    // the kit pins dark gets the night one too.
    // The fields keep clear of what is written over them: under each line of text (and each small icon, the logo
    // among them) a field lightens (at night, darkens) only as far as that line's own colour needs for 4.5:1, through
    // any translucent fill it sits on (glass, a tint), against the grain's worst speck, plus 6% for the browser's
    // smoothing, easing back to full colour over REACH px around it. Text on an opaque fill (a Card, a Button) is left
    // alone, except inside the element a box lights, whose fill the box covers.
    // One copy draws every lit field on the page (window.agentpitSky, which also holds the counts and the guarded lines
    // for the kit's probes; a later copy steps aside). Once the document is parsed and its fonts are in, it scans the
    // text, lays out and draws each field once, and fades them in. It lays out again only when a field's size or the
    // top's end moves, the window's width changes, the scheme flips, or a page that loaded scrolled comes back to the top
    // (its header was docked when it was measured). The top drifts while it is on screen and motion is welcome (the
    // page's one drifting field); boxes are drawn once.
    const sky = (window.agentpitSky = { layouts: 0, ms: 0, lines: [], fields: [] });
    const SCALE = 0.2;
    const FRAME = 1000 / 30;
    const REACH = 120;
    const HOLD = 8;
    const RATIO = 4.5 * 1.06;
    const NOISE = 360;
    const WIDE = 720;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const dark = matchMedia("(prefers-color-scheme: dark)");

    // Value noise and two octaves of it (as the curtain's).
    const hash = (x, y) => {
      let n = (x * 374761393 + y * 668265263) | 0;
      n = Math.imul(n ^ (n >>> 13), 1274126177);
      n ^= n >>> 16;
      return (n >>> 0) / 4294967296;
    };
    const ease = (t) => t * t * (3 - 2 * t);
    const clamp = (x) => Math.max(0, Math.min(1, x));
    const noise = (x, y) => {
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      const fx = ease(x - ix);
      const fy = ease(y - iy);
      const a = hash(ix, iy);
      const b = hash(ix + 1, iy);
      const c = hash(ix, iy + 1);
      const d = hash(ix + 1, iy + 1);
      return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    };
    const fbm = (x, y) => 0.5 * noise(x, y) + 0.25 * noise(x * 2.03 + 17.13, y * 2.03 + 9.71);
    const pick = (stops, u, out) => {
      for (let i = 1; i < stops.length; i++) {
        const [b, cb] = stops[i];
        if (u <= b) {
          const [a, ca] = stops[i - 1];
          const t = (u - a) / (b - a);
          out[0] = ca[0] + (cb[0] - ca[0]) * t;
          out[1] = ca[1] + (cb[1] - ca[1]) * t;
          out[2] = ca[2] + (cb[2] - ca[2]) * t;
          return;
        }
      }
      const [, last] = stops[stops.length - 1];
      out[0] = last[0];
      out[1] = last[1];
      out[2] = last[2];
    };

    // Relative luminance (WCAG), from a table of the sRGB curve.
    const lut = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const v = i / 255;
      lut[i] = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    }
    const byte = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
    const lum = (r, g, b) => 0.2126 * lut[byte(r)] + 0.7152 * lut[byte(g)] + 0.0722 * lut[byte(b)];

    // Any CSS colour (oklch, light-dark, color-mix) to sRGB bytes, by painting it.
    const swatch = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    swatch.canvas.width = swatch.canvas.height = 1;
    const seen = new Map();
    const resolve = (css) => {
      let c = seen.get(css);
      if (!c) {
        swatch.clearRect(0, 0, 1, 1);
        swatch.fillStyle = "rgba(0, 0, 0, 0)";
        swatch.fillStyle = css;
        swatch.fillRect(0, 0, 1, 1);
        c = [...swatch.getImageData(0, 0, 1, 1).data];
        seen.set(css, c);
      }
      return c;
    };
    const fill = (el) => resolve(getComputedStyle(el).backgroundColor);

    let paper = [255, 255, 255];
    let night = false;

    // What a line of text needs behind it (an icon needs 3:1, k = 3 / 4.5): at least this luminance in light, at most
    // this at night. Text on a translucent fill (glass, a Badge's wash or tint) sees that fill over the field, so the
    // bound is solved through it as the browser blends it, on the sRGB-encoded values (as for a grey; the margin covers
    // colour): at alpha a, fill luminance f, enc(Y) = a·enc(f) + (1 − a)·enc(field). A night field never goes darker
    // than what it is drawn on (floor).
    const enc = (y) => (y <= 0.0031308 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - 0.055);
    const dec = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const need = (t, a, f, floor, k = 1) => {
      const y = clamp(night ? (t + 0.05) / (RATIO * k) - 0.05 : RATIO * k * (t + 0.05) - 0.05);
      const field = dec(clamp((enc(y) - a * enc(f)) / (1 - a)));
      return night ? Math.max(floor, field) : field;
    };
    // The brightest a night palette can paint over its base (its pools' brightest stops, screened, at its strength).
    const peak = (pal, base) => {
      let ar = 0;
      let ag = 0;
      let ab = 0;
      for (const pool of pal.pools) {
        const top = [0, 1, 2].map((i) => Math.max(...pool.stops.map(([, c]) => c[i])) / 255);
        ar = 1 - (1 - ar) * (1 - top[0]);
        ag = 1 - (1 - ag) * (1 - top[1]);
        ab = 1 - (1 - ab) * (1 - top[2]);
      }
      const s = pal.strength;
      return lum(base[0] + (255 - base[0]) * ar * s, base[1] + (255 - base[1]) * ag * s, base[2] + (255 - base[2]) * ab * s);
    };
    // A night ceiling around a line: the line's need (v) at k = 1, easing out to the palette's own peak at k = 0, in
    // perceptual lightness (the cube root of luminance), so the colour comes back evenly rather than all at once.
    const ceiling = (v, k, top) => {
      const a = Math.cbrt(v);
      const b = Math.cbrt(Math.max(v, top));
      const m = a + (b - a) * (1 - k);
      return m * m * m;
    };
    // The header's band and capsule are clear at rest, over the top, and fill (glass, or paper over a sticky bar) only
    // once the page scrolls: their own fill never counts, so a page that loads scrolled still guards the header as it
    // will rest over the colour.
    const docks = (e) => e.hasAttribute("data-page-bar") || e.hasAttribute("data-page-capsule");
    // The nearest translucent fill between a line and the field: its alpha (0 to 1) and luminance. A chip's label sits
    // on its pill, a sibling.
    const tint = (el) => {
      const pill = el.closest(".token")?.querySelector(":scope > [data-pill]");
      for (let e = pill ?? el; e && e !== document.body; e = e.parentElement) {
        if (e.previousElementSibling?.hasAttribute("data-sky-box")) break;
        if (docks(e)) continue;
        const c = fill(e);
        if (c[3] > 0 && c[3] < 255) return [Math.min(0.9, c[3] / 255), lum(c[0], c[1], c[2])];
      }
      return [0, 0];
    };
    // Whether something sits on an opaque fill, so no field shows behind it: walking out from it, an opaque background
    // before the element a box lights (whose fill the box covers). Kept for one layout (a scheme flip changes fills).
    let opaque = new WeakMap();
    const covered = (el) => {
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        if (e.previousElementSibling?.hasAttribute("data-sky-box")) return false;
        if (docks(e)) continue;
        let o = opaque.get(e);
        if (o === undefined) {
          o = fill(e)[3] === 255;
          opaque.set(e, o);
        }
        if (o) return true;
      }
      return false;
    };

    // Every line of text, and every small icon, over a field and not on an opaque fill, in page coordinates (the fixed
    // header's where it rests, at the top of the page). Only what lies over a field counts, so the walk leaves out any
    // block well clear of every field (more than the reach a line clears around it).
    const SKIP = "script, style, [data-sky], [data-sky-box], dialog, [popover], .sr-only, [data-art]";
    const PAD = HOLD + REACH;
    let lines = [];
    const scan = (areas) => {
      const out = [];
      const over = (b, pad) => areas.some((r) => b.x < r.x + r.w + pad && b.x + b.w > r.x - pad && b.y < r.y + r.h + pad && b.y + b.h > r.y - pad);
      const box = (r, el) => ({ x: r.left + scrollX, y: r.top + (el.closest("[data-page-bar]") ? 0 : scrollY), w: r.width, h: r.height });
      // An icon is kept at 3:1, and only one that reaches it on paper: a gold crown never could, and clearing for it
      // would only whiten the colour around it.
      const add = (el, rects, icon = false) => {
        const boxes = [...rects].map((r) => box(r, el)).filter((b) => b.w > 1 && b.h > 1 && over(b, 0));
        if (!boxes.length) return;
        const cs = getComputedStyle(el);
        if (cs.visibility !== "visible") return;
        const c = resolve(cs.color);
        if (c[3] < 128 || covered(el)) return;
        const [a, f] = tint(el);
        const t = lum(c[0], c[1], c[2]);
        const p = lum(...paper);
        if (icon && (Math.max(t, p) + 0.05) / (Math.min(t, p) + 0.05) < 3) return;
        for (const b of boxes) out.push({ ...b, t, a, f, k: icon ? 3 / 4.5 : 1 });
      };
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => {
          if (n.nodeType === Node.TEXT_NODE) return /\S/.test(n.data) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
          if (n.matches(SKIP)) return NodeFilter.FILTER_REJECT;
          const r = n.getBoundingClientRect();
          if (r.width && r.height && !over(box(r, n), PAD)) return NodeFilter.FILTER_REJECT;
          if (n.localName !== "svg") return NodeFilter.FILTER_SKIP;
          if (r.height <= 48) add(n, [r], true);
          return NodeFilter.FILTER_REJECT;
        },
      });
      const range = document.createRange();
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        range.selectNodeContents(n);
        add(n.parentElement, range.getClientRects());
      }
      return out;
    };

    // Grain as on the curtain: a 200px tile of mid-grey noise, shown at 100px and blended with overlay at 16% (Page).
    const tile = document.createElement("canvas");
    tile.width = tile.height = 200;
    const tg = tile.getContext("2d");
    const dots = tg.createImageData(200, 200);
    for (let y = 0; y < 200; y++) {
      for (let x = 0; x < 200; x++) {
        const i = (y * 200 + x) * 4;
        const v = 128 + (hash(x + 4096, y + 4096) - 0.5) * 2 * 80;
        dots.data[i] = dots.data[i + 1] = dots.data[i + 2] = v;
        dots.data[i + 3] = 255;
      }
    }
    tg.putImageData(dots, 0, 0);
    const grain = `url(${tile.toDataURL()})`;

    // The grain darkens a pixel at its darkest speck and lightens it at its lightest, most in the mid-tones, so a bound
    // is checked against the speck that works against it.
    const SPECK = [(128 - 80) / 255, (128 + 80) / 255];
    const speck = (v, s) => {
      const b = v / 255;
      const o = b < 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s);
      return 255 * (b + 0.16 * (o - b));
    };
    // Pull a colour towards the field's base just far enough to meet a luminance bound (lo: at least, hi: at most).
    const fit = (c, lo, hi, base) => {
      const ok = (r, g, b) =>
        (lo <= 0 || lum(speck(r, SPECK[0]), speck(g, SPECK[0]), speck(b, SPECK[0])) >= lo) && (hi >= 1 || lum(speck(r, SPECK[1]), speck(g, SPECK[1]), speck(b, SPECK[1])) <= hi);
      if (ok(c[0], c[1], c[2])) return;
      let a = 0;
      let b = 1;
      for (let k = 0; k < 8; k++) {
        const s = (a + b) / 2;
        if (ok(c[0] + (base[0] - c[0]) * s, c[1] + (base[1] - c[1]) * s, c[2] + (base[2] - c[2]) * s)) b = s;
        else a = s;
      }
      c[0] += (base[0] - c[0]) * b;
      c[1] += (base[1] - c[1]) * b;
      c[2] += (base[2] - c[2]) * b;
    };

    // The bounds each canvas pixel keeps for the lines over it.
    const bound = (f) => {
      const { w, h, W, H, x0, y0 } = f;
      f.lo = new Float32Array(w * h);
      f.hi = new Float32Array(w * h).fill(1);
      const sx = W / w;
      const sy = H / h;
      const pad = HOLD + REACH;
      const floor = lum(...f.base);
      const top = night ? peak(f.config.night, f.base) : 1;
      for (const l of lines) {
        if (l.x + l.w <= x0 || l.x >= x0 + W || l.y + l.h <= y0 || l.y >= y0 + H) continue;
        const v = need(l.t, l.a, l.f, floor, l.k);
        const ax = Math.max(0, Math.floor((l.x - x0 - pad) / sx));
        const bx = Math.min(w - 1, Math.ceil((l.x + l.w - x0 + pad) / sx));
        const ay = Math.max(0, Math.floor((l.y - y0 - pad) / sy));
        const by = Math.min(h - 1, Math.ceil((l.y + l.h - y0 + pad) / sy));
        for (let y = ay; y <= by; y++) {
          const py = y0 + (y + 0.5) * sy;
          const dy = Math.max(0, l.y - py, py - (l.y + l.h));
          for (let x = ax; x <= bx; x++) {
            const px = x0 + (x + 0.5) * sx;
            const dx = Math.max(0, l.x - px, px - (l.x + l.w));
            const k = 1 - ease(clamp((Math.hypot(dx, dy) - HOLD) / REACH));
            if (k <= 0) continue;
            const i = y * w + x;
            if (night) f.hi[i] = Math.min(f.hi[i], ceiling(v, k, top));
            else f.lo[i] = Math.max(f.lo[i], v * k);
          }
        }
      }
    };

    let fields = [];
    // Where the top ends: the top of the first [data-sky-end] with a box, never more than a screen down. The screen is
    // measured when the width is (a phone's address bar coming and going is not a new screen).
    let tall = innerHeight;
    const end = () => {
      const mark = [...document.querySelectorAll("[data-sky-end]")].find((e) => e.getClientRects().length);
      const at = mark ? mark.getBoundingClientRect().top + scrollY : tall;
      return Math.round(Math.max(0, Math.min(at, tall)));
    };
    // What a layout depends on: the top's width and end, each box's size, the paper.
    const shape = () => fields.map((f) => (f.top ? `${f.el.offsetWidth}:${end()}` : `${f.el.offsetWidth}:${f.el.offsetHeight}`)).join() + fill(document.body).join();
    let laid = "";
    // Laid out while scrolled, the header was docked: its lines are placed again once the page is back at the top.
    let docked = false;
    const layout = () => {
      const t0 = performance.now();
      sky.layouts += 1;
      opaque = new WeakMap();
      docked = scrollY > 0;
      const c = fill(document.body);
      paper = [c[0], c[1], c[2]];
      night = lum(...paper) < 0.2;
      for (const f of fields) {
        if (!f.top) continue;
        const at = end();
        f.el.style.height = `${at}px`;
        document.documentElement.style.setProperty("--sky-end", `${at}px`);
      }
      const areas = fields.map((f) => {
        const r = f.el.getBoundingClientRect();
        f.W = r.width;
        f.H = r.height;
        f.x0 = r.left + scrollX;
        f.y0 = r.top + scrollY;
        return { x: f.x0, y: f.y0, w: f.W, h: f.H };
      });
      lines = scan(areas);
      sky.lines = lines;
      for (const f of fields) {
        const lit = f.top ? null : f.el.nextElementSibling;
        const under = lit ? fill(lit) : paper;
        f.base = under[3] === 255 ? [under[0], under[1], under[2]] : paper;
        f.w = Math.max(2, Math.round(f.W * SCALE));
        f.h = Math.max(2, Math.round(f.H * SCALE));
        f.canvas.width = f.w;
        f.canvas.height = f.h;
        f.image = f.ctx.createImageData(f.w, f.h);
        bound(f);
      }
      laid = shape();
      sky.ms = performance.now() - t0;
    };

    const color = [0, 0, 0];
    const px = [0, 0, 0];
    const draw = (f) => {
      const t0 = performance.now();
      const { w, h, W, H, base } = f;
      const pal = night ? f.config.night : f.config.light;
      const R = Math.max(W, WIDE);
      const d0 = f.phase * pal.drift;
      const cx = pal.pools.map((p, k) => p.at[0] * W + 0.03 * R * Math.sin(d0 * (0.7 + k * 0.13) + k));
      const cy = pal.pools.map((p, k) => (p.bottom ? H : 0) + (p.at[1] + 0.03 * Math.cos(d0 * (0.5 + k * 0.11) + k * 2)) * R);
      const data = f.image.data;
      const s = pal.strength;
      for (let y = 0; y < h; y++) {
        const qy = ((y + 0.5) / h) * H;
        for (let x = 0; x < w; x++) {
          const qx = ((x + 0.5) / w) * W;
          // One pixel: the pools multiplied onto the base (light) or added onto it as screen light (night).
          const warp = (fbm(qx / NOISE + d0 * 0.12, qy / NOISE - d0 * 0.08) - 0.37) * pal.warp;
          const dither = (hash(x, y + 7919) - 0.5) * 0.012;
          let r = 1;
          let g = 1;
          let b = 1;
          for (let k = 0; k < pal.pools.length; k++) {
            const pool = pal.pools[k];
            const d = Math.hypot(qx - cx[k], qy - cy[k]) / (pool.radius * R) + (k % 2 ? -warp * 0.8 : warp) + dither;
            pick(pool.stops, ease(clamp(d)), color);
            if (night) {
              r *= 1 - color[0] / 255;
              g *= 1 - color[1] / 255;
              b *= 1 - color[2] / 255;
            } else {
              r *= color[0] / 255;
              g *= color[1] / 255;
              b *= color[2] / 255;
            }
          }
          if (night) {
            px[0] = base[0] + (255 - base[0]) * (1 - r) * s;
            px[1] = base[1] + (255 - base[1]) * (1 - g) * s;
            px[2] = base[2] + (255 - base[2]) * (1 - b) * s;
          } else {
            px[0] = base[0] * (1 - (1 - r) * s);
            px[1] = base[1] * (1 - (1 - g) * s);
            px[2] = base[2] * (1 - (1 - b) * s);
          }
          const i = y * w + x;
          if (f.lo[i] > 0 || f.hi[i] < 1) fit(px, f.lo[i], f.hi[i], base);
          const j = i * 4;
          data[j] = px[0];
          data[j + 1] = px[1];
          data[j + 2] = px[2];
          data[j + 3] = 255;
        }
      }
      f.ctx.putImageData(f.image, 0, 0);
      f.draws += 1;
      f.ms += performance.now() - t0;
      f.el.toggleAttribute("data-ready", true);
    };

    // Drift at 30 frames a second, the one drifting field only, while it is on screen, the tab is visible and motion is
    // welcome; every other draw follows a layout.
    let last = 0;
    let timer = 0;
    let drifting = null;
    const tick = (now) => {
      timer = 0;
      const moving = drifting && drifting.visible && !motion.matches && !document.hidden;
      if (moving) {
        if (last) drifting.phase += Math.min(now - last, 250) / 1000;
        draw(drifting);
      }
      last = moving ? now : 0;
      if (moving) timer = setTimeout(() => requestAnimationFrame(tick), FRAME);
    };
    const wake = () => {
      if (!timer) timer = requestAnimationFrame(tick);
    };
    // Sizing a canvas clears it (to black: it is opaque), so a layout draws every field straight away.
    const relayout = () => {
      layout();
      for (const f of fields) draw(f);
      wake();
    };
    // Only a real change lays out again: the observers' first calls, and a scroll or a phone's address bar, do not.
    let width = innerWidth;
    const check = () => {
      if (!fields.length) return;
      if (innerWidth !== width) {
        width = innerWidth;
        tall = innerHeight;
        relayout();
      } else if (shape() !== laid) relayout();
    };

    const begin = () => {
      fields = [...document.querySelectorAll('[data-sky="top"], [data-sky-box]')].map((el) => {
        const canvas = el.querySelector("canvas");
        el.querySelector("[data-grain]").style.backgroundImage = grain;
        return { el, top: el.dataset.sky === "top", config: JSON.parse(el.dataset.config), canvas, ctx: canvas.getContext("2d", { alpha: false }), visible: true, phase: 0, draws: 0, ms: 0 };
      });
      sky.fields = fields;
      if (!fields.length) return;
      drifting = fields.find((f) => f.el.hasAttribute("data-drift")) ?? null;
      width = innerWidth;
      tall = innerHeight;
      relayout();
      if (drifting)
        new IntersectionObserver(([e]) => {
          drifting.visible = e.isIntersecting;
          wake();
        }).observe(drifting.el);
      new ResizeObserver(check).observe(document.body);
      for (const f of fields) if (!f.top) new ResizeObserver(check).observe(f.el);
      addEventListener("resize", check);
      addEventListener("load", check);
      if (fields.some((f) => f.top))
        addEventListener(
          "scroll",
          () => {
            if (docked && scrollY <= 0) relayout();
          },
          { passive: true },
        );
      dark.addEventListener("change", relayout);
      motion.addEventListener("change", wake);
      document.addEventListener("visibilitychange", wake);
    };
    const parsed = document.readyState === "loading" ? new Promise((done) => document.addEventListener("DOMContentLoaded", done, { once: true })) : Promise.resolve();
    Promise.all([parsed, document.fonts?.ready]).then(() => requestAnimationFrame(begin));
  }
}
