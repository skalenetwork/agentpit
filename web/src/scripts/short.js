{
  // A page too short to scroll has no scroll timeline, so its header would rest as the docked capsule (Page.css).
  // Mark such a page on the root, and Page.css holds its header open instead. Every page starts marked: a scroll
  // timeline only comes alive the frame after the page's first layout, so an unmarked header would show its resting
  // capsule for the first frame and then jump open, a layout shift on every load. Each check (with the first layout,
  // then as the page grows or the window changes) lands on the next frame, once the timeline has caught up, so the
  // open bar hands over to the scroll without a jump. The console's Page (short.ts) does the same.
  const root = document.documentElement;
  let frame = 0;
  root.setAttribute("data-page-short", "");
  const mark = () => {
    const short = root.scrollHeight <= root.clientHeight;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => root.toggleAttribute("data-page-short", short));
  };
  new ResizeObserver(mark).observe(document.body);
  addEventListener("resize", mark);
}
