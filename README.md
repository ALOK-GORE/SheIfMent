# SheIfMent

A full-stack inventory management application built with **FastAPI**, **SQLAlchemy**, **Alembic**, and **PostgreSQL (Neon)** on the backend, paired with a **React + TypeScript + Tailwind CSS** frontend deployed on **Vercel** and **Render**.

## Demo Account (For Quick Review)

Anyone reviewing the live app can sign in immediately with the pre-populated demo account (14 sample products across 4 categories and 6 tags):

- **Email:** `demo@sheifment.test`
- **Password:** `Demo@1234`

Newly registered accounts always start with a completely empty inventory (`0` products, `0` categories, `0` tags) and are strictly isolated from other users' data.

## Key Features

- **Authentication & Security:** Email/password registration and login with **Argon2** password hashing (`app/auth.py`, `app/routers/auth.py`) and **JWT Bearer** authentication (`app/dependencies.py`).
- **Per-User Inventory Isolation:** Every product, category, and tag is scoped to its owning user (`user_id` foreign keys and per-user unique constraints), preventing cross-account access.
- **Full Inventory CRUD:** Create, view, update, and delete products, categories, and many-to-many product tags (`app/routers/products.py`, `app/routers/categories.py`, `app/routers/tags.py`).
- **Search, Filtering & Pagination:** Case-insensitive search across product name, description, category, and tags, plus filtering by category and maximum price, with `skip`/`limit` pagination.
- **Validation & Migrations:** Strict Pydantic request/response schemas with consistent HTTP status codes (`401`, `404`, `409`, `422`), managed with **Alembic** migrations (`alembic/`) and idempotent startup bootstrap (`app/database.py`, `seed.py`).
- **Automated Testing & CI:** **16 Pytest integration tests** covering auth, CRUD, search, pagination, and per-user isolation (`tests/`), wired into **GitHub Actions** (`.github/workflows/tests.yml`), plus **10 TypeScript unit tests** for frontend validation and auth helpers (`src/lib/*.test.ts`).
- **Responsive Frontend UI:** Clean Inventory Catalog, Categories & Tags manager, Overview & API reference view, light/dark theme toggle, and automatic retry on transient network errors (`src/`).

## Tech Stack

- **Backend:** Python 3.12, FastAPI, SQLAlchemy 2, Alembic, Pydantic, PyJWT, Argon2 (`pwdlib`), Psycopg 3
- **Database:** PostgreSQL (Neon Serverless / local PostgreSQL)
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, Lucide Icons
- **Deployment & CI:** Render (FastAPI), Vercel (React/Vite), GitHub Actions

## Running the FastAPI Backend Locally

1. Create and activate a virtual environment:

   ```bash
   python -m venv .venv
   source .venv/bin/activate  # Windows: .venv\Scripts\activate
   ```

2. Install Python dependencies:

   ```bash
   python -m pip install -r requirements.txt
   ```

3. Create a `.env` file with your PostgreSQL / **Neon** connection string and JWT settings:

   ```env
   DATABASE_URL=postgresql://USER:PASSWORD@YOUR-NEON-HOST.neon.tech/neondb?sslmode=require
   JWT_SECRET_KEY=replace-with-a-long-random-secret
   JWT_ALGORITHM=HS256
   ACCESS_TOKEN_EXPIRE_MINUTES=30
   CORS_ORIGINS=http://localhost:3000,http://localhost:5173
   ```

   `app/database.py` and `alembic/env.py` automatically normalize standard `postgresql://` / `postgres://` URLs to `postgresql+psycopg://` for `psycopg` v3.

4. Apply Alembic migrations and seed the demo reviewer account (optional — FastAPI also runs startup bootstrap automatically):

   ```bash
   alembic upgrade head
   python seed.py --ensure-demo
   ```

5. Start the FastAPI server:

   ```bash
   uvicorn app.main:app --reload
   ```

   - Swagger UI: `http://127.0.0.1:8000/docs`
   - ReDoc: `http://127.0.0.1:8000/redoc`
   - Health check: `http://127.0.0.1:8000/health`

6. Run backend tests (16 Pytest tests):

   ```bash
   python -m pytest -v
   ```

## Running the Frontend Locally

```bash
npm install
npm run dev
```

- To connect the React frontend directly to your local or hosted FastAPI server, set `VITE_API_BASE_URL=http://127.0.0.1:8000` (or your Render API URL).
- When `VITE_API_BASE_URL` is not set, `server.ts` serves the React app alongside a local Express mirror of the SheIfMent API on port `3000`.
- Run frontend type-checking, linting, and unit tests:

  ```bash
  npm run lint
  npx tsx --test src/lib/validation.test.ts src/lib/auth-crypto.test.ts
  ```

## Production Deployment (Render + Vercel + Neon)

- **Backend (Render):** Uses `render.yaml` (`alembic upgrade head && python seed.py --ensure-demo && uvicorn app.main:app --host 0.0.0.0 --port $PORT --proxy-headers --forwarded-allow-ips='*'`). Set `DATABASE_URL`, `JWT_SECRET_KEY`, and `CORS_ORIGINS` (your Vercel URL) in Render's environment variables.
- **Frontend (Vercel):** Uses `vercel.json` (Vite build to `dist/`). Set `VITE_API_BASE_URL` to your Render service URL.

