{
  // CodeInput (components/system/CodeInput.astro): keeps the field to digits and draws them into the slots, as the
  // console's twin does in React. A paste holding a whole code replaces it; a tap or an arrow key pins the caret to the
  // end, leaving a selection alone so the whole code can be typed over.
  const box = document.currentScript.parentElement;
  const field = box.querySelector("[data-code-input]");
  const slots = [...box.querySelectorAll("[data-code-input-slot]")];
  // One slot a digit. No maxlength on the field: it would cut a spaced code that arrives without a paste.
  const length = slots.length;
  const digits = (raw) => raw.replace(/\D+/g, "").slice(0, length);
  const draw = (value) => {
    field.value = value;
    slots.forEach((slot, at) => {
      slot.textContent = value[at] ?? "";
      slot.dataset.codeInputSlot = value[at] ? "filled" : "empty";
      slot.toggleAttribute("data-code-input-active", at === Math.min(value.length, length - 1));
    });
  };
  const pin = () => {
    if (field.selectionStart === field.selectionEnd) field.setSelectionRange(field.value.length, field.value.length);
  };
  field.addEventListener("input", () => draw(digits(field.value)));
  field.addEventListener("paste", (event) => {
    event.preventDefault();
    const pasted = digits(event.clipboardData.getData("text"));
    if (!pasted) return;
    const { value, selectionStart: from, selectionEnd: to } = field;
    draw(digits(pasted.length === length ? pasted : value.slice(0, from) + pasted + value.slice(to)));
  });
  field.addEventListener("focus", pin);
  field.addEventListener("click", pin);
  field.addEventListener("keyup", pin);
}
