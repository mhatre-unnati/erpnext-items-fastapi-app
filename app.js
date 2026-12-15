
// When served by FastAPI (port 8000), calls are same-origin.
const API = window.API_BASE ?? (location.port === "8000" ? "" : "http://127.0.0.1:8000");

const $ = (s) => document.querySelector(s);

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};

// ---------------- API REQUEST LOG ----------------

function logCall(method, path, status, ms, req, res) {
  const good = status >= 200 && status < 300;

  $("#log").prepend(
    el("details", {},
      el("summary", {},
        el("b", { className: "m " + method, textContent: method }),
        ` ${path} `,
        el("span", {
          className: good ? "ok" : "bad",
          textContent: String(status || "no reply")
        }),
        ` ${ms} ms`
      ),
      el("pre", {
        textContent:
          "Request: " +
          (req === undefined ? "(none)" : JSON.stringify(req, null, 2)) +
          "\n\nResponse: " +
          JSON.stringify(res, null, 2)
      })
    )
  );

  while ($("#log").children.length > 25) {
    $("#log").lastChild.remove();
  }
}

// ---------------- API FUNCTION ----------------

async function api(method, path, { body, form } = {}) {
  const init = {
    method,
    headers: {}
  };

  if (body) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }

  if (form) init.body = form;

  const t = performance.now();

  let status = 0;
  let res = null;

  try {
    const r = await fetch(API + path, init);
    status = r.status;
    res = await r.json();
  } catch {
    // Network error or non-JSON response
  }

  logCall(
    method,
    path,
    status,
    Math.round(performance.now() - t),
    body ?? (form ? "(file upload)" : undefined),
    res
  );

  if (!res) {
    throw new Error(
      status
        ? `Unexpected response (${status}).`
        : "Cannot reach the API. Is the server running?"
    );
  }

  if (!res.ok) {
    throw new Error(res.error || `Request failed (${status}).`);
  }

  return res.data;
}

// ---------------- CONNECTION STATUS ----------------

function setStatus(state, text) {
  $("#status").dataset.state = state;
  $("#status span").textContent = text;
}

async function checkHealth() {
  setStatus("checking", "Checking connection");

  try {
    const d = await api("GET", "/api/health");

    if (d.erpnext_connected) {
      setStatus(
        "ok",
        `Connected to ${d.erpnext_host} as ${d.erpnext_user}`
      );
    } else {
      setStatus("bad", d.detail || "ERPNext is not reachable");
    }
  } catch (e) {
    setStatus("bad", e.message);
  }
}

// ---------------- TABS ----------------

let stale = true;

document.querySelectorAll("[role=tab]").forEach((button) => {
  button.onclick = () => {
    document.querySelectorAll("[role=tab]").forEach((tab) => {
      tab.setAttribute("aria-selected", tab === button);
    });

    ["view", "add", "upload", "purchase", "sales"].forEach((id) => {
      $("#" + id).hidden = id !== button.dataset.tab;
    });

    if (button.dataset.tab === "view" && stale) {
      loadItems();
    }
  };
});

// ---------------- ITEMS LIST ----------------

let page = 1;

async function loadItems(p = page) {
  $("#count").textContent = "Loading";

  try {
    const d = await api(
      "GET",
      `/api/items?page=${p}&page_size=20`
    );

    page = d.page;
    stale = false;

    $("#table").replaceChildren(
      el("thead", {},
        el("tr", {},
          ...d.columns.map((c) =>
            el("th", { textContent: c.label })
          )
        )
      ),
      el("tbody", {},
        ...d.rows.map((r) =>
          el("tr", {},
            ...d.columns.map((c) =>
              el("td", { textContent: r[c.key] ?? "" })
            )
          )
        )
      )
    );

    $("#count").textContent = d.total
      ? `${d.total} items`
      : "No items yet. Add one from the Add item tab.";

    $("#pageinfo").textContent =
      `Page ${d.page} of ${d.total_pages}`;

    $("#prev").disabled = d.page <= 1;
    $("#next").disabled = d.page >= d.total_pages;

  } catch (e) {
    $("#count").textContent = e.message;
  }
}

$("#prev").onclick = () => loadItems(page - 1);
$("#next").onclick = () => loadItems(page + 1);
$("#refresh").onclick = () => loadItems(1);

// ---------------- ADD ITEM ----------------

$("#form").onsubmit = async (ev) => {
  ev.preventDefault();

  const f = ev.target;
  const msg = $("#formmsg");
const v = Object.fromEntries(
  [...new FormData(f)].map(([k, x]) => [k, x.trim()])
);

if (v.hsn_code === "OTHER") {
  alert("Please select a valid HSN code from the dropdown.");
  return;
}

  let bad = false;

  for (const k of ["item_code", "item_name", "hsn_code"]) {
    const small = f[k].parentElement.querySelector("small");

    const err = !v[k]
      ? "Required"
      : k === "hsn_code" && !/^(\d{6}|\d{8})$/.test(v[k])
        ? "Enter 6 or 8 digits, numbers only"
        : "";

    small.textContent = err || small.dataset.hint;
    small.className = err ? "err" : "";

    bad ||= !!err;
  }

  if (bad) return;

  const btn = f.querySelector("button");

  btn.disabled = true;
  msg.className = "";
  msg.textContent = "Adding";

  try {
    const d = await api("POST", "/api/items", {
      body: v
    });

    msg.className = "ok";
    msg.textContent = `Added ${d.item_code}.`;

    f.reset();
    stale = true;

  } catch (e) {
    msg.className = "bad";
    msg.textContent = e.message;
  }

  btn.disabled = false;
};

// ---------------- ITEM FILE UPLOAD ----------------

let chosen = null;

$("#tpl").href = API + "/api/items/template";

const LABEL = {
  valid: "Ready",
  invalid: "Invalid",
  skipped: "Skipped",
  created: "Created",
  failed: "Failed"
};

function showRows(rows) {
  $("#uptable").replaceChildren(
    el("thead", {},
      el("tr", {},
        ...[
          "Row",
          "Item code",
          "Item name",
          "HSN code",
          "Status",
          "Note"
        ].map((h) => el("th", { textContent: h }))
      )
    ),
    el("tbody", {},
      ...rows.map((r) =>
        el("tr", {},
          el("td", { textContent: r.row }),
          el("td", { textContent: r.item_code }),
          el("td", { textContent: r.item_name }),
          el("td", { textContent: r.hsn_code }),
          el("td", {},
            el("span", {
              className: "chip " + r.status,
              textContent: LABEL[r.status]
            })
          ),
          el("td", { textContent: r.reason })
        )
      )
    )
  );
}

const sendFile = (dry) => {
  const form = new FormData();
  form.append("file", chosen);

  return api(
    "POST",
    `/api/items/upload?dry_run=${dry}`,
    { form }
  );
};

$("#file").onchange = async (ev) => {
  chosen = ev.target.files[0];

  $("#confirm").hidden = true;
  $("#uptable").replaceChildren();

  if (!chosen) return;

  $("#upmsg").className = "";
  $("#upmsg").textContent = "Checking file";

  try {
    const d = await sendFile(true);
    const s = d.summary;

    showRows(d.rows);

    $("#upmsg").textContent =
      `${s.total} rows: ${s.valid} ready, ${s.invalid} invalid, ${s.skipped} already in ERPNext (skipped).`;

    $("#confirm").textContent = `Import ${s.valid} items`;
    $("#confirm").disabled = s.valid === 0;
    $("#confirm").hidden = false;

  } catch (e) {
    $("#upmsg").className = "bad";
    $("#upmsg").textContent = e.message;
  }
};

$("#confirm").onclick = async () => {
  $("#confirm").disabled = true;

  $("#upmsg").className = "";
  $("#upmsg").textContent = "Importing";

  try {
    const d = await sendFile(false);
    const s = d.summary;

    showRows(d.rows);

    $("#confirm").hidden = true;
    stale = true;

    $("#upmsg").className = s.failed ? "bad" : "ok";

    $("#upmsg").textContent =
      `Created ${s.created}, skipped ${s.skipped}, failed ${s.failed}.`;

  } catch (e) {
    $("#upmsg").className = "bad";
    $("#upmsg").textContent = e.message;
    $("#confirm").disabled = false;
  }
};

// ---------------- INVOICE ITEM ROWS ----------------

document.querySelectorAll(".add-line").forEach((button) => {
  button.addEventListener("click", () => {
    const container = $("#" + button.dataset.target);

    const row = container
      .querySelector(".invoice-line")
      .cloneNode(true);

    row.querySelectorAll("input").forEach((input) => {
      input.value = "";
    });

    row.querySelector(".remove-line").disabled = false;

    container.append(row);
  });
});

// Remove invoice item row

document.addEventListener("click", (event) => {
  const button = event.target.closest(".remove-line");

  if (!button || button.disabled) return;

  button.closest(".invoice-line").remove();
});

// ---------------- PURCHASE AND SALES INVOICES ----------------

async function submitInvoice(
  form,
  endpoint,
  partyField,
  messageId
) {
  const msg = $("#" + messageId);

  const submitButton = form.querySelector(
    'button[type="submit"]'
  );

  const formData = new FormData(form);

  const lines = [
    ...form.querySelectorAll(".invoice-line")
  ].map((row) => ({
    item_code: row.querySelector('[name="item_code"]').value.trim(),
    qty: Number(row.querySelector('[name="qty"]').value),
    rate: Number(row.querySelector('[name="rate"]').value)
  }));

  const payload = {
    [partyField]: String(
      formData.get(partyField) || ""
    ).trim(),

    company: String(
      formData.get("company") || ""
    ).trim(),

    posting_date: formData.get("posting_date"),
    due_date: formData.get("due_date"),

    items: lines
  };

  // Validate invoice details

  if (
    !payload[partyField] ||
    !payload.company ||
    !payload.posting_date ||
    !payload.due_date ||
    lines.length === 0 ||
    lines.some((item) =>
      !item.item_code ||
      !Number.isFinite(item.qty) ||
      item.qty <= 0 ||
      !Number.isFinite(item.rate) ||
      item.rate < 0
    )
  ) {
    msg.className = "bad";

    msg.textContent =
      "Please complete all invoice details. Quantity must be greater than zero and rate cannot be negative.";

    return;
  }

  submitButton.disabled = true;

  msg.className = "";
  msg.textContent = "Creating draft invoice...";

  try {
    const result = await api(
      "POST",
      endpoint,
      { body: payload }
    );

    msg.className = "ok";

    msg.textContent =
      `${result.status || "Draft"} created successfully: ${result.invoice_name || "Invoice saved in ERPNext"}`;

    form.reset();

    // Keep only the first invoice item row

    const container = form.querySelector(".invoice-lines");

    const rows = [
      ...container.querySelectorAll(".invoice-line")
    ];

    rows.slice(1).forEach((row) => row.remove());

    const firstRemove = container.querySelector(".remove-line");

    if (firstRemove) {
      firstRemove.disabled = true;
    }

  } catch (error) {
    msg.className = "bad";
    msg.textContent = error.message;

  } finally {
    submitButton.disabled = false;
  }
}

// ---------------- PURCHASE INVOICE FORM ----------------

$("#purchaseForm").addEventListener("submit", (event) => {
  event.preventDefault();

  submitInvoice(
    event.currentTarget,
    "/api/purchase-invoices",
    "supplier",
    "purchaseMsg"
  );
});

// ---------------- SALES INVOICE FORM ----------------

$("#salesForm").addEventListener("submit", (event) => {
  event.preventDefault();

  submitInvoice(
    event.currentTarget,
    "/api/sales-invoices",
    "customer",
    "salesMsg"
  );
});

// ---------------- INITIALIZE APPLICATION ----------------

document.querySelectorAll("small[data-hint]").forEach((s) => {
  s.textContent = s.dataset.hint;
});

$("#status").onclick = checkHealth;

checkHealth();
loadItems();
