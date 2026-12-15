import type { GeneratedAppOutput } from "@/lib/local-ai/providers";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function titleFromPrompt(prompt: string): string {
  const clean = prompt.trim().replace(/^create\s+a[n]?\s+/i, "").replace(/^build\s+a[n]?\s+/i, "");
  const words = clean.split(/\s+/).slice(0, 6).join(" ").replace(/[.,:;!?]+$/, "");
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "HYPER Starter App";
}

function detectTemplateKind(prompt: string): "kanban" | "store" | "booking" | "blog" | "dashboard" | "landing" {
  const p = prompt.toLowerCase();
  if (/\b(kanban|crm|pipeline|deals|board)\b/.test(p)) return "kanban";
  if (/\b(store|shop|cart|checkout|ecommerce|product)\b/.test(p)) return "store";
  if (/\b(hotel|resort|room|suite|stay|book|booking|appointment|clinic|calendar|slot)\b/.test(p)) return "booking";
  if (/\b(blog|markdown|article|author|post)\b/.test(p)) return "blog";
  if (/\b(dashboard|saas|analytics|metrics|table)\b/.test(p)) return "dashboard";
  return "landing";
}

function buildStarterFiles(prompt: string): { summary: string; files: { path: string; content: string }[] } {
  const kind = detectTemplateKind(prompt);
  const title = titleFromPrompt(prompt);
  const safeTitle = escapeHtml(title);
  const safePrompt = escapeHtml(prompt.trim());

  const stylesCss = `:root {
  color-scheme: light;
}
body {
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif;
}
.dark-mode {
  background-color: #0f172a !important;
  color: #f1f5f9 !important;
}
.dark-mode .surface-card {
  background-color: #1e293b !important;
  border-color: #334155 !important;
  color: #f1f5f9 !important;
}
.dark-mode .muted-text {
  color: #94a3b8 !important;
}
`;

  const templates: Record<typeof kind, { subtitle: string; htmlBody: string; appJs: string }> = {
    kanban: {
      subtitle: "Interactive deal pipeline with stage transitions and live revenue totals.",
      htmlBody: `
        <div class="grid gap-4 md:grid-cols-3" id="board"></div>
        <form id="deal-form" class="surface-card mt-6 flex flex-wrap gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <input id="deal-title" required placeholder="New deal name..." class="flex-1 min-w-[180px] rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500" />
          <input id="deal-value" type="number" min="100" step="100" value="2500" class="w-32 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500" />
          <button class="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">Add Deal</button>
        </form>`,
      appJs: `const STAGES = ["Lead", "Qualified", "Won"];
let deals = JSON.parse(localStorage.getItem("creable_demo_deals") || "null") || [
  { id: 1, title: "Acme Corp Renewal", value: 12000, stage: "Lead" },
  { id: 2, title: "Northwind Team Plan", value: 6400, stage: "Qualified" },
  { id: 3, title: "Globex Annual Suite", value: 18500, stage: "Won" },
];
function save() { localStorage.setItem("creable_demo_deals", JSON.stringify(deals)); }
function render() {
  const board = document.getElementById("board");
  board.innerHTML = STAGES.map((stage) => {
    const items = deals.filter((d) => d.stage === stage);
    const total = items.reduce((s, d) => s + d.value, 0);
    return \`<div class="surface-card rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div class="mb-3 flex items-center justify-between">
        <h2 class="font-semibold">\${stage}</h2>
        <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">$\${total.toLocaleString()}</span>
      </div>
      <div class="space-y-2.5">
        \${items.map((d) => \`<div class="rounded-xl border border-slate-100 bg-slate-50 p-3 text-slate-900">
          <div class="font-medium text-sm">\${d.title}</div>
          <div class="mt-1 flex items-center justify-between text-xs text-slate-500">
            <span>$\${d.value.toLocaleString()}</span>
            <button data-advance="\${d.id}" class="font-medium text-indigo-600 hover:underline">\${stage === "Won" ? "Reset" : "Move →"}</button>
          </div>
        </div>\`).join("") || '<p class="text-xs text-slate-400">No deals</p>'}
      </div>
    </div>\`;
  }).join("");
  board.querySelectorAll("[data-advance]").forEach((btn) => {
    btn.onclick = () => {
      const id = Number(btn.getAttribute("data-advance"));
      deals = deals.map((d) => d.id === id ? { ...d, stage: STAGES[(STAGES.indexOf(d.stage) + 1) % STAGES.length] } : d);
      save(); render();
    };
  });
}
document.getElementById("deal-form").onsubmit = (e) => {
  e.preventDefault();
  const title = document.getElementById("deal-title").value.trim();
  const value = Number(document.getElementById("deal-value").value) || 1000;
  if (!title) return;
  deals.push({ id: Date.now(), title, value, stage: "Lead" });
  document.getElementById("deal-title").value = "";
  save(); render();
};
render();`,
    },
    store: {
      subtitle: "Product catalogue with live cart counter and order summary.",
      htmlBody: `
        <div class="grid gap-6 lg:grid-cols-3">
          <div class="lg:col-span-2 grid gap-4 sm:grid-cols-2" id="products"></div>
          <aside class="surface-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm h-fit">
            <h2 class="text-base font-semibold">Your Cart (<span id="cart-count">0</span>)</h2>
            <div id="cart-items" class="mt-3 space-y-2 text-sm"></div>
            <div class="mt-4 flex items-center justify-between border-t border-slate-200 pt-3 font-semibold">
              <span>Total</span><span id="cart-total">$0</span>
            </div>
            <button id="checkout-btn" class="mt-4 w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-medium text-white hover:bg-indigo-700">Checkout</button>
            <p id="checkout-msg" class="mt-2 text-xs text-emerald-600 hidden">Order confirmed in demo mode!</p>
          </aside>
        </div>`,
      appJs: `const PRODUCTS = [
  { id: 1, name: "Studio Mechanical Keyboard", price: 149, tag: "Hardware" },
  { id: 2, name: "Minimal Desk Lamp", price: 79, tag: "Lighting" },
  { id: 3, name: "Merino Wool Desk Mat", price: 45, tag: "Accessories" },
  { id: 4, name: "USB-C Aluminum Hub", price: 65, tag: "Hardware" },
];
let cart = [];
function render() {
  document.getElementById("products").innerHTML = PRODUCTS.map((p) => \`
    <div class="surface-card rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col justify-between">
      <div>
        <span class="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">\${p.tag}</span>
        <h3 class="mt-2 font-semibold">\${p.name}</h3>
        <p class="mt-1 text-lg font-bold">$\${p.price}</p>
      </div>
      <button data-add="\${p.id}" class="mt-4 rounded-xl bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800">Add to cart</button>
    </div>\`).join("");
  document.getElementById("cart-count").textContent = String(cart.length);
  document.getElementById("cart-items").innerHTML = cart.length
    ? cart.map((c, idx) => \`<div class="flex justify-between"><span>\${c.name}</span><button data-rm="\${idx}" class="text-xs text-rose-500">Remove</button></div>\`).join("")
    : '<p class="muted-text text-slate-400">Cart is empty.</p>';
  document.getElementById("cart-total").textContent = "$" + cart.reduce((s, c) => s + c.price, 0);
  document.querySelectorAll("[data-add]").forEach((b) => {
    b.onclick = () => {
      const item = PRODUCTS.find((p) => p.id === Number(b.getAttribute("data-add")));
      if (item) { cart.push(item); render(); }
    };
  });
  document.querySelectorAll("[data-rm]").forEach((b) => {
    b.onclick = () => { cart.splice(Number(b.getAttribute("data-rm")), 1); render(); };
  });
}
document.getElementById("checkout-btn").onclick = () => {
  if (!cart.length) return;
  cart = [];
  document.getElementById("checkout-msg").classList.remove("hidden");
  render();
};
render();`,
    },
    booking: {
      subtitle: "Schedule appointments with live time-slot availability.",
      htmlBody: `
        <div class="grid gap-6 md:grid-cols-2">
          <div class="surface-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 class="font-semibold">Book an Appointment</h2>
            <form id="booking-form" class="mt-4 space-y-3">
              <input id="guest-name" required placeholder="Your full name" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900" />
              <select id="service-name" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900">
                <option>Initial Consultation (30m)</option>
                <option>Deep Strategy Session (60m)</option>
                <option>Follow-up Check-in (20m)</option>
              </select>
              <div class="flex flex-wrap gap-2" id="slots"></div>
              <button class="w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-medium text-white hover:bg-indigo-700">Confirm Booking</button>
            </form>
          </div>
          <div class="surface-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 class="font-semibold">Upcoming Bookings</h2>
            <div id="bookings-list" class="mt-4 space-y-2.5"></div>
          </div>
        </div>`,
      appJs: `const SLOTS = ["09:30 AM", "11:00 AM", "02:00 PM", "04:15 PM"];
let chosenSlot = SLOTS[0];
let bookings = JSON.parse(localStorage.getItem("creable_demo_bookings") || "null") || [
  { name: "Maya Patel", service: "Initial Consultation (30m)", slot: "10:00 AM" },
];
function render() {
  document.getElementById("slots").innerHTML = SLOTS.map((s) => \`
    <button type="button" data-slot="\${s}" class="rounded-full border px-3 py-1.5 text-xs font-medium \${chosenSlot === s ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-200 text-slate-700"}">\${s}</button>
  \`).join("");
  document.querySelectorAll("[data-slot]").forEach((b) => {
    b.onclick = () => { chosenSlot = b.getAttribute("data-slot"); render(); };
  });
  document.getElementById("bookings-list").innerHTML = bookings.map((b) => \`
    <div class="rounded-xl border border-slate-100 bg-slate-50 p-3 text-sm text-slate-900">
      <div class="font-medium">\${b.name}</div>
      <div class="text-xs text-slate-500">\${b.service} · \${b.slot}</div>
    </div>\`).join("");
}
document.getElementById("booking-form").onsubmit = (e) => {
  e.preventDefault();
  const name = document.getElementById("guest-name").value.trim();
  const service = document.getElementById("service-name").value;
  if (!name) return;
  bookings.unshift({ name, service, slot: chosenSlot });
  localStorage.setItem("creable_demo_bookings", JSON.stringify(bookings));
  document.getElementById("guest-name").value = "";
  render();
};
render();`,
    },
    blog: {
      subtitle: "Publish articles, filter by tag, and compose new posts.",
      htmlBody: `
        <div class="grid gap-6 lg:grid-cols-3">
          <div class="lg:col-span-2 space-y-4" id="posts"></div>
          <form id="post-form" class="surface-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm h-fit space-y-3">
            <h2 class="font-semibold">Write a Post</h2>
            <input id="post-title" required placeholder="Article title" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900" />
            <input id="post-tag" placeholder="Tag (e.g. engineering)" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900" />
            <textarea id="post-body" required rows="4" placeholder="Write your story..." class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900"></textarea>
            <button class="w-full rounded-xl bg-indigo-600 py-2 text-sm font-medium text-white hover:bg-indigo-700">Publish Post</button>
          </form>
        </div>`,
      appJs: `let posts = [
  { title: "Shipping Full-Stack Apps Faster", tag: "product", body: "Start with real customer workflows, keep iterations tight, and publish early." },
  { title: "Designing Clean Editorial Layouts", tag: "design", body: "Readable typography, generous spacing, and crisp contrast elevate every product." },
];
function render() {
  document.getElementById("posts").innerHTML = posts.map((p) => \`
    <article class="surface-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <span class="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">#\${p.tag || "general"}</span>
      <h2 class="mt-2 text-lg font-semibold">\${p.title}</h2>
      <p class="muted-text mt-1 text-sm text-slate-600">\${p.body}</p>
    </article>\`).join("");
}
document.getElementById("post-form").onsubmit = (e) => {
  e.preventDefault();
  posts.unshift({
    title: document.getElementById("post-title").value.trim(),
    tag: document.getElementById("post-tag").value.trim() || "update",
    body: document.getElementById("post-body").value.trim(),
  });
  e.target.reset();
  render();
};
render();`,
    },
    dashboard: {
      subtitle: "Live KPI metrics, searchable project table, and quick actions.",
      htmlBody: `
        <div class="grid gap-4 sm:grid-cols-3 mb-6">
          <div class="surface-card rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div class="muted-text text-xs text-slate-500">Monthly Active Users</div><div class="mt-1 text-2xl font-bold">14,820</div></div>
          <div class="surface-card rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div class="muted-text text-xs text-slate-500">Monthly Recurring Revenue</div><div class="mt-1 text-2xl font-bold">$48,300</div></div>
          <div class="surface-card rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div class="muted-text text-xs text-slate-500">Conversion Rate</div><div class="mt-1 text-2xl font-bold">4.9%</div></div>
        </div>
        <div class="surface-card rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-semibold">Recent Workspaces</h2>
            <input id="filter-input" placeholder="Filter rows..." class="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-900" />
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-left text-sm">
              <thead><tr class="border-b border-slate-200 text-xs text-slate-500"><th class="py-2">Workspace</th><th class="py-2">Plan</th><th class="py-2">Status</th></tr></thead>
              <tbody id="rows"></tbody>
            </table>
          </div>
        </div>`,
      appJs: `const ROWS = [
  { name: "Growth Analytics", plan: "Pro", status: "Active" },
  { name: "Customer Portal", plan: "Enterprise", status: "Active" },
  { name: "Billing Sync", plan: "Starter", status: "Review" },
  { name: "Partner API", plan: "Pro", status: "Active" },
];
function render(q = "") {
  const list = ROWS.filter((r) => r.name.toLowerCase().includes(q.toLowerCase()));
  document.getElementById("rows").innerHTML = list.map((r) => \`
    <tr class="border-b border-slate-100 last:border-0">
      <td class="py-2.5 font-medium">\${r.name}</td>
      <td class="py-2.5">\${r.plan}</td>
      <td class="py-2.5"><span class="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">\${r.status}</span></td>
    </tr>\`).join("");
}
document.getElementById("filter-input").oninput = (e) => render(e.target.value);
render();`,
    },
    landing: {
      subtitle: `Interactive preview generated from: "${safePrompt}"`,
      htmlBody: `
        <div class="grid gap-6 md:grid-cols-3 mb-8">
          <div class="surface-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h3 class="font-semibold">Fast Setup</h3><p class="muted-text mt-1 text-sm text-slate-600">Launch cleanly in minutes with structured defaults.</p></div>
          <div class="surface-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h3 class="font-semibold">Responsive UI</h3><p class="muted-text mt-1 text-sm text-slate-600">Crafted for desktop and mobile viewports alike.</p></div>
          <div class="surface-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h3 class="font-semibold">Live Waitlist</h3><p class="muted-text mt-1 text-sm text-slate-600">Capture early sign-ups below with instant feedback.</p></div>
        </div>
        <form id="waitlist-form" class="surface-card flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <input id="waitlist-email" type="email" required placeholder="you@company.com" class="flex-1 min-w-[200px] rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-900" />
          <button class="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-medium text-white hover:bg-indigo-700">Join Waitlist</button>
          <span id="waitlist-count" class="muted-text text-xs text-slate-500"></span>
        </form>`,
      appJs: `let count = Number(localStorage.getItem("creable_waitlist_count") || "128");
const countEl = document.getElementById("waitlist-count");
function sync() { countEl.textContent = count + " people on the waitlist"; }
document.getElementById("waitlist-form").onsubmit = (e) => {
  e.preventDefault();
  count += 1;
  localStorage.setItem("creable_waitlist_count", String(count));
  document.getElementById("waitlist-email").value = "";
  sync();
};
sync();`,
    },
  };

  const chosen = templates[kind];
  const indexHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body class="min-h-screen bg-slate-50 text-slate-900">
  <header class="border-b border-slate-200 bg-white/80 backdrop-blur">
    <div class="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
      <div class="font-semibold tracking-tight">${safeTitle}</div>
      <button id="theme-toggle" type="button" class="rounded-full border border-slate-200 px-3 py-1 text-xs font-medium hover:bg-slate-100">Toggle Dark</button>
    </div>
  </header>
  <main class="mx-auto max-w-5xl px-6 py-10">
    <section class="mb-8">
      <span class="inline-block rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">HYPER STUDIO Preview</span>
      <h1 class="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">${safeTitle}</h1>
      <p class="muted-text mt-2 text-base text-slate-600">${chosen.subtitle}</p>
    </section>
    ${chosen.htmlBody}
  </main>
  <script>
    document.getElementById("theme-toggle").onclick = () => document.body.classList.toggle("dark-mode");
  </script>
  <script src="./app.js"></script>
</body>
</html>
`;

  return {
    summary: `Generated a working "${title}" starter (${kind} template) with interactive client state.`,
    files: [
      { path: "index.html", content: indexHtml },
      { path: "styles.css", content: stylesCss },
      { path: "app.js", content: chosen.appJs },
    ],
  };
}

export function generateDemoAppFiles(prompt: string, existingFiles: Record<string, string>): GeneratedAppOutput {
  if (Object.keys(existingFiles).length === 0 || !existingFiles["index.html"]) {
    const starter = buildStarterFiles(prompt);
    return { ...starter, deletePaths: [] };
  }

  let html = existingFiles["index.html"];
  const safePrompt = escapeHtml(prompt.trim());
  const noteBlock = `\n    <section class="surface-card mt-6 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 text-sm text-indigo-950"><strong>Latest update:</strong> ${safePrompt}</section>`;
  if (html.includes("</main>")) {
    html = html.replace("</main>", `${noteBlock}\n  </main>`);
  } else {
    html += noteBlock;
  }

  return {
    summary: `Applied follow-up note ("${prompt.trim().slice(0, 80)}") to index.html.`,
    files: [{ path: "index.html", content: html }],
    deletePaths: [],
  };
}
