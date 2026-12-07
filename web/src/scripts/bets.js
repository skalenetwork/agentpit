{
  // An agent page's bets (components/site/BetSheet): one dialog for every bet, each bet's sheet fetched into it as it
  // opens. An opener (a Row or a Ticket pointing at the dialog, the bet's id as its data-item) still opens the dialog by
  // itself, so Escape, a click outside and the focus going back to the opener stay the browser's: this only fills it.
  // The click comes before the dialog shows, so it opens already saying Loading, under its own title; then the bet's
  // title row and everything under it take the place of the empty sheet's, but its ✕ stays, so the focus the dialog
  // gave it stays too. A sheet that did not come says so, with Try again, and is asked for again when the bet is next
  // opened. A bet's sheet is kept once fetched, so opening it again is instant. One copy a page.
  const kit = document.querySelector("template[data-bet-sheet]:not([data-bet-sheet-ready])");
  const dialog = kit && document.getElementById(kit.getAttribute("data-bet-sheet-dialog") || "");
  // The bets route, as a path on this site: anything else (another origin, a script URL) fetches nothing.
  const route = kit && new URL(kit.getAttribute("data-bet-sheet") || "", location.href);
  const head = dialog?.matches("[popover]") ? dialog.querySelector("[data-sheet-head]") : null;
  if (kit && dialog && head && route.origin === location.origin) {
    kit.setAttribute("data-bet-sheet-ready", "");
    const src = route.pathname;
    // The empty sheet's own title and an empty body, to put back for each wait.
    const title = head.firstElementChild.cloneNode(true);
    const frame = dialog.querySelector("[data-sheet-body]").cloneNode(false);
    const loading = kit.content.querySelector("[data-bet-sheet-loading]");
    const failed = kit.content.querySelector("[data-bet-sheet-failed]");
    const sheets = new Map();
    let shown = "";
    let state = "";

    // The title row's words and everything under the row are the bet's; the ✕ beside them stays. Focus that was on
    // something taken away (Try again) goes to the ✕.
    const fill = (words, parts) => {
      const inside = dialog.contains(document.activeElement);
      head.firstElementChild.replaceWith(words);
      while (head.nextElementSibling) head.nextElementSibling.remove();
      dialog.append(...parts);
      if (inside && !dialog.contains(document.activeElement)) head.querySelector("button")?.focus();
    };
    const wait = (line) => {
      const body = frame.cloneNode(false);
      body.append(line.cloneNode(true));
      fill(title.cloneNode(true), [body]);
    };
    const sheet = (key) => {
      if (!sheets.has(key)) {
        // A sheet that has not come in ten seconds counts as failed, so the wait always ends in the sheet or Try again.
        const html = fetch(`${src}/${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(10_000) }).then((r) =>
          r.ok ? r.text() : Promise.reject(new Error(String(r.status))),
        );
        html.catch(() => sheets.delete(key));
        sheets.set(key, html);
      }
      return sheets.get(key);
    };
    const open = (key) => {
      shown = key;
      state = "loading";
      wait(loading);
      sheet(key)
        .then((html) => {
          const page = document.createElement("template");
          page.innerHTML = html;
          const next = page.content.querySelector("[data-sheet-head]");
          if (!next?.firstElementChild) throw new Error("no sheet");
          if (key !== shown) return;
          state = "shown";
          fill(next.firstElementChild, [...next.parentElement.children].filter((part) => part !== next));
        })
        .catch(() => {
          // A reply that was not a sheet is not kept either, so the next open asks again.
          sheets.delete(key);
          if (key !== shown) return;
          state = "failed";
          wait(failed);
          dialog.querySelector("[data-bet-sheet-retry]")?.addEventListener("click", () => open(key));
        });
    };

    document.addEventListener("click", (event) => {
      const opener = event.target instanceof Element ? event.target.closest("[popovertarget][data-item]") : null;
      if (!opener || opener.getAttribute("popovertarget") !== dialog.id) return;
      // The shown bet's own opener is left to the browser, whose toggle closes the dialog.
      const key = opener.getAttribute("data-item") || "";
      if (!key || (key === shown && state !== "failed")) return;
      // Another bet's opener (or a failed one's), reached from the keyboard while the dialog is open (a click would have
      // closed it first): the browser would toggle the open dialog shut. Closing it here makes that toggle open it
      // again, on this bet.
      if (dialog.matches(":popover-open") && !dialog.contains(opener)) dialog.hidePopover();
      open(key);
    });
  }
}
