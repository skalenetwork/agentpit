{
  const root = document.currentScript.parentElement;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  // Long enough to read a sentence once before anything changes, then to read each new word in context.
  const FIRST = 2500;
  const EVERY = 3000;
  const LETTERS = 200;
  const SNAP = "cubic-bezier(0.19, 1, 0.22, 1)";
  const POP = "cubic-bezier(0.16, 0.55, 0.3, 1)";

  // A spring given as a visual duration and a bounce, sampled into a CSS linear() easing.
  const spring = (visual, bounce) => {
    const k = (2 * Math.PI / (1.2 * visual)) ** 2;
    const w0 = Math.sqrt(k);
    const zeta = (2 * Math.min(1, Math.max(0.05, 1 - bounce)) * w0) / (2 * w0);
    const wd = w0 * Math.sqrt(Math.max(1e-6, 1 - zeta * zeta));
    const x = (t) => 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t));
    let end = 0;
    for (let t = 0; t < 3; t += 0.001) if (Math.abs(x(t) - 1) > 0.001) end = t;
    const steps = 48;
    const points = Array.from({ length: steps + 1 }, (_, i) => x((end * i) / steps).toFixed(4));
    points[steps] = "1";
    return { easing: `linear(${points.join(", ")})`, duration: Math.round(end * 1000) };
  };
  const WIDTH = spring(0.24, 0.2);
  const SETTLE = spring(0.18, 0.47);
  const SHRINK = spring(0.2, 0.2);
  const LAND = spring(0.32, 0.3);
  // How long the ticket in front takes to turn edge-on.
  const EDGE = 160;

  // Letters are keyed by character and occurrence, so the ones two words share slide to their new place.
  const keyed = (label) => {
    const seen = {};
    return [...label].map((ch) => {
      seen[ch] = (seen[ch] ?? 0) + 1;
      return { ch, id: seen[ch] > 1 ? `${ch}-${seen[ch]}` : ch };
    });
  };
  const letter = ({ ch, id }) => {
    const span = document.createElement("span");
    span.dataset.id = id;
    span.textContent = ch === " " ? " " : ch;
    return span;
  };

  // The sentence's hidden copy (Sentence's data-ghost) only keeps room for the chips: it never moves.
  const all = [...root.querySelectorAll("[data-token], [data-copy]")].filter((el) => !el.closest("[data-ghost]")).map((el) => {
    const text = el.querySelector(".text");
    text.replaceChildren(...keyed(text.textContent).map(letter));
    return { el, text, sizer: el.querySelector(".sizer"), layers: [...el.querySelectorAll(".layer")], labels: JSON.parse(el.dataset.labels), at: 0 };
  });
  // Rotating chips change on their own; copy chips change only to confirm a copy.
  const chips = all.filter((chip) => !("copy" in chip.el.dataset));
  const copiers = all.filter((chip) => "copy" in chip.el.dataset);

  // The shift of the nearest kept letter before `i` in `order`, so letters coming and going travel with their neighbours.
  const nearest = (order, i, shift) => {
    for (let j = i - 1; j >= 0; j--) if (shift.has(order[j])) return shift.get(order[j]);
    for (let j = i + 1; j < order.length; j++) if (shift.has(order[j])) return shift.get(order[j]);
    return 0;
  };

  const morph = (box, label, smooth) => {
    // Whatever an interrupted change left on its way out goes now.
    for (const s of box.querySelectorAll("[data-out]")) s.remove();
    const old = [...box.querySelectorAll("[data-id]")];
    const from = new Map(old.map((s) => [s, s.offsetLeft]));
    const spare = new Map(old.map((s) => [s.dataset.id, s]));
    const fresh = new Set();
    const next = keyed(label).map((k) => {
      const kept = spare.get(k.id);
      if (kept) {
        spare.delete(k.id);
        return kept;
      }
      const made = letter(k);
      fresh.add(made);
      return made;
    });
    const leaving = [...spare.values()];
    for (const s of leaving) {
      s.dataset.out = "";
      s.style.position = "absolute";
      s.style.left = `${from.get(s)}px`;
    }
    box.replaceChildren(...next, ...leaving);
    if (!smooth) {
      for (const s of leaving) s.remove();
      return;
    }
    // How far each kept letter travels from its old place to its new one.
    const shift = new Map(next.filter((s) => !fresh.has(s)).map((s) => [s, s.offsetLeft - from.get(s)]));
    next.forEach((s, i) => {
      if (fresh.has(s)) {
        const back = -nearest(next, i, shift);
        s.animate([{ transform: `translateX(${back}px) scale(0.95)` }, { transform: "none" }], { duration: LETTERS, easing: SNAP });
        s.animate([{ opacity: 0 }, { opacity: 1 }], { duration: LETTERS / 2, delay: LETTERS / 4, fill: "backwards" });
      } else if (shift.get(s)) {
        s.animate([{ transform: `translateX(${-shift.get(s)}px)` }, { transform: "none" }], { duration: LETTERS, easing: SNAP });
      }
    });
    leaving.forEach((s) => {
      const along = nearest(old, old.indexOf(s), shift);
      s.animate([{ transform: "none" }, { transform: `translateX(${along}px) scale(0.95)` }], { duration: LETTERS, easing: SNAP, fill: "forwards" });
      s.animate([{ opacity: 1 }, { opacity: 0 }], { duration: LETTERS / 4, fill: "forwards" });
      setTimeout(() => s.remove(), LETTERS + 50);
    });
  };

  const tilt = (layer) => parseFloat(getComputedStyle(layer).getPropertyValue("--tilt")) || 0;

  // The new sticker swings in from the far side, overshoots past its tilt and size, then settles on a spring.
  // The old one springs down to half size, turning a little further, and fades.
  const swap = (chip, a, b, smooth) => {
    const out = chip.layers[a];
    const into = chip.layers[b];
    // Only the leaving and the arriving sticker may show; anything an interrupted change left is put away.
    for (const layer of chip.layers) {
      if (layer === out || layer === into) continue;
      for (const anim of layer.getAnimations()) anim.cancel();
      layer.hidden = true;
    }
    clearTimeout(chip.hide);
    into.hidden = false;
    if (!smooth) {
      out.hidden = true;
      return;
    }
    const r0 = tilt(out);
    const g0 = Math.sign(r0) || 1;
    out.animate([{ scale: 1 }, { scale: 0.5 }], { ...SHRINK, fill: "forwards" });
    out.animate([{ rotate: `${r0}deg` }, { rotate: `${r0 + 5 * g0}deg` }], { duration: 200, fill: "forwards" });
    out.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-out", fill: "forwards" });
    chip.hide = setTimeout(() => {
      if (chip.layers[chip.at] === out) return;
      for (const anim of out.getAnimations()) anim.cancel();
      out.hidden = true;
    }, Math.max(200, SHRINK.duration) + 50);

    const r1 = tilt(into);
    const g1 = Math.sign(r1) || 1;
    for (const anim of into.getAnimations()) anim.cancel();
    into.animate(
      [
        { scale: 0.4, rotate: `${r1 - 16 * g1}deg`, easing: POP },
        { scale: 1.2, rotate: `${r1 + 5 * g1}deg`, offset: 2 / 3, easing: SETTLE.easing },
        { scale: 1, rotate: `${r1}deg` },
      ],
      { duration: 600 },
    );
    into.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: "ease-out" });
  };

  const advance = (chip) => {
    const smooth = !still.matches;
    const a = chip.at;
    chip.at = (a + 1) % chip.labels.length;
    const label = chip.labels[chip.at];
    const w0 = chip.el.getBoundingClientRect().width;
    chip.sizer.dataset.room = label;
    morph(chip.text, label, smooth);
    swap(chip, a, chip.at, smooth);
    if (!("copy" in chip.el.dataset)) chip.el.setAttribute("aria-label", `${label}. Show ${chip.labels[(chip.at + 1) % chip.labels.length]}`);
    if (smooth) {
      const w1 = chip.el.getBoundingClientRect().width;
      chip.el.animate([{ width: `${w0}px` }, { width: `${w1}px` }], WIDTH);
    }
  };

  // Chips that share a data-group change together, as one unit (a trade's agent, outcome and price),
  // a beat apart from left to right. Every other chip is a unit of its own.
  const units = [];
  const unitOf = new Map();
  for (const chip of chips) {
    const name = chip.el.dataset.group;
    let unit = name ? units.find((u) => u.name === name) : undefined;
    if (!unit) {
      unit = { name, chips: [] };
      units.push(unit);
    }
    unit.chips.push(chip);
    unitOf.set(chip, unit);
  }
  // A deck (components/site/TicketFlip) follows the unit of its data-group: on the unit's step the ticket in front turns
  // edge-on, and the one for the trade the chips now say turns in behind it and lands on a spring.
  const decks = [...root.querySelectorAll("[data-deck]")].map((el) => ({ el, leaves: [...el.querySelectorAll("[data-leaf]")], at: 0 }));
  const flip = (deck, at) => {
    const out = deck.leaves[deck.at];
    const into = deck.leaves[at % deck.leaves.length];
    if (!out || !into || out === into) return;
    deck.at = at % deck.leaves.length;
    // Only the leaving and the arriving ticket may show; anything an interrupted flip left is put away.
    for (const leaf of deck.leaves) {
      if (leaf === out || leaf === into) continue;
      for (const anim of leaf.getAnimations()) anim.cancel();
      leaf.hidden = true;
    }
    clearTimeout(deck.hide);
    for (const anim of into.getAnimations()) anim.cancel();
    into.hidden = false;
    if (still.matches) {
      out.hidden = true;
      return;
    }
    out.animate([{ transform: "rotateY(0deg)" }, { transform: "rotateY(90deg)" }], { duration: EDGE, easing: "cubic-bezier(0.5, 0, 0.75, 0)", fill: "forwards" });
    into.animate([{ transform: "rotateY(-90deg)" }, { transform: "rotateY(0deg)" }], { ...LAND, delay: EDGE, fill: "backwards" });
    deck.hide = setTimeout(() => {
      if (deck.leaves[deck.at] === out) return;
      for (const anim of out.getAnimations()) anim.cancel();
      out.hidden = true;
    }, EDGE + 20);
  };
  const step = (unit) => {
    unit.chips.forEach((chip, i) => (i ? setTimeout(() => advance(chip), i * 90) : advance(chip)));
    for (const deck of decks) if (unit.name && deck.el.dataset.group === unit.name) flip(deck, unit.chips[0].at);
  };

  // One unit changes at a time, in turn: the first once the sentence has been read, then every 3 s.
  // A click changes that unit now, and the next turn goes to the unit after it.
  let turn = 0;
  let timer = 0;
  let visible = true;
  // Chips only change while their sentence is in focus. While it is still blurred, peeking in below or already
  // passed, nobody can read it, so the turn waits; once it sharpens, it gets a full read before the first change.
  // The scroll reveal writes each chip's focus as --t (0 blurred, 1 sharp); without the reveal, everything is in focus.
  const reveal = () => document.documentElement.hasAttribute("data-reveal");
  const focused = (unit) => !reveal() || unit.chips.every((chip) => (parseFloat(chip.el.style.getPropertyValue("--t")) || 0) >= 0.97);
  let waited = false;
  const plan = (wait) => {
    clearTimeout(timer);
    if (!units.length || still.matches || document.hidden || !visible) return;
    timer = setTimeout(() => {
      if (!focused(units[turn])) {
        waited = true;
        plan(250);
        return;
      }
      if (waited) {
        waited = false;
        plan(FIRST);
        return;
      }
      step(units[turn]);
      turn = (turn + 1) % units.length;
      plan(EVERY);
    }, wait);
  };
  for (const chip of chips) {
    chip.el.addEventListener("click", () => {
      const unit = unitOf.get(chip);
      step(unit);
      turn = (units.indexOf(unit) + 1) % units.length;
      plan(EVERY);
    });
  }
  // A click copies the text, the chip says so for a moment, then turns back.
  for (const chip of copiers) {
    const named = chip.el.getAttribute("aria-label");
    chip.el.addEventListener("click", () => {
      if (!navigator.clipboard) return;
      navigator.clipboard.writeText(chip.el.dataset.copy).then(() => {
        // Marked while it says "Copied", so its hover hint steps aside; and marked for good as used, so a note
        // explaining what the chip does (the handwritten "click to copy prompt") can go once it has done its job.
        chip.el.toggleAttribute("data-copied", true);
        chip.el.toggleAttribute("data-used", true);
        if (chip.at === 0) advance(chip);
        chip.el.setAttribute("aria-label", chip.labels[1]);
        clearTimeout(chip.back);
        chip.back = setTimeout(() => {
          chip.el.toggleAttribute("data-copied", false);
          if (chip.at !== 0) advance(chip);
          chip.el.setAttribute("aria-label", named);
        }, 1500);
      }, () => {});
    });
  }

  let started = false;
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    plan(started ? EVERY : FIRST);
    started = true;
  }).observe(root);
  document.addEventListener("visibilitychange", () => plan(EVERY));
  still.addEventListener("change", () => plan(EVERY));
}
