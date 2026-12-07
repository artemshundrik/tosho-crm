/**
 * Сторінка погодження tosho.pro/a/<code> (netlify/functions/_lib/customerApprovalPage.ts).
 *
 * Що робить скрипт: перемикає макети, перераховує суму за обраними тиражами,
 * ставить позначки на макеті й надсилає рішення. Вся розмітка вже прийшла з
 * сервера: скрипт нічого не будує з чужого тексту через innerHTML.
 */

const code = document.body.dataset.code;
const NAME_KEY = "tosho-approval-name";
const pins = [];
let marking = false;
let lastFocus = null;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const formatMoney = (value, currency) =>
  `${new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 }).format(Math.round(value * 100) / 100).replace(/\s/g, " ")} ${currency}`;

// ── Макети ──────────────────────────────────────────────────────────────────
function showShot(index) {
  for (const tab of $$("[data-tab]")) tab.setAttribute("aria-selected", String(tab.dataset.tab === String(index)));
  for (const shot of $$("[data-shot]")) shot.hidden = shot.dataset.shot !== String(index);
}
for (const tab of $$("[data-tab]")) tab.addEventListener("click", () => showShot(tab.dataset.tab));

// ── Тиражі й сума ───────────────────────────────────────────────────────────
function runChoice() {
  return $$("input[type=radio][data-item]:checked").map((input) => ({ itemId: input.dataset.item, runId: input.value }));
}
function refreshTotal() {
  const chosen = $$("input[type=radio][data-item]:checked").reduce((sum, input) => sum + Number(input.dataset.total || 0), 0);
  for (const out of $$("[data-total-out]")) {
    out.textContent = formatMoney(Number(out.dataset.fixed || 0) + chosen, out.dataset.currency || "грн");
  }
}
for (const input of $$("input[type=radio][data-item]")) input.addEventListener("change", refreshTotal);

// ── Вікна ───────────────────────────────────────────────────────────────────
function openSheet(name) {
  lastFocus = document.activeElement;
  const sheet = $(`[data-sheet="${name}"]`);
  sheet.hidden = false;
  const saved = localStorage.getItem(NAME_KEY) || "";
  const nameInput = $("input[name=name]", sheet);
  if (nameInput && !nameInput.value) nameInput.value = saved;
  const first = name === "changes" && pins.length === 0 ? $("textarea", sheet) : nameInput && !nameInput.value ? nameInput : $("button[type=submit]", sheet);
  (first || sheet).focus();
}
function closeSheets() {
  for (const sheet of $$("[data-sheet]")) sheet.hidden = true;
  if (lastFocus && typeof lastFocus.focus === "function") lastFocus.focus();
}
for (const button of $$("[data-approve]")) button.addEventListener("click", () => openSheet("approve"));
for (const button of $$("[data-changes]")) button.addEventListener("click", () => openSheet("changes"));
for (const button of $$("[data-close]")) button.addEventListener("click", closeSheets);
for (const sheet of $$("[data-sheet]")) {
  sheet.addEventListener("click", (event) => {
    if (event.target === sheet) closeSheets();
  });
}
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (marking) {
    stopMarking();
    return;
  }
  closeSheets();
});

// ── Позначки на макеті ──────────────────────────────────────────────────────
function visibleShot() {
  return $$("[data-shot]").find((shot) => !shot.hidden) || null;
}

function closeNotes() {
  for (const note of $$(".pin-note")) note.remove();
}

function renderPins() {
  for (const old of $$(".pin")) old.remove();
  pins.forEach((pin, index) => {
    const shot = $(`[data-shot="${pin.file}"]`);
    if (!shot) return;
    const marker = document.createElement("button");
    marker.type = "button";
    marker.className = "pin";
    marker.style.left = `${pin.x * 100}%`;
    marker.style.top = `${pin.y * 100}%`;
    marker.setAttribute("aria-label", `Позначка ${index + 1}: ${pin.text}`);
    const label = document.createElement("span");
    label.textContent = String(index + 1);
    marker.append(label);
    marker.addEventListener("click", (event) => {
      event.stopPropagation();
      editPin(index);
    });
    shot.append(marker);
  });
  const summary = $("[data-pins-sum]");
  if (summary) {
    summary.replaceChildren(
      ...pins.map((pin, index) => {
        const row = document.createElement("li");
        const number = document.createElement("b");
        number.textContent = String(index + 1);
        const textNode = document.createElement("span");
        textNode.textContent = pin.text;
        row.append(number, textNode);
        return row;
      })
    );
    summary.hidden = pins.length === 0;
  }
  const start = $("[data-start-marking]");
  if (start) start.textContent = pins.length ? `Позначки на макеті: ${pins.length} · змінити` : "Позначити на макеті";
}

function editPin(index) {
  closeNotes();
  const pin = pins[index];
  const shot = $(`[data-shot="${pin.file}"]`);
  if (!shot) return;
  const note = document.createElement("div");
  note.className = "pin-note";
  note.style.left = `clamp(0px, calc(${pin.x * 100}% - 20px), calc(100% - 260px))`;
  note.style.top = `${pin.y * 100}%`;
  const title = document.createElement("b");
  title.textContent = `${index + 1}`;
  const caption = document.createElement("span");
  caption.textContent = " Що тут змінити?";
  const area = document.createElement("textarea");
  area.maxLength = 500;
  area.value = pin.text;
  area.setAttribute("aria-label", `Правка для позначки ${index + 1}`);
  const row = document.createElement("div");
  row.className = "row";
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "btn out mini";
  remove.textContent = "Прибрати";
  const save = document.createElement("button");
  save.type = "button";
  save.className = "btn mini";
  save.textContent = "Зберегти";
  row.append(remove, save);
  note.append(title, caption, area, row);
  note.addEventListener("click", (event) => event.stopPropagation());
  remove.addEventListener("click", () => {
    pins.splice(index, 1);
    closeNotes();
    renderPins();
  });
  save.addEventListener("click", () => {
    const value = area.value.trim();
    if (!value) {
      area.focus();
      return;
    }
    pin.text = value;
    closeNotes();
    renderPins();
  });
  area.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) save.click();
  });
  shot.append(note);
  area.focus();
}

function startMarking() {
  marking = true;
  closeSheets();
  $("[data-marking-bar]").hidden = false;
  for (const shot of $$("[data-shot]")) shot.classList.add("marking");
  $("[data-stage]").scrollIntoView({ behavior: "smooth", block: "center" });
}
function stopMarking() {
  // Позначки без тексту не надсилаємо: дизайнер не вгадає, що мали на увазі.
  for (let index = pins.length - 1; index >= 0; index -= 1) if (!pins[index].text) pins.splice(index, 1);
  marking = false;
  closeNotes();
  renderPins();
  $("[data-marking-bar]").hidden = true;
  for (const shot of $$("[data-shot]")) shot.classList.remove("marking");
  openSheet("changes");
}
$("[data-start-marking]")?.addEventListener("click", startMarking);
$("[data-done-marking]")?.addEventListener("click", stopMarking);

for (const shot of $$("[data-shot]")) {
  shot.addEventListener("click", (event) => {
    if (!marking || pins.length >= 30) return;
    const image = $("img", shot);
    if (!image || event.target !== image) {
      closeNotes();
      return;
    }
    const box = image.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const y = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
    // Порожня позначка видаляється, якщо людина передумала й тицьнула деінде.
    for (let index = pins.length - 1; index >= 0; index -= 1) if (!pins[index].text) pins.splice(index, 1);
    pins.push({ file: Number(shot.dataset.shot), x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000, text: "" });
    renderPins();
    editPin(pins.length - 1);
  });
}

// ── Відправка ───────────────────────────────────────────────────────────────
function showError(form, message) {
  const error = $("[data-error]", form);
  error.textContent = message;
  error.hidden = false;
}

async function submit(form, payload) {
  const button = $("button[type=submit]", form);
  button.disabled = true;
  $("[data-error]", form).hidden = true;
  try {
    const response = await fetch(`/a/${code}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));
    if (response.ok && result.ok) {
      localStorage.setItem(NAME_KEY, payload.name);
      window.location.reload();
      return;
    }
    if (result.reason === "already_decided") {
      window.location.reload();
      return;
    }
    showError(form, result.error || "Не вдалося надіслати. Спробуйте ще раз або напишіть менеджеру.");
  } catch {
    showError(form, "Немає з'єднання. Перевірте інтернет і спробуйте ще раз.");
  }
  button.disabled = false;
}

function readName(form) {
  const input = $("input[name=name]", form);
  const field = input.closest(".field");
  const value = input.value.trim();
  if (value.length < 2) {
    field.setAttribute("data-invalid", "");
    showError(form, "Вкажіть ім'я, щоб менеджер знав, хто погодив.");
    input.focus();
    return null;
  }
  field.removeAttribute("data-invalid");
  return value;
}

$("[data-form=approve]")?.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const name = readName(form);
  if (!name) return;
  void submit(form, { decision: "approved", name, runChoice: runChoice() });
});

$("[data-form=changes]")?.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const comment = $("textarea[name=comment]", form).value.trim();
  const ready = pins.filter((pin) => pin.text);
  if (!comment && ready.length === 0) {
    const field = $("textarea[name=comment]", form).closest(".field");
    field.setAttribute("data-invalid", "");
    showError(form, "Опишіть, що змінити, або позначте місце на макеті.");
    $("textarea[name=comment]", form).focus();
    return;
  }
  $("textarea[name=comment]", form).closest(".field").removeAttribute("data-invalid");
  const name = readName(form);
  if (!name) return;
  void submit(form, { decision: "changes", name, comment, pins: ready, runChoice: runChoice() });
});

refreshTotal();
