def create_purchase_invoice(invoice: PurchaseInvoiceIn):
    payload = {
        "supplier": invoice.supplier.strip(),
        "company": invoice.company.strip(),
        "posting_date": invoice.posting_date.isoformat(),
        "due_date": invoice.due_date.isoformat(),
        "items": [item.model_dump() for item in invoice.items],
    }
    return _create_invoice("Purchase Invoice", payload)


@app.post("/api/sales-invoices")
def create_sales_invoice(invoice: SalesInvoiceIn):
    payload = {
        "customer": invoice.customer.strip(),
        "company": invoice.company.strip(),
        "posting_date": invoice.posting_date.isoformat(),
        "due_date": invoice.due_date.isoformat(),
        "items": [item.model_dump() for item in invoice.items],
    }
    return _create_invoice("Sales Invoice", payload)


def read_file(file: UploadFile):
    name, content = (file.filename or "").lower(), file.file.read(MAX_BYTES + 1)
    if len(content) > MAX_BYTES:
        raise ApiError(413, "File is larger than 2 MB.")
    try:
        if name.endswith(".csv"):
            df = pd.read_csv(io.BytesIO(content), dtype=str, keep_default_na=False, encoding="utf-8-sig")
        elif name.endswith(".xlsx"):
            df = pd.read_excel(io.BytesIO(content), dtype=str, keep_default_na=False)
        else:
            raise ApiError(415, "Upload a .xlsx or .csv file.")
    except ApiError:
        raise
    except Exception:
        raise ApiError(422, "Could not read the file. Check that it is a valid .xlsx or .csv.")
    df.columns = [ALIASES.get(c, c) for c in (re.sub(r"[\s\-]+", "_", str(c).strip().lower()) for c in df.columns)]
    df = df.loc[:, ~df.columns.duplicated()]
    missing = [c for c in REQUIRED if c not in df.columns]
    if missing:
        raise ApiError(422, "Missing column(s): " + ", ".join(missing) + ". Download the template for the expected columns.")
    df = df[df.apply(lambda r: any(str(v).strip() not in ("", "nan") for v in r), axis=1)]
    if df.empty:
        raise ApiError(422, "The file has no data rows.")
    if len(df) > MAX_ROWS:
        raise ApiError(422, f"The file has {len(df)} rows; the limit is {MAX_ROWS} per upload.")
    return df


def check_rows(df):
    out, seen = [], {}
    for idx, rec in df.iterrows():
        vals = {c: ("" if pd.isna(rec[c]) else str(rec[c]).strip()) for c in FILE_COLUMNS if c in df.columns}
        vals = {k: v for k, v in vals.items() if v or k in REQUIRED}
        e = {"row": int(idx) + 2, "item_code": vals.get("item_code", ""), "item_name": vals.get("item_name", ""),
             "hsn_code": vals.get("hsn_code", ""), "status": "invalid", "reason": ""}
        try:
            item = ItemIn(**vals)
        except ValidationError as exc:
            e["reason"] = fmt_errors(exc.errors()); out.append((e, None)); continue
        if item.item_code.lower() in seen:
            e["reason"] = f"Same item code as row {seen[item.item_code.lower()]}"; out.append((e, None)); continue
        seen[item.item_code.lower()] = e["row"]
        e.update(status="valid", item_code=item.item_code, item_name=item.item_name, hsn_code=item.hsn_code)
        out.append((e, item))
    return out


@app.post("/api/items/upload")
def upload_items(file: UploadFile = File(...), dry_run: bool = Query(False)):
    checked = check_rows(read_file(file))
    codes = [i.item_code for _, i in checked if i]
    with requests.Session() as s:
        existing = set()
        if codes:
            found = erp("GET", "/api/resource/Item", session=s, params={"fields": '["name"]', "limit_page_length": 0,
                        "filters": json.dumps([["item_code", "in", codes]])}).get("data", [])
            existing = {d["name"].lower() for d in found}
        rows = []
        for e, item in checked:
            if item is None:
                e["status"] = "invalid" if dry_run else "failed"
            elif item.item_code.lower() in existing:
                e.update(status="skipped", reason="Already exists in ERPNext")
            elif not dry_run:
                try:
                    erp("POST", "/api/resource/Item", body=build_payload(item), session=s)
                    e["status"] = "created"
                except ApiError as err:
                    e.update(status="skipped" if err.status == 409 else "failed",
                             reason="Already exists in ERPNext" if err.status == 409 else err.message)
            rows.append(e)
    keys = ["valid", "invalid", "skipped"] if dry_run else ["created", "skipped", "failed"]
    summary = {"total": len(rows), **{k: sum(r["status"] == k for r in rows) for k in keys}}
    log.info("Upload %s dry_run=%s %s", file.filename, dry_run, summary)
    return ok({"dry_run": dry_run, "summary": summary, "rows": rows})


@app.get("/api/items/template")
def template():
    buf = io.BytesIO()
    pd.DataFrame({"item_code": ["TEST-001", "TEST-002"], "item_name": ["Test item one", "Test item two"],
                  "hsn_code": ["998313", "85011020"]}).to_excel(buf, index=False, sheet_name="Items")
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                             headers={"Content-Disposition": 'attachment; filename="item_template.xlsx"'})


# Serve the frontend from the same server (same origin, so no CORS needed). Must stay last.
FRONTEND = Path(__file__).resolve().parent.parent / "frontend"
if FRONTEND.exists():
    app.mount("/", StaticFiles(directory=FRONTEND, html=True), name="frontend")
