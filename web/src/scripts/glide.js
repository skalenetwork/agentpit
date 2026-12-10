{
  // Tabs' panels glide (a data-panel-glide box, Tabs.astro): when the view changes, the box holding the panels eases
  // from the old panel's height to the new one's on the spring, and the new panel fades in, so a dialog around them
  // grows or shrinks instead of jumping. The box clips only while it moves; under reduced motion it just switches.
  const box = document.currentScript.parentElement;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const style = getComputedStyle(document.documentElement);
  const token = (name, otherwise) => style.getPropertyValue(name).trim() || otherwise;
  // A time token in milliseconds: the build minifies 420ms to .42s, so read its unit, not just its number.
  const ms = (name, otherwise) => {
    const value = token(name, "");
    const number = Number.parseFloat(value);
    return Number.isNaN(number) ? otherwise : value.endsWith("ms") ? number : number * 1000;
  };
  let last = 0;
  // The height at the last layout: before a change it is the old panel's, mid-glide the box's height on that frame.
  new ResizeObserver(([entry]) => {
    last = entry.borderBoxSize[0].blockSize;
  }).observe(box);
  box.closest("[data-tab-panels]").addEventListener("change", () => {
    for (const running of box.getAnimations()) running.cancel();
    const from = last;
    const to = box.getBoundingClientRect().height;
    if (still.matches || !from || Math.abs(from - to) < 1) return;
    box.animate([{ height: `${from}px`, overflow: "clip" }, { height: `${to}px`, overflow: "clip" }], {
      duration: ms("--duration-base", 420),
      easing: token("--ease-spring", "ease-out"),
    });
    const shown = [...box.querySelectorAll(":scope > [data-panel]")].find((panel) => panel.checkVisibility());
    shown?.animate({ opacity: [0, 1] }, { duration: ms("--duration-fast", 150), easing: token("--ease-out", "ease-out") });
  });
}
