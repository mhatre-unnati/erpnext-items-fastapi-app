# ERPNext items app

Browser (frontend/) -> FastAPI (backend/main.py) -> ERPNext REST API. Test site only.

## Run
```
cd backend
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env             # then put your key and secret in .env
uvicorn main:app --reload --port 8000
```
Open http://127.0.0.1:8000 (the app) and http://127.0.0.1:8000/docs (auto-generated API docs, try each endpoint there).

If you open frontend/index.html with VS Code Live Server (port 5500) instead, it still works: app.js sends calls to port 8000 and the server allows it with CORS.

## Where to change things (backend/main.py, top of file)
- DEFAULTS["Item"]: the values the server adds to every item.
- ERP_HSN_FIELD in .env: the HSN field name on your ERPNext (default gst_hsn_code). If the Items tab shows "Field not permitted in query", this is the one to fix.
- WRITE_HOST: POSTs are blocked unless ERP_BASE_URL is this host (erptest.aoplus.in).
- The item group "Products" must exist on the test site, or ERPNext will reject the item.

## Upload file
Columns: item_code, item_name, hsn_code (optional: item_group, stock_uom, is_stock_item). .xlsx or .csv, max 200 rows. The page previews first; nothing is posted until you click Import.
# erpnext-frontend-fastapi
