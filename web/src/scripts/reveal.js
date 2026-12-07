{
  // Each chip sentence firms up word by word as it scrolls to the middle of its screen: light, faint and blurred while
  // it peeks in below, full weight and opacity once centred. Driven by scroll position, not time. It only paints: where
  // each sentence sits (a screen each, two thirds of one on a phone past the first) is Sentence's style, set before
  // this runs, so nothing here moves the layout.
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const sentences = [...document.querySelectorAll(".chips .sentence")];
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
      // The words' cell, as tall as the room their widest chips keep.
      const box = sentence.parentElement.getBoundingClientRect();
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
      // Whatever sits under the sentence (a copy line, a countdown, links) comes into focus with its last words; a
      // piece hung in the gap under it (Sentence's gap slot) keeps its own.
      for (let el = sentence.parentElement.nextElementSibling; el; el = el.nextElementSibling) {
        if (el.hasAttribute("data-sentence-gap")) continue;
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

  // Positions change once the font has loaded and on resize, so read them again then.
  document.fonts?.ready.then(request);
  addEventListener("resize", request);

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
