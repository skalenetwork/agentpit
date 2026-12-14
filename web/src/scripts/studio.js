{
  // The share studio (components/system/ShareStudio): the picture follows the choices. Nothing is drawn until the
  // dialog first opens (a page view costs no picture); then, and on every change, it asks the page's share route for
  // an SVG preview (the one on screen dims until it lands), and once the choices rest for a moment the PNG is drawn
  // too, so Save, Copy, Share and Post on X have it at once (a phone's share sheet needs the file in the same tap). A
  // followed agent is typed by name and sent as its address; an unticked box is sent as 0. Each studio once.
  for (const root of document.querySelectorAll("[data-studio]:not([data-studio-ready])")) {
    root.setAttribute("data-studio-ready", "");
    // The share route, as a path on this site: anything else (another origin, a script URL) draws nothing.
    const route = new URL(root.getAttribute("data-studio") || "", location.href);
    if (route.origin !== location.origin) continue;
    const src = route.pathname;
    const form = root.querySelector("[data-studio-form]");
    const stage = root.querySelector("[data-studio-stage]");
    const img = root.querySelector("[data-studio-preview]");
    const status = root.querySelector("[data-studio-status]");
    const sheet = root.closest("[popover]");
    const buttons = (name) => sheet?.querySelector(`[data-studio-${name}]`);
    const agents = new Map(JSON.parse(root.getAttribute("data-studio-agents") || "[]").map(([name, address]) => [name.toLowerCase(), address]));
    const say = (words) => {
      if (status) status.textContent = words;
    };

    // The dialog eases to its new height when what is in it changes size (a size of another shape, More opening, a
    // status line) instead of jumping: its height is held from the moment it opens; when the content moves, the held
    // height is let go just long enough to measure the new one (before anything is painted), then animated to it and
    // held there, so the next change starts from wherever it is. While it moves its body does not scroll. Under reduced
    // motion nothing is held; closing lets go.
    if (sheet && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const css = getComputedStyle(sheet);
      // In milliseconds: the build minifies 420ms to .42s, so the unit is read, not just the number.
      const time = css.getPropertyValue("--duration-base").trim();
      const duration = time.endsWith("ms") ? parseFloat(time) : parseFloat(time) * 1000 || 420;
      const easing = css.getPropertyValue("--ease-out").trim() || "ease-out";
      let held = null;
      new ResizeObserver(() => {
        if (!sheet.matches(":popover-open")) {
          held?.cancel();
          held = null;
          return;
        }
        const from = sheet.getBoundingClientRect().height;
        held?.cancel();
        const to = sheet.getBoundingClientRect().height;
        const moves = held !== null && Math.abs(to - from) >= 1;
        held = sheet.animate([{ height: `${moves ? from : to}px` }, { height: `${to}px` }], { duration: moves ? duration : 0, easing, fill: "forwards" });
        if (!moves) return;
        sheet.setAttribute("data-resizing", "");
        const move = held;
        move.finished.then(
          () => move === held && sheet.removeAttribute("data-resizing"),
          () => {},
        );
      }).observe(root);
    }

    const query = () => {
      const q = new URLSearchParams();
      for (const [key, value] of new FormData(form)) {
        if (key === "follow") {
          const address = agents.get(String(value).trim().toLowerCase());
          if (address) q.set("agent", address);
        } else if (value !== "" && !form.querySelector(`[name="${key}"][data-studio-toggle]`)) q.set(key, String(value));
      }
      for (const box of form.querySelectorAll("[data-studio-toggle]")) if (!box.checked) q.set(box.name, "0");
      return q;
    };

    let shown = "";
    // The picture on screen did not draw (a busy moment on the server): the same choices then ask for it again.
    let failed = false;
    let png = null;
    let rest = 0;
    const file = () => {
      const q = new URLSearchParams(shown);
      return `${root.getAttribute("data-studio-name")}-${q.get("view") || "card"}-${q.get("size") || "wide"}.png`;
    };
    // The PNG is drawn here, from the same SVG: the server draws none (a Worker on the Free plan has 10 ms of CPU a
    // request, and resvg takes a second). The SVG is loaded by its URL (img-src allows 'self', not blob:), decoded, and
    // drawn at its own pixels, the size's, onto a canvas.
    const drawPng = (q) => {
      const svg = new Image();
      svg.src = `${src}.svg?${q}`;
      return svg.decode().then(() => {
        const canvas = document.createElement("canvas");
        canvas.width = svg.naturalWidth;
        canvas.height = svg.naturalHeight;
        if (!canvas.width || !canvas.height) throw new Error("no size");
        canvas.getContext("2d").drawImage(svg, 0, 0, canvas.width, canvas.height);
        return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no png"))), "image/png"));
      });
    };
    const picture = () => (png ??= drawPng(shown));

    const draw = () => {
      const q = query();
      const next = q.toString();
      if (next === shown && !failed) return;
      failed = false;
      shown = next;
      png = null;
      stage.setAttribute("data-size", q.get("size") || "wide");
      stage.setAttribute("data-busy", "");
      say("");
      img.src = `${src}.svg?${next}`;
      clearTimeout(rest);
      rest = setTimeout(() => {
        picture().catch(() => {
          png = null;
        });
      }, 700);
    };
    img.addEventListener("load", () => stage.removeAttribute("data-busy"));
    img.addEventListener("error", () => {
      failed = true;
      stage.removeAttribute("data-busy");
      say("That picture did not draw. Try again in a moment.");
    });
    // Places follow the view: only its own choices show (the rest hidden and left out of the query), and when the
    // one checked is not among them, the view's own opening choice is checked.
    const places = JSON.parse(root.getAttribute("data-studio-places") || "{}");
    const group = form.querySelector("[data-studio-places-group]");
    const fit = () => {
      if (!group) return;
      const view = form.querySelector('input[name="view"]:checked')?.value;
      const { tops = [], top } = places[view] ?? {};
      group.hidden = tops.length === 0;
      for (const input of group.querySelectorAll('input[name="top"]')) {
        const allowed = tops.includes(Number(input.value));
        input.disabled = !allowed;
        input.closest("label").hidden = !allowed;
      }
      const checked = group.querySelector('input[name="top"]:checked');
      if (tops.length && (!checked || checked.disabled)) {
        const own = group.querySelector(`input[name="top"][value="${top ?? tops[0]}"]`);
        if (own) own.checked = true;
      }
    };
    fit();

    let typing = 0;
    form.addEventListener("change", (event) => {
      if (event.target instanceof HTMLInputElement && event.target.name === "view") fit();
      draw();
    });
    form.addEventListener("input", (event) => {
      if (event.target instanceof HTMLInputElement && event.target.type === "text") {
        clearTimeout(typing);
        typing = setTimeout(draw, 450);
      }
    });
    form.addEventListener("submit", (event) => event.preventDefault());
    // The first picture is drawn when the dialog first opens; a later opening finds it already drawn, or asks again for
    // one that did not draw.
    if (sheet) sheet.addEventListener("toggle", (event) => event.newState === "open" && draw());
    else draw();

    buttons("save")?.addEventListener("click", () => {
      picture().then(
        (blob) => {
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = file();
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 4000);
          say("Saved.");
        },
        () => say("Could not save it. Try again in a moment."),
      );
    });
    const copy = () =>
      navigator.clipboard && typeof ClipboardItem !== "undefined"
        ? navigator.clipboard.write([new ClipboardItem({ "image/png": picture() })])
        : Promise.reject(new Error("no clipboard"));
    buttons("copy")?.addEventListener("click", () => {
      copy().then(
        () => say("Copied. Paste it anywhere."),
        () => say("This browser cannot copy pictures. Use Save instead."),
      );
    });
    // Post on X opens the post (its link carries the page's own preview); the picture is copied first, to paste in.
    buttons("post")?.addEventListener("click", () => {
      copy().then(
        () => say("The picture is copied: paste it into your post."),
        () => {},
      );
    });
    const share = buttons("share");
    if (share && navigator.canShare?.({ files: [new File([""], "x.png", { type: "image/png" })] })) {
      share.hidden = false;
      share.addEventListener("click", () => {
        picture()
          .then((blob) =>
            navigator.share({
              files: [new File([blob], file(), { type: "image/png" })],
              text: root.getAttribute("data-studio-text") || undefined,
              url: root.getAttribute("data-studio-link") || undefined,
            }),
          )
          .catch((error) => {
            if (error?.name !== "AbortError") say("Could not share it. Try Save instead.");
          });
      });
    }
  }
}
