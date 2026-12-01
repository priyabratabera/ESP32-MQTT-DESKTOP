# SensorOps — ESP32 Fleet Intelligence

An IoT monitoring platform for ESP32 sensor networks.

| Layer | Stack |
|---|---|
| Frontend | Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS · Recharts |
| Backend | NestJS 11 · TypeORM · Passport JWT · class-validator · Helmet · rate limiting |
| Database | PostgreSQL (`esp32_sensor`) |
| Device | ESP32 Arduino sketch posting JSON over HTTP (`firmware/`) |

```
esp32-dashboard/
├── backend/    NestJS REST API  → http://localhost:4000/api/v1
├── frontend/   Next.js console  → http://localhost:3100
└── firmware/   ESP32 sample client
```

## Quick start

Prerequisites: Node.js 20+ and PostgreSQL 14+ running on `localhost:5432`, with a database named `esp32_sensor`.

```bash
# 1. API (creates the tables and the admin account on first boot; no sample data is created)
cd backend
npm install
npm run start:dev          # or: npm run build && npm run start:prod

# 2. Web console (in a second terminal)
cd frontend
npm install
npm run dev                # or: npm run build && npm start
```

Open http://localhost:3100 and sign in with **admin / admin@123**.

## Configuration

`backend/.env` (template in `backend/.env.example`):

| Variable | Purpose |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | PostgreSQL connection (`esp32_sensor`) |
| `DB_SYNC` | `true` syncs the schema from entities automatically. Set it to `false` in production and use migrations. |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | Signing key and session lifetime for access tokens |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_EMAIL` | Admin account, created only when the `users` table is empty |
| `INGEST_API_KEY` | Shared key that devices send in the `X-Device-Key` header |
| `CORS_ORIGIN` | Allowed browser origin(s) |

`frontend/.env.local`: `BACKEND_URL=http://localhost:4000/api/v1` (read on the server only).

## Architecture notes

- **Auth (backend-for-frontend):** the browser posts its credentials to the Next.js route `/api/auth/login`. That route calls NestJS and stores the JWT in an **httpOnly, SameSite=Lax** cookie, so browser JavaScript never sees the token. Every data call goes through `/api/proxy/*`, which attaches `Authorization: Bearer …`. Next.js middleware protects `/dashboard/*`.
- **API security:** a global JWT guard (routes opt out with `@Public()`), bcrypt (cost 12) password hashes, constant-time login responses, `helmet`, strict DTO validation (whitelist + forbid unknown fields), rate limiting (10 logins per minute and 300 requests per minute overall), and a timing-safe check of the device key.
- **Telemetry:** readings go to `sensor_readings`, indexed on `(device_id, recorded_at)`. Chart series are bucketed in SQL with `date_bin`. Each reading is checked against the alert rules (temperature, humidity, CO₂, battery, RSSI). An open alert blocks duplicates until someone acknowledges it. A cron job marks devices that have not reported for 2 minutes as offline.

### REST endpoints (`/api/v1`)

| Method | Path | Auth |
|---|---|---|
| POST | `/auth/login` | public (rate-limited) |
| GET | `/auth/me` | JWT |
| GET | `/dashboard/summary` | JWT |
| GET | `/devices`, `/devices/:id` | JWT |
| GET | `/telemetry/series?range=1h\|6h\|24h\|7d&deviceId=` | JWT |
| GET | `/telemetry/latest?limit=` | JWT |
| POST | `/telemetry/ingest` | `X-Device-Key` |
| GET | `/alerts?status=active\|all`, `/alerts/rules` | JWT |
| PATCH | `/alerts/:id/acknowledge` | JWT |
| GET | `/health` | public |

### Registering a device

The app has no sample data. Until a device-management API exists, register each board directly in PostgreSQL:

```sql
INSERT INTO devices (hardware_id, name, type, location, zone)
VALUES ('ESP32-0001', 'Server Room Climate', 'environmental', 'HQ · Floor B1', 'Data Center');
-- type: environmental | air_quality | power | gateway
```

### Connecting a real ESP32

Flash `firmware/esp32_sensor_client/esp32_sensor_client.ino` after setting your Wi-Fi details, the API URL, `INGEST_API_KEY` and the `hardware_id` you registered. You can also test from a shell:

```bash
curl -X POST http://localhost:4000/api/v1/telemetry/ingest \
  -H "Content-Type: application/json" -H "X-Device-Key: <INGEST_API_KEY>" \
  -d '{"hardwareId":"ESP32-0001","temperature":24.6,"humidity":48.2}'
```


## Production checklist

- Set `NODE_ENV=production`, set a fresh `JWT_SECRET` and `INGEST_API_KEY`, and change the admin password.
- Set `DB_SYNC=false` and manage the schema with TypeORM migrations.
- Serve both apps behind TLS (the session cookie gets `Secure` automatically in production).
- Use a least-privilege database role instead of `postgres`.
