{
  // The tilt (components/site/Ticket, PrizeBadge's data-lean): under a mouse or a pen, the ticket or badge the pointer
  // is on leans toward it (--tilt-x and --tilt-y, 0 to 1 across it) and its foil follows; off it, it settles back.
  // It listens for the whole page, so a page needs one copy: the first Ticket or PrizeBadge to render carries it
  // (Astro.locals.tiltScript), and the guard keeps any further copy from listening twice.
  if (!window.ticketTilt && matchMedia("(hover: hover) and (prefers-reduced-motion: no-preference)").matches) {
    window.ticketTilt = true;
    let current = null;
    const settle = () => {
      if (!current) return;
      current.removeAttribute("data-tilt");
      current = null;
    };
    addEventListener(
      "pointermove",
      (event) => {
        const ticket = event.pointerType === "touch" || !(event.target instanceof Element) ? null : event.target.closest("[data-ticket], [data-lean]");
        if (ticket !== current) settle();
        if (!ticket) return;
        current = ticket;
        const box = ticket.getBoundingClientRect();
        ticket.style.setProperty("--tilt-x", Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)).toFixed(3));
        ticket.style.setProperty("--tilt-y", Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)).toFixed(3));
        ticket.setAttribute("data-tilt", "");
      },
      { passive: true },
    );
    document.documentElement.addEventListener("pointerleave", settle);
  }
}
