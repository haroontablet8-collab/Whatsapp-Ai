# Consultants Clinic Lahore - Deployment & Transfer Guide

This repository contains the complete, production-ready source code for the **Consultants Clinic** 24/7 Autonomous WhatsApp AI Receptionist & Multi-Doctor Clinical PA Portal.

---

## 🚀 Quick Setup (How Anyone Can Run This in 3 Minutes)

### 1. Prerequisites
- **Node.js** (v18 or higher): Download from [nodejs.org](https://nodejs.org/)
- A free **Google Gemini API Key** from [Google AI Studio](https://aistudio.google.com/)
- A free **Supabase PostgreSQL Database** from [supabase.com](https://supabase.com/)
- A running **Evolution API WhatsApp Instance** (Self-hosted on Docker or VPS)

### 2. Installation
Open a terminal in the project directory and run:
```bash
npm install
```

### 3. Environment Variables
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```
Fill in your credentials:
```env
# Google Gemini API Key
GEMINI_API_KEY=your_gemini_api_key_here

# WhatsApp Gateway (Evolution API)
EVOLUTION_URL=http://your-server-ip:8090
EVOLUTION_APIKEY=your_evolution_api_key_here
EVOLUTION_INSTANCE=consultants_clinic

# Supabase Cloud Database
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your_supabase_anon_key_here

# Port
PORT=3000
```

### 4. Database Setup (Supabase)
Run the queries in `supabase_schema.sql` inside the **SQL Editor** of your Supabase dashboard to create the tables:
- `doctors`
- `patients`
- `appointments`
- `chat_history`

### 5. Launch Locally
```bash
npm start
```
- **Public Clinic Website:** `http://localhost:3000`
- **Doctor & Staff Portal:** `http://localhost:3000/dashboard`
- **WhatsApp Webhook:** `http://localhost:3000/webhook`

---

## ☁️ Deploying to Vercel (Production 24/7 Free Cloud)

To deploy to Vercel with zero server management:
```bash
npx vercel --prod
```
Add the production environment variables in your Vercel Dashboard under **Settings > Environment Variables**:
- `GEMINI_API_KEY`
- `EVOLUTION_URL`
- `EVOLUTION_APIKEY`
- `EVOLUTION_INSTANCE`
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`

---

## 🔐 Doctor & Admin Portal Credentials

The dashboard at `/dashboard` supports role-scoped sessions:

| Account | Username | Default Password | Role / Scope |
| :--- | :--- | :--- | :--- |
| **Admin** | `Haroon` | `19471947` | Full clinic overview & all doctors |
| **Dr. Haroon** | `dr_haroon` | `haroon123` | Testing doctor (`03269956659`) |
| **Dr. Ayub Naich** | `dr_ayub` | `ayub123` | Gastroenterology |
| **Prof. Dr. Saqib Bajwa** | `dr_saqib` | `saqib123` | Psychiatry & Mental Health |
| **Dr. Safia Ashraf** | `dr_safia` | `safia123` | Diagnostic Radiology |
| **Dr. Rashid Mehmood** | `dr_rashid` | `rashid123` | General Surgery |
| **Dr. Amina Inayat** | `dr_amina` | `amina123` | Gynaecology & Oncology |
| **Dr. Suleman Amin** | `dr_suleman` | `suleman123` | Cardiology & Diabetes |
| **Dr. Arooj Anam** | `dr_arooj` | `arooj123` | Gynaecology Ultrasounds |
| **Dr. Iqra Shakoor** | `dr_iqra` | `iqra123` | Psychiatry & Counseling |

*(All passwords can be customized via `.env` or in `bot_server.js` under `DOCTOR_ACCOUNTS`)*

---

## 💰 Maximizing Free Tier AI (Zero Cost Strategy)

1. **Google AI Studio Free Tier:**
   - Model `gemini-flash-lite-latest` provides **1,500 requests per day (RPD)**, **15 requests per minute (RPM)**, and **1,000,000 tokens per minute (TPM)** completely 100% free with zero billing charges.
   - 1,500 messages per day equals ~45,000 WhatsApp messages per month—more than enough for private clinic operations.
2. **Conversation Context Trimming:**
   - The server retains the last 3 messages of conversation history, preventing token ballooning.
3. **No External Voice Transcription Fees:**
   - Audio voice notes (`.ogg` / `.wav`) are fed directly into Gemini Multimodal without paying for Whisper or Google Cloud Speech APIs.
