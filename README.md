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

Open http://localhost:3100 and sign in with the `ADMIN_USERNAME` / `ADMIN_PASSWORD` you set in `backend/.env` (the account is created on first start). Change the password after first sign-in in any shared environment.

## Configuration

`backend/.env` (template in `backend/.env.example`):

| Variable | Purpose |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | PostgreSQL connection (`esp32_sensor`) |
| `DB_SYNC` | `true` syncs the schema from entities automatically. Set it to `false` in production and use migrations. |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | Signing key and session lifetime for access tokens |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_EMAIL` | Admin account, created only when the `users` table is empty |
| `INGEST_API_KEY` | Shared key for the optional HTTP ingest endpoint (`X-Device-Key` header) |
| `CREDENTIALS_ENCRYPTION_KEY` | 64-hex-char key used to encrypt stored MQTT broker passwords. Keep it stable. |
| `CORS_ORIGIN` | Allowed browser origin(s) |

`frontend/.env.local`: `BACKEND_URL=http://localhost:4000/api/v1` (server-side only) and `NEXT_PUBLIC_LIVE_URL=http://localhost:4000` (Socket.IO endpoint the browser connects to).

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
| POST | `/devices/:id/on`, `/devices/:id/off` (`:id` = UUID or hardware id) → publishes `{"device_id","command":"TURN_ON"\|"TURN_OFF","message_id","timestamp","source":"dashboard"}` to the command topic, 202 | JWT |
| POST | `/devices/:id/restart` → publishes `{"command":"RESTART",…,"source":"dashboard"}`; the C++ firmware acknowledges on `<base>/ack` (`"status":"SUCCESS"`), publishes OFFLINE, reboots and comes back ONLINE, 202 | JWT, admin |
| POST | `/devices/:id/leds/:led/on\|off` (`red`, `green`, `blue`, `white`) → `{"command":"LED","led":"white","state":"ON"}`; MANUAL mode only, the firmware rejects it in AUTO / SENSOR mode, 202 | JWT |
| POST | `/devices/:id/led-mode/manual\|auto\|sensor` → `{"command":"SET_MODE","mode":"AUTO"}`; MANUAL = LEDs follow their switches (default, all off at boot), AUTO = chase loop, SENSOR = reserved (no logic yet). All LEDs go off on a change; the device reports `mode` + `leds` in its heartbeat and acks, 202 | JWT |
| PUT | `/devices/:id/benchmarks` `{"temperature": 25.5, "humidity": 60}` (null clears, missing keeps) → saved on the device record and sent as `{"command":"SET_BENCHMARKS",…}`; the firmware keeps them in flash and, in SENSOR mode, blinks red/green (temperature above/below) and blue/white (humidity above/below). Re-sent automatically when the device's heartbeat reports different values, 200 | JWT |
| GET | `/telemetry/series?range=1h\|6h\|24h\|7d&deviceId=` | JWT |
| GET | `/telemetry/latest?limit=` | JWT |
| GET | `/telemetry/storage?deviceId=` (row count, oldest/newest) | JWT |
| GET | `/telemetry/purge-preview?count=&deviceId=` | JWT |
| POST | `/telemetry/purge-oldest` `{count, deviceId?}`: deletes the N oldest readings | JWT, admin |
| POST | `/telemetry/ingest` | `X-Device-Key` |
| POST | `/devices/:id/exec` `{code, timeoutMs?}`: remote REPL over MQTT, waits for the device's reply (504 if none) | JWT, admin |
| GET | `/serial/ports`: USB serial ports on the API host | JWT, admin |
| WS | Socket.IO `/serial`: `open {port}`, `input`, `close` → `output`, `status` (runs `mpremote connect <port> repl`) | ticket, admin |
| GET | `/alerts?status=active\|all`, `/alerts/rules` | JWT |
| PATCH | `/alerts/:id/acknowledge` | JWT |
| GET/POST/PATCH/DELETE | `/mqtt/connections[/:id]` | JWT |
| POST | `/mqtt/connections/:id/enabled/:true\|false` | JWT |
| POST | `/mqtt/test` | JWT |
| POST | `/mqtt/commands` | JWT |
| POST | `/auth/socket-ticket` | JWT (60 s ticket for Socket.IO) |
| GET | `/health` | public |

### Adding a device (MQTT)

After signing in, open **Device setup → Add device** and enter:

- **Device** – the `device_id` your firmware puts in its payloads (e.g. `ESP32-001`), a display name, type and zone.
- **MQTT broker** – protocol (`mqtt`, `mqtts`, `ws`, `wss`), host, port, a **unique** client ID (not the ESP32's own), username and password, SSL/TLS and certificate options, MQTT version, timeouts and reconnect settings.
- **Topics** – one or more subscribe topics (wildcards `+`/`#` allowed), QoS, and an optional command topic such as `devices/{device_id}/cmd` that enables the LED and power controls.

Use **Test connection** to check the settings before saving. Broker passwords are stored AES-256-GCM encrypted (key: `CREDENTIALS_ENCRYPTION_KEY`) and never sent back to the browser.

Data path: ESP32 → MQTT broker → NestJS (MQTT.js, one client per device) → PostgreSQL + Socket.IO `/live` → dashboard. Telemetry messages (with `temperature`/`humidity`) are stored and checked against alert rules, and status messages (`status`: `ONLINE`/`OFFLINE`, ideally sent as the MQTT Last Will) update the device status.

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

## Device console: remote REPL over Wi-Fi (MQTT)

**Dashboard → Device console → Over Wi-Fi (MQTT)** runs MicroPython code inside the ESP32 without a cable.
The API publishes `{"device_id","command":"EXEC","code","message_id","source":"dashboard"}` to the device's
command topic; the firmware handler `firmware/micropython/remote_repl.py` runs it (variables persist between
commands) and replies on `<base>/repl` with `{"command":"EXEC","message_id","ok","result","output","error","ms"}`.
Copy `remote_repl.py` to the board and call `remote_repl.handle(client, DEVICE_ID, topic, msg)` first in your
MQTT callback (see the file's header). Anyone able to publish to the command topic can run code, so keep broker ACLs strict.

## Device console (MicroPython REPL over USB)

**Dashboard → Device console** runs `mpremote connect <port> repl` on the machine that runs the API
and streams the REPL into the browser (xterm.js). Type in the terminal directly, or use the
instruction box (Enter sends, Shift+Enter adds a line; multi-line code is sent in paste mode).

- The ESP32 must be plugged into the API host over USB and run MicroPython firmware.
- One session at a time; it is shared by all admins on the page and closes 1 minute after the last viewer leaves.
- Admin only. The port must look like `/dev/cu.*`, `/dev/tty.*`, `/dev/ttyUSB*`, `/dev/ttyACM*` or `COM*`; mpremote is started without a shell.
- Install mpremote once: `cd backend && python3 -m venv tools/.venv && tools/.venv/bin/pip install mpremote`.
