{
  // Each chip sentence gets a screen of its own (two thirds of one on a phone, past the first) and firms up word by word as it scrolls to the middle:
  // light, faint and blurred while it peeks in below, full weight and opacity once centred. Driven by scroll position, not time.
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const sentences = [...document.querySelectorAll(".chips .sentence")];
  const sections = sentences.map((sentence) => sentence.closest("section"));
  // How much of the next sentence's first line shows at the bottom of the screen.
  const PEEK = 1.5;
  // Measured in the peeking sentence's own lines, since sentences can differ in size.
  const peek = (sentence) => parseFloat(getComputedStyle(sentence).lineHeight) * PEEK;
  // How many words fade in together, so the change rolls along the sentence rather than stepping.
  const SPREAD = 3;

  // Wrap every plain word in its own element; chips stay whole and count as one word each.
  const split = (sentence) => {
    const walker = document.createTreeWalker(sentence, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => (node.parentElement.closest(".token") || !node.textContent.trim() ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const parts = node.textContent.split(/(\s+)/);
      node.replaceWith(
        ...parts.map((part) => {
          if (!part || /^\s+$/.test(part)) return part;
          const word = document.createElement("span");
          word.className = "w";
          word.dataset.w = part;
          const ink = document.createElement("span");
          ink.textContent = part;
          word.append(ink);
          return word;
        }),
      );
    }
    return [...sentence.querySelectorAll(".w, .token")].filter((el) => !el.parentElement.closest(".token"));
  };

  const smooth = (x) => x * x * (3 - 2 * x);
  const clamp = (x) => Math.max(0, Math.min(1, x));

  const items = new Map();
  let queued = false;
  const update = () => {
    queued = false;
    if (!items.size) return;
    const vh = innerHeight;
    for (const sentence of sentences) {
      const box = sentence.getBoundingClientRect();
      const low = vh - peek(sentence);
      // 0 while the sentence only peeks in at the bottom, 1 once it reaches the middle of the screen. The first is the
      // page's head, on screen from the start: always set, even where the tickets' room keeps it below the middle.
      const middle = (vh - box.height) / 2;
      const p = sentence === sentences[0] ? 1 : clamp((low - box.top) / (low - middle));
      const list = items.get(sentence);
      const steps = list.length + SPREAD;
      let last = "1.000";
      list.forEach((el, i) => {
        const t = smooth(clamp((p * steps - i) / SPREAD)).toFixed(3);
        if (el.style.getPropertyValue("--t") !== t) el.style.setProperty("--t", t);
        // Fully sharp, it drops the blur filter altogether (Sentence's styles), so a glass chip sees the sky behind it.
        el.toggleAttribute("data-sharp", t === "1.000");
        last = t;
      });
      // Whatever sits under the sentence (a copy line, a countdown, links) comes into focus with its last words.
      for (let el = sentence.nextElementSibling; el; el = el.nextElementSibling) {
        if (el.style.getPropertyValue("--t") !== last) el.style.setProperty("--t", last);
        el.toggleAttribute("data-sharp", last === "1.000");
      }
    }
  };
  const request = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(update);
    }
  };

  // A rotating chip must never push a line onto a second row. Try every chip at its widest label: if a line
  // would wrap, step the sentence's size down until it fits, then reserve that worst-case height so nothing
  // below moves when the chips change (on phones, where lines wrap freely, the reserved height does the work).
  const fit = () => {
    for (const sentence of sentences) {
      sentence.style.fontSize = "";
      sentence.style.minHeight = "";
      const chips = [...sentence.querySelectorAll("[data-labels]")];
      const sizers = chips.map((chip) => chip.querySelector(".sizer"));
      const saved = sizers.map((sizer) => sizer.textContent);
      // Each chip's shortest and widest label, by measured width.
      const ends = chips.map((chip, i) => {
        const sized = JSON.parse(chip.dataset.labels).map((label) => {
          sizers[i].textContent = label;
          return [sizers[i].getBoundingClientRect().width, label];
        });
        sized.sort((x, y) => x[0] - y[0]);
        return [sized[0][1], sized.at(-1)[1]];
      });
      const show = (end) => sizers.forEach((sizer, i) => (sizer.textContent = ends[i][end]));
      const lines = [...sentence.querySelectorAll(":scope > .line")].filter((line) => getComputedStyle(line).display === "block");
      const rows = (line) => Math.round(line.getBoundingClientRect().height / parseFloat(getComputedStyle(sentence).lineHeight));
      // A line that is two rows even with its shortest labels is a deliberate break and is left as it is.
      show(0);
      const least = lines.map(rows);
      show(1);
      const base = parseFloat(getComputedStyle(sentence).fontSize);
      let scale = 1;
      while (scale > 0.8 && lines.some((line, k) => rows(line) > least[k])) {
        scale -= 0.03;
        sentence.style.fontSize = `${base * scale}px`;
      }
      sentence.style.minHeight = `${sentence.getBoundingClientRect().height}px`;
      sizers.forEach((sizer, i) => (sizer.textContent = saved[i]));
    }
  };

  // What shares a sentence's screen: whatever stands between its section and the next sentence's (the landing's band of
  // tickets under the first, its Send card after the last).
  const shared = (section) => {
    let h = 0;
    for (let el = section.nextElementSibling; el && !sections.includes(el); el = el.nextElementSibling)
      if (!/^(?:absolute|fixed)$/.test(getComputedStyle(el).position)) h += el.offsetHeight; // a layer over the page takes no room
    return h;
  };

  // The first screen's tickets (TicketScatter). Where they lie above and below the words (below lg, its --bands), the
  // words leave them their room (data-room-top, down from the page's top, and data-room-bottom, under the words) and
  // tell them where they end (--foot), so on a short screen the words move down rather than under a ticket.
  const scatter = document.querySelector("[data-scatter]");

  // One sentence per screen: each can sit in the middle with only the top of the next one's first line showing below.
  const layout = () => {
    fit();
    const vh = innerHeight;
    const bands = scatter && getComputedStyle(scatter).getPropertyValue("--bands").trim() === "1";
    const roomTop = bands ? Number(scatter.dataset.roomTop) || 0 : 0;
    const roomBottom = bands ? Number(scatter.dataset.roomBottom) || 0 : 0;
    sections.forEach((section, i) => {
      // The whole block is centred: the sentence plus anything under it (a copy line, a note, a countdown), and on the
      // first screen whatever shares it. A sentence with something after it ends where its words do.
      const h = sentences[i].parentElement.offsetHeight;
      const extra = shared(section);
      const top = i === 0 ? Math.max(76, (vh - h - extra) / 2, roomTop) : 0;
      const next = sentences[i + 1];
      // The last of several ends 64px under its words, the footer's fade taking over; a lone sentence (the 404) keeps
      // the room to sit in the middle of its screen.
      // On a phone (below sm) the screen is tall and the words short, so a screen each spread them far apart: past the
      // first (whose screen the tickets share) each takes two thirds of one, the next sentence closer under it.
      const room = i > 0 && innerWidth < 640 ? vh * 0.66 : vh;
      let bottom = extra ? 0 : next ? Math.max(48, room / 2 - h / 2 - peek(next)) : i > 0 ? 64 : Math.max(112, (vh - h) / 2);
      if (i === 0 && !extra) bottom = Math.max(bottom, roomBottom);
      // Tickets hung in the gap after it (TicketDrift, one or more in a row) get the room they ask for (data-room, the
      // whole gap, since the next sentence opens with none) and are told the gap, to place themselves in it; until
      // then they stay hidden.
      const marks = [];
      for (let m = section.nextElementSibling; m?.hasAttribute("data-drift-mark"); m = m.nextElementSibling) marks.push(m);
      for (const m of marks) bottom = Math.max(bottom, Number(m.dataset.room) || 0);
      for (const m of marks) {
        m.style.setProperty("--above", `${bottom}px`);
        m.toggleAttribute("data-placed", true);
      }
      section.style.paddingTop = `${top}px`;
      section.style.paddingBottom = `${bottom}px`;
      if (i === 0 && scatter) scatter.style.setProperty("--foot", `${top + h}px`);
    });
  };
  layout();
  // Sentence heights depend on the font, so measure again once it has loaded.
  document.fonts?.ready.then(() => {
    layout();
    request();
  });
  addEventListener("resize", () => {
    layout();
    request();
  });

  const start = () => {
    if (still.matches) return;
    for (const sentence of sentences) items.set(sentence, split(sentence));
    document.documentElement.toggleAttribute("data-reveal", true);
    update();
    addEventListener("scroll", request, { passive: true });
  };
  start();
  // Turning reduced motion on mid-visit shows everything at once.
  still.addEventListener("change", () => {
    if (!still.matches) return;
    removeEventListener("scroll", request);
    document.documentElement.toggleAttribute("data-reveal", false);
  });
}
