{
  // MoreRows (components/site/MoreRows): the rest of a list the page does not carry, fetched as its Expander opens. Its
  // <details data-rows> names the next page to fetch, an HTML fragment whose <ul data-rows-page> holds the rows and,
  // while there are more, data-rows-next with the page after. The rows join the list; Show more under them asks for the
  // next page, and a page that did not come, asked twice, says so, with Try again. One listener a page.
  const root = document.documentElement;
  if (!root.hasAttribute("data-rows-ready")) {
    root.setAttribute("data-rows-ready", "");
    const part = (details, name) => details.querySelector(`[data-rows-${name}]`);
    // retried: the quiet second try, which keeps the first's focus (its button has gone by then).
    const page = (details, retried = false, wasFocused = false) => {
      // A path on this site only: anything else (another origin, a script URL) fetches nothing.
      const at = new URL(details.getAttribute("data-rows") || "", location.href);
      if (at.origin !== location.origin || !details.getAttribute("data-rows")) return;
      const [list, loading, failed, more] = ["list", "loading", "failed", "more"].map((name) => part(details, name));
      const focused = wasFocused || more.contains(document.activeElement) || failed.contains(document.activeElement);
      details.setAttribute("data-rows-busy", "");
      loading.hidden = false;
      failed.hidden = true;
      more.hidden = true;
      // A page that has not come in ten seconds counts as failed, so the wait always ends in rows or Try again.
      fetch(at.pathname + at.search, { signal: AbortSignal.timeout(10_000) })
        .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
        .then((html) => {
          const reply = document.createElement("template");
          reply.innerHTML = html;
          const got = reply.content.querySelector("[data-rows-page]");
          if (!got) throw new Error("no rows");
          const next = got.getAttribute("data-rows-next") || "";
          const first = got.firstElementChild;
          list.append(...got.children);
          details.setAttribute("data-rows", next);
          loading.hidden = true;
          more.hidden = !next;
          // Focus on a button that went away goes to the first new row, else it would fall back to the page's top.
          if (focused && !next) first?.querySelector("a, button")?.focus();
          else if (focused) more.querySelector("button")?.focus();
        })
        .then(
          () => details.removeAttribute("data-rows-busy"),
          () => {
            details.removeAttribute("data-rows-busy");
            // One quiet second try, a second on, before the page says it did not come.
            if (!retried) return void setTimeout(() => page(details, true, focused), 1_000);
            loading.hidden = true;
            failed.hidden = false;
            if (focused) failed.querySelector("button")?.focus();
          },
        );
    };
    // toggle does not bubble, so it is caught on its way down.
    document.addEventListener(
      "toggle",
      (event) => {
        const details = event.target;
        if (!(details instanceof HTMLDetailsElement) || !details.open || !details.matches("[data-rows]:not([data-rows-started])")) return;
        details.setAttribute("data-rows-started", "");
        page(details);
      },
      true,
    );
    document.addEventListener("click", (event) => {
      const button = event.target instanceof Element ? event.target.closest("[data-rows-more] button, [data-rows-failed] button") : null;
      const details = button?.closest("details[data-rows]");
      if (details && !details.hasAttribute("data-rows-busy")) page(details);
    });
  }
}
