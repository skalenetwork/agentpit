{
  // The race chart's hover (components/site/CompetitionRace): which lane or which day is under the pointer, marked on
  // that one element (data-on), and data-following on the chart while a lane is followed, only when it changes. The
  // style reads those marks; nothing is recalculated for a move that changes nothing. A mouse leaving the chart clears
  // them; a touch (or a pen) leaves the chart as soon as it lifts, so its mark stays until a tap outside. Each chart
  // once.
  for (const plot of document.querySelectorAll("[data-race-plot]:not([data-race-ready])")) {
    plot.setAttribute("data-race-ready", "");
    const svg = plot.querySelector("[data-race-svg]");
    if (!svg) continue;
    const steps = Number(svg.getAttribute("data-race-steps"));
    const tips = [...svg.querySelectorAll("[data-race-tip]")];
    const lanes = new Map([...svg.querySelectorAll("[data-race-lane]")].map((el) => [el.getAttribute("data-race-i"), el]));
    const infos = new Map([...svg.querySelectorAll("[data-race-info]")].map((el) => [el.getAttribute("data-race-info"), el]));
    let day = null;
    let lane = null;
    const showDay = (k) => {
      if (k === day) return;
      if (day !== null) tips[day]?.removeAttribute("data-on");
      day = k;
      if (k !== null) tips[k]?.setAttribute("data-on", "");
    };
    const follow = (i) => {
      if (i === lane) return;
      if (lane !== null) {
        lanes.get(lane)?.removeAttribute("data-on");
        infos.get(lane)?.removeAttribute("data-on");
      }
      lane = i;
      if (i !== null) {
        lanes.get(i)?.setAttribute("data-on", "");
        infos.get(i)?.setAttribute("data-on", "");
        svg.setAttribute("data-following", "");
      } else svg.removeAttribute("data-following");
    };
    const point = (event) => {
      const hit = event.target instanceof Element ? event.target.closest("[data-race-lane]") : null;
      if (hit) {
        follow(hit.getAttribute("data-race-i"));
        showDay(null);
        return;
      }
      follow(null);
      const box = svg.getBoundingClientRect();
      const k = Math.round(((event.clientX - box.left) / box.width) * steps);
      showDay(k >= 0 && k <= steps && event.clientY <= box.bottom ? k : null);
    };
    const clear = () => {
      follow(null);
      showDay(null);
    };
    plot.addEventListener("pointermove", point, { passive: true });
    plot.addEventListener("pointerdown", point, { passive: true });
    plot.addEventListener("pointerleave", (event) => {
      if (event.pointerType === "mouse") clear();
    });
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (!(event.target instanceof Node && plot.contains(event.target))) clear();
      },
      { passive: true },
    );
  }
}
