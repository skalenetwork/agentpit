// CopyPrompt (components/system/CopyPrompt.astro): the pill copies its prompt; then the key says Copied ✓ for a moment
// and the words before it say what to do next, for good. Both glide to their new widths on the chips' own spring
// (chips.js: a 0.24s visual duration, 0.2 bounce), and screen readers hear it once. The script sits right after the
// CopyPrompt it runs.
{
  const root = document.currentScript.previousElementSibling;
  const button = root.querySelector("[data-prompt-copy]");
  const key = root.querySelector("[data-prompt-key]");
  const words = root.querySelector("[data-prompt-words]");
  const say = root.querySelector("[data-prompt-say]");
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  // A spring given as a visual duration and a bounce, sampled into a CSS linear() easing (chips.js's).
  const spring = (visual, bounce) => {
    const w0 = (2 * Math.PI) / (1.2 * visual);
    const zeta = Math.min(1, Math.max(0.05, 1 - bounce));
    const wd = w0 * Math.sqrt(Math.max(1e-6, 1 - zeta * zeta));
    const x = (t) => 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t));
    let end = 0;
    for (let t = 0; t < 3; t += 0.001) if (Math.abs(x(t) - 1) > 0.001) end = t;
    const points = Array.from({ length: 49 }, (_, i) => x((end * i) / 48).toFixed(4));
    points[48] = "1";
    return { easing: `linear(${points.join(", ")})`, duration: Math.round(end * 1000) };
  };
  const WIDTH = spring(0.24, 0.2);

  // Change a state, then let the key and the words glide from their old widths to their new ones.
  const swap = (change) => {
    const from = [key, words].map((el) => el.getBoundingClientRect().width);
    change();
    if (still.matches) return;
    [key, words].forEach((el, i) => {
      const to = el.getBoundingClientRect().width;
      if (Math.abs(to - from[i]) > 0.5) el.animate({ width: [`${from[i]}px`, `${to}px`] }, WIDTH);
    });
  };

  let back = 0;
  button.addEventListener("click", () => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(button.dataset.promptCopy).then(
      () => {
        swap(() => {
          root.toggleAttribute("data-used", true);
          root.toggleAttribute("data-copied", true);
        });
        say.textContent = "";
        requestAnimationFrame(() => {
          say.textContent = say.dataset.said;
        });
        clearTimeout(back);
        back = setTimeout(() => swap(() => root.toggleAttribute("data-copied", false)), 1500);
      },
      () => {},
    );
  });
}
