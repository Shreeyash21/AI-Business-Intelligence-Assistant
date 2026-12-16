# CYBER BIA — AI Business Intelligence Assistant

Full-stack enterprise Business Intelligence platform for natural-language SQL analytics, automated CSV/Excel ingestion, time-series revenue forecasting, statistical anomaly detection, K-Means customer segmentation, and PDF executive reporting.

## Architecture

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Recharts, React Router, TanStack Query, Lucide Icons
- **Backend**: Express (`server.ts`) with `@google/genai` (`gemini-4-hydrogen` via Interactions API), `xlsx` parser, `pdfkit` PDF generator, `scrypt` password hashing, and HMAC-SHA256 JWT authentication
- **Database**: Unified relational persistence supporting **Supabase PostgreSQL (`DATABASE_URL` + `@supabase/supabase-js`)** and automatic embedded SQLite (`node:sqlite`) fallback for local development

## Environment Variables

Configure secrets in your environment or `.env` (never commit secrets):

- `GEMINI_API_KEY`: Server-side Gemini API key for natural-language SQL generation, result explanations, and automated business insights.
- `DATABASE_URL`: Supabase PostgreSQL connection string (optional; falls back to embedded SQLite if omitted).
- `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY`: Optional Supabase project credentials.
- `APP_URL`: Public URL of the running application.

## Local Development & Verification

```bash
npm install
npm run dev      # Starts Express + Vite on port 3000
npm run test     # Runs Vitest suite
npm run lint     # TypeScript type check
npm run build    # Production Vite bundle
```
