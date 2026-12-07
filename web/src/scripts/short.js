{
  // A page too short to scroll has no scroll timeline, so its header would rest as the docked capsule (Page.css).
  // Mark such a page on the root, and Page.css holds its header open instead. The first check comes with the first
  // layout, before the first paint, and it keeps up as the page grows (a reveal, a list that loads) or the window
  // changes. The console's Page (Page.tsx) does the same.
  const root = document.documentElement;
  const mark = () => root.toggleAttribute("data-page-short", root.scrollHeight <= root.clientHeight);
  new ResizeObserver(mark).observe(document.body);
  addEventListener("resize", mark);
}
