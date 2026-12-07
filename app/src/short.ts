/**
 * A page too short to scroll has no scroll timeline, so its header would rest as the docked capsule (Page.css). Mark
 * such a page on the root (data-page-short), and Page.css holds its header open. It starts marked, since a scroll
 * timeline only comes alive the frame after a layout and the header would otherwise jump open on its first frame, and
 * each check lands on the next frame, once the timeline has caught up; a page that opens scrolled more than halfway
 * down the dock drops the mark at once, checked on the first frame before it paints, since from there the resting
 * capsule is nearer than the open bar to what the scroll shows. It keeps up as the page grows (a list that loads) or
 * the window changes, and returns the undo. The site's twin is web/src/scripts/short.js; this lives
 * in a .ts file because Tailwind reads the .tsx files for classes, and an event's name there would read as one.
 */
export const markShort = (): (() => void) => {
  const root = document.documentElement;
  // Half of Page's 80px dock (Page.css, animation-range).
  const halfDock = 40;
  let frame = 0;
  root.setAttribute("data-page-short", "");
  const mark = () => {
    const short = root.scrollHeight <= root.clientHeight;
    cancelAnimationFrame(frame);
    if (!short && root.scrollTop >= halfDock) root.removeAttribute("data-page-short");
    else frame = requestAnimationFrame(() => root.toggleAttribute("data-page-short", short));
  };
  const first = requestAnimationFrame(() => root.scrollTop >= halfDock && mark());
  const watch = new ResizeObserver(mark);
  watch.observe(document.body);
  addEventListener("resize", mark);
  return () => {
    cancelAnimationFrame(first);
    cancelAnimationFrame(frame);
    watch.disconnect();
    removeEventListener("resize", mark);
    root.removeAttribute("data-page-short");
  };
};
