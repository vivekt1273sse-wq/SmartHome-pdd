# SmartHome — 100% Software-Based Virtual Smart Home & AI Automation Suite

SmartHome simulates virtual home devices, AI-driven automation rules, real-time room control across web & mobile, and daily/weekly/monthly energy analytics.

## Tech Stack
- **Web Application**: React.js + Vite + Chart.js (`web/`)
- **Mobile Application**: React Native + Expo (`mobile/`)
- **Backend**: Node.js + Express.js (`backend/`)
- **Database & Auth**: Supabase (`supabase/schema.sql`) + Resend transactional email (`backend/src/services/emailService.js`)
- **AI Automation**: Python AI Engine (`ai-engine/engine.py`, `ai-engine/server.py`) with automatic Node.js fallback if Python is offline

## 4 Key Features
1. **Virtual Smart Home Device Simulation**: Lights, fans, AC, Smart TVs, and Smart Door Locks with ON/OFF controls, brightness/temp/speed/volume sliders, live wattage draw, and room thermal modeling.
2. **AI-Based Home Automation**: Python engine evaluating room occupancy, inactivity thresholds, quiet hours, Away/Eco modes, and 24h time schedules.
3. **Smart Home Dashboard & Remote Control**: Real-time SSE updates, room management (`Hall`, `Bedroom`, `Kitchen`, `Bathroom`, plus custom rooms), and synchronized React.js + React Native clients.
4. **Energy Consumption Simulation & Analytics**: Chart.js Daily/Weekly/Monthly reports, room & device breakdowns, electricity cost estimation, AI energy-saving suggestions, and Resend email reports.

## Quick Start

### 1. Backend (`Node.js + Express.js`)
```bash
cd backend
npm install
# Optional: copy .env.example to .env and add SUPABASE_* and RESEND_API_KEY
npm start
```
Runs on `http://localhost:4000`. Without `.env` keys, it automatically starts in **Local Simulation / Demo Mode** pre-seeded with `Hall`, `Bedroom`, `Kitchen`, `Bathroom`, virtual devices, AI rules, and 30 days of energy telemetry.

### 2. Python AI Automation Engine
```bash
cd ai-engine
python server.py
```
Runs on `http://127.0.0.1:5001`.

### 3. Web Application (`React.js + Chart.js`)
```bash
cd web
npm install
npm run dev
```
Runs on `http://localhost:5173`.

### 4. Mobile Application (`React Native / Expo`)
```bash
cd mobile
npm install
npx expo start
```

### 5. Supabase Database Setup (Optional Cloud Mode)
1. Create a Supabase project and run [`supabase/schema.sql`](./supabase/schema.sql) in the SQL Editor.
2. Populate `backend/.env` with `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `RESEND_API_KEY`.
