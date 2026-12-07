/**
 * A page too short to scroll has no scroll timeline, so its header would rest as the docked capsule (Page.css). Mark
 * such a page on the root (data-page-short), and Page.css holds its header open. It keeps up as the page grows (a list
 * that loads) or the window changes, and returns the undo. The site's twin is web/src/scripts/short.js; this lives in a
 * .ts file because Tailwind reads the .tsx files for classes, and an event's name there would read as one.
 */
export const markShort = (): (() => void) => {
  const root = document.documentElement;
  const mark = () => root.toggleAttribute("data-page-short", root.scrollHeight <= root.clientHeight);
  const watch = new ResizeObserver(mark);
  watch.observe(document.body);
  addEventListener("resize", mark);
  return () => {
    watch.disconnect();
    removeEventListener("resize", mark);
    root.removeAttribute("data-page-short");
  };
};
