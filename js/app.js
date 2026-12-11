import { draw, parseNames, parseExclusions, encodeTicket, decodeTicket } from "./draw.js";

const STORAGE_KEY = "secret-santa:v1";
let memory = null; // fallback when localStorage is unavailable
const $ = (sel) => document.querySelector(sel);
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const canShare = typeof navigator.share === "function" && matchMedia("(pointer: coarse)").matches;

// --- Helpers ------------------------------------------------------------------

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const AVATAR_COLORS = ["#b3262d", "#1d5c3f", "#c9962b", "#3b5b8c", "#7a3f8f", "#2f7d78", "#a85a2a"];

function avatar(name) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase();
  let h = 0;
  for (const c of name) h = (h * 31 + c.codePointAt(0)) >>> 0;
  const node = el("span", { className: "avatar", textContent: initials || "?" });
  node.style.background = AVATAR_COLORS[h % AVATAR_COLORS.length];
  node.setAttribute("aria-hidden", "true");
  return node;
}

function formatDate(iso) {
  const d = new Date(`${iso}T00:00:00`);
  return isNaN(d) ? iso : d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
}

/** Fill a .snow layer with flakes. With reduced motion they're scattered but still. */
function letItSnow(container, count) {
  for (let i = 0; i < count; i++) {
    const size = 2 + Math.random() * 4;
    const flake = el("span");
    flake.style.cssText = `left:${Math.random() * 100}%;width:${size}px;height:${size}px;` +
      `opacity:${0.4 + Math.random() * 0.5};animation-duration:${7 + Math.random() * 9}s;` +
      `animation-delay:${-Math.random() * 16}s;--drift:${Math.random() * 60 - 30}px` +
      (reducedMotion ? `;top:${Math.random() * 100}%` : "");
    container.append(flake);
  }
}

/** Burst of confetti out of the top of the box. Drawn inside a clipped fixed layer
 *  so pieces flying off-screen can never make the page scroll or zoom out on phones. */
function confetti(origin) {
  if (reducedMotion) return;
  const fx = $("#fx");
  const { left, top, width } = origin.getBoundingClientRect();
  const x = left + width / 2;
  const y = top + width * 0.35;
  const colors = ["#e63946", "#f4c95d", "#2a9d6f", "#ffffff", "#ffd6a5"];
  const count = innerWidth < 500 ? 60 : 90;
  for (let i = 0; i < count; i++) {
    const bit = el("i", { className: "confetti" });
    bit.style.cssText = `left:${x}px;top:${y}px;background:${colors[i % colors.length]};` +
      `width:${6 + Math.random() * 6}px;height:${4 + Math.random() * 6}px`;
    fx.append(bit);
    // Mostly upwards (a fountain out of the box), then gravity pulls it down.
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
    const power = 140 + Math.random() * 220;
    const dx = Math.cos(angle) * power;
    const dy = Math.sin(angle) * power;
    bit.animate(
      [
        { transform: "translate(-50%, -50%) rotate(0deg)", opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) rotate(${Math.random() * 720}deg)`, opacity: 1, offset: 0.6 },
        { transform: `translate(${dx * 1.2}px, ${dy + 380}px) rotate(${Math.random() * 1080}deg)`, opacity: 0 },
      ],
      { duration: 1600 + Math.random() * 900, easing: "cubic-bezier(.15,.7,.4,1)" },
    ).onfinish = () => bit.remove();
  }
}

// --- Participant view ---------------------------------------------------------

function showReveal(token) {
  document.body.classList.add("festive");
  letItSnow($("#snow"), 55);
  $("#ground").hidden = false;
  const ticket = decodeTicket(token);
  if (!ticket) {
    $("#invalid").hidden = false;
    return;
  }
  $("#reveal").hidden = false;
  const event = ticket.event || "Secret Santa";
  $("#r-event").textContent = event;
  $("#r-giver").textContent = ticket.giver.split(/\s+/)[0];
  $("#r-receiver").textContent = ticket.receiver;
  document.title = `${event}: for ${ticket.giver}`;

  const details = $("#r-details");
  const add = (label, value) => {
    if (value) details.append(el("div", {}, el("dt", { textContent: label }), el("dd", { textContent: value })));
  };
  add("Budget", ticket.budget);
  add("Date", ticket.date ? formatDate(ticket.date) : "");
  add("Note", ticket.note);
  details.hidden = !details.children.length;

  // Shake → lid flies off with a glow and confetti → present fades → match appears.
  const gift = $("#gift");
  const showResult = () => {
    $("#closed").hidden = true;
    $("#r-result").hidden = false;
  };
  gift.addEventListener("click", () => {
    // Not `disabled`: phones grey out disabled buttons mid-animation.
    gift.setAttribute("aria-disabled", "true");
    navigator.vibrate?.(30);
    if (reducedMotion) return showResult();
    gift.classList.add("shaking");
    setTimeout(() => {
      gift.classList.replace("shaking", "open");
      confetti(gift.querySelector(".gift-art"));
    }, 400);
    setTimeout(() => $("#closed").classList.add("fade-out"), 1050);
    setTimeout(showResult, 1300);
  }, { once: true });
}

// --- Organizer view -----------------------------------------------------------

function showOrganizer() {
  $("#organizer").hidden = false;
  letItSnow($(".band .snow"), 40);
  const form = $("#setup");
  const fields = ["event", "budget", "date", "names", "exclusions", "note"];

  const saved = load();
  for (const f of fields) if (saved.form?.[f]) form.elements[f].value = saved.form[f];
  if (saved.form?.exclusions) $("#exclusions-box").open = true;
  if (saved.links) renderLinks();
  renderChips();

  form.addEventListener("input", () => {
    renderChips();
    save({ ...load(), form: readForm() });
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (load().links && !confirmRedraw()) return;
    runDraw();
  });

  $("#redraw").addEventListener("click", () => confirmRedraw() && runDraw());

  $("#toggle-record").addEventListener("click", () => {
    const list = $("#pairs");
    if (list.hidden && !confirm("Show who got who? If you're taking part, this will spoil your own surprise.")) return;
    list.hidden = !list.hidden;
    $("#toggle-record").textContent = list.hidden ? "Show who got who" : "Hide who got who";
    $("#toggle-record").setAttribute("aria-expanded", String(!list.hidden));
  });

  $("#download-record").addEventListener("click", downloadRecord);

  $("#copy-all").addEventListener("click", (e) => {
    const { links } = load();
    copy(links.map((l) => `${l.giver}\t${l.url}`).join("\n"), e.currentTarget, "Copied ✓");
  });

  function confirmRedraw() {
    return confirm("Draw again? Any links you've already sent will stop matching, and everyone will need a new one.");
  }

  function readForm() {
    return Object.fromEntries(fields.map((f) => [f, form.elements[f].value]));
  }

  function renderChips() {
    const lines = form.elements.names.value.split(/\r?\n/).map((n) => n.trim()).filter(Boolean);
    const seen = new Map();
    for (const n of lines) seen.set(n.toLocaleLowerCase(), (seen.get(n.toLocaleLowerCase()) || 0) + 1);
    $("#chips").replaceChildren(
      ...lines.map((n) => {
        const dup = seen.get(n.toLocaleLowerCase()) > 1;
        const chip = el("span", { className: dup ? "chip dup" : "chip", title: dup ? "Listed more than once" : "" }, avatar(n), n);
        return chip;
      }),
    );
    $("#count").textContent = `${lines.length} ${lines.length === 1 ? "person" : "people"}`;
  }

  function runDraw() {
    const err = $("#error");
    err.hidden = true;
    const f = readForm();
    try {
      const names = parseNames(f.names);
      const exclusions = parseExclusions(f.exclusions, names);
      const pairs = draw(names, exclusions);
      const base = location.href.split("#")[0];
      const shared = {
        event: f.event.trim() || undefined,
        budget: f.budget.trim() || undefined,
        date: f.date || undefined,
        note: f.note.trim() || undefined,
      };
      const links = pairs.map(({ giver, receiver }) => ({
        giver,
        url: `${base}#t=${encodeTicket({ giver, receiver, ...shared })}`,
        sent: false,
      }));
      save({ form: f, links, drawnAt: new Date().toISOString() });
      renderLinks();
      $("#results").scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
    } catch (e) {
      err.textContent = e.message;
      err.hidden = false;
      err.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }
}

function inviteMessage(link, event) {
  const first = link.giver.split(/\s+/)[0];
  return `Hi ${first}! 🎁 You're in the ${event || "Secret Santa"}. ` +
    `Open your private link to find out who you're buying for (keep it secret!):\n${link.url}`;
}

function renderLinks() {
  const { links, form } = load();
  const markSent = (i) => {
    const state = load();
    state.links[i].sent = true;
    save(state);
    updateProgress();
  };

  $("#links").replaceChildren(
    ...links.map((link, i) => {
      const status = el("span", { className: "sent", textContent: "Sent" });
      const actions = el("div", { className: "actions" });

      const msgBtn = el("button", { type: "button", className: "secondary", textContent: "Copy message" });
      msgBtn.addEventListener("click", async () => {
        if (await copy(inviteMessage(link, form?.event), msgBtn, "Copied ✓")) markSent(i);
      });
      const linkBtn = el("button", { type: "button", className: "ghost", textContent: "Link only" });
      linkBtn.addEventListener("click", async () => {
        if (await copy(link.url, linkBtn, "Copied ✓")) markSent(i);
      });
      actions.append(msgBtn, linkBtn);

      if (canShare) {
        const shareBtn = el("button", { type: "button", className: "secondary", textContent: "Share" });
        shareBtn.addEventListener("click", async () => {
          try {
            await navigator.share({ text: inviteMessage(link, form?.event) });
            markSent(i);
          } catch { /* user cancelled */ }
        });
        actions.prepend(shareBtn);
      }

      const li = el("li", { className: link.sent ? "is-sent" : "" },
        avatar(link.giver),
        el("span", { className: "name", textContent: link.giver }),
        status,
        actions,
      );
      return li;
    }),
  );
  $("#results").hidden = false;
  updateProgress();
  renderRecord();
}

// --- Organizer's record of who got who -----------------------------------------

/** Recover the full assignment from the saved links (each link carries its pair). */
function recordRows() {
  const { links = [] } = load();
  return links.map((link) => {
    const ticket = decodeTicket(link.url.split("#t=")[1] || "");
    return { giver: link.giver, receiver: ticket?.receiver ?? "?", sent: link.sent, url: link.url };
  });
}

function renderRecord() {
  const { drawnAt } = load();
  const drawn = $("#drawn-at");
  drawn.hidden = !drawnAt;
  if (drawnAt) {
    drawn.textContent = `Drawn ${new Date(drawnAt).toLocaleString(undefined, {
      weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit",
    })}`;
  }

  $("#pairs").replaceChildren(
    ...recordRows().map(({ giver, receiver }) =>
      el("li", {},
        el("span", { className: "who" }, avatar(giver), el("span", { textContent: giver })),
        el("span", { className: "arrow", textContent: "→", ariaLabel: "gives to" }),
        el("span", { className: "who" }, avatar(receiver), el("span", { textContent: receiver })),
      ),
    ),
  );
  // Always start hidden so the record isn't on screen by surprise.
  $("#pairs").hidden = true;
  $("#toggle-record").textContent = "Show who got who";
  $("#toggle-record").setAttribute("aria-expanded", "false");
  $("#record").hidden = false;
}

function downloadRecord() {
  const { form, drawnAt } = load();
  const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [
    ["Giver", "Receiver", "Link sent", "Private link"].map(cell).join(","),
    ...recordRows().map((r) => [r.giver, r.receiver, r.sent ? "Yes" : "No", r.url].map(cell).join(",")),
  ];
  // BOM so Excel opens accented names correctly.
  const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const slug = (form?.event || "secret-santa").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const day = (drawnAt || new Date().toISOString()).slice(0, 10);
  const a = el("a", { href: URL.createObjectURL(blob), download: `${slug || "secret-santa"}-${day}.csv` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function updateProgress() {
  const { links } = load();
  const sent = links.filter((l) => l.sent).length;
  $("#sent-label").textContent = sent === links.length ? `All ${links.length} sent 🎉` : `${sent} of ${links.length} sent`;
  $("#sent-bar").style.width = `${(sent / links.length) * 100}%`;
  [...$("#links").children].forEach((li, i) => li.classList.toggle("is-sent", links[i].sent));
}

async function copy(text, button, done) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    prompt("Copy this:", text);
    return true;
  }
  const original = button.textContent;
  button.textContent = done;
  button.classList.add("done");
  setTimeout(() => {
    button.textContent = original;
    button.classList.remove("done");
  }, 1400);
  return true;
}

function load() {
  if (memory) return structuredClone(memory);
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    return {};
  }
}

function save(state) {
  memory = structuredClone(state);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage blocked (e.g. private mode): the app still works, it just won't remember.
  }
}

// --- Start (last, so every declaration above is initialized) -----------------

// Pasting a different link into the same tab only changes the hash, so re-render.
addEventListener("hashchange", () => location.reload());

const token = new URLSearchParams(location.hash.slice(1)).get("t");
if (token !== null) showReveal(token);
else showOrganizer();
