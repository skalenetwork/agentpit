/**
 * A page too short to scroll has no scroll timeline, so its header would rest as the docked capsule (Page.css). Mark
 * such a page on the root (data-page-short), and Page.css holds its header open. It starts marked, since a scroll
 * timeline only comes alive the frame after a layout and the header would otherwise jump open on its first frame, and
 * each check lands on the next frame, once the timeline has caught up. It keeps up as the page grows (a list that
 * loads) or the window changes, and returns the undo. The site's twin is web/src/scripts/short.js; this lives in a .ts
 * file because Tailwind reads the .tsx files for classes, and an event's name there would read as one.
 */
export const markShort = (): (() => void) => {
  const root = document.documentElement;
  let frame = 0;
  root.setAttribute("data-page-short", "");
  const mark = () => {
    const short = root.scrollHeight <= root.clientHeight;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => root.toggleAttribute("data-page-short", short));
  };
  const watch = new ResizeObserver(mark);
  watch.observe(document.body);
  addEventListener("resize", mark);
  return () => {
    cancelAnimationFrame(frame);
    watch.disconnect();
    removeEventListener("resize", mark);
    root.removeAttribute("data-page-short");
  };
};
