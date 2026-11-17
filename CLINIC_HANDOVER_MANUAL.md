# 🏥 Consultants Clinic Lahore — Complete Transfer & Handover Manual

This document is the official, complete operational guide to transferring ownership of the **Consultants Clinic Practice Management Platform & AI System** to the clinic administration, doctors, and IT staff.

---

## 📌 Architecture Overview

| Component | Provider / Tech | Capacity & Free Quota | Monthly Cost |
| :--- | :--- | :--- | :--- |
| **Website & Dashboard** | Node.js / Express / Vercel | Unlimited requests & bandwidth | **$0** (Free Tier) |
| **Primary Database** | PostgreSQL / Supabase | 500 MB (holds ~1,000,000 appointments) | **$0** (Free Tier) |
| **Doctor AI Assistant** | Google Gemini 2.0 Flash-Lite | 1,500 patient requests / day per key | **$0** (Free Tier) |
| **WhatsApp Gateway** | Evolution API v2 (VPS) | 3,000+ messages / hour | Self-hosted on VPS |

---

## 🚀 Step 1: Setting Up the Clinic's Own Free Database (Supabase)

When handing over to the clinic, the clinic creates its own Supabase account under its official email (`admin@consultantsclinic.pk`):

1. Go to [supabase.com](https://supabase.com) and create a **Free Account**.
2. Click **"New Project"**, name it `Consultants Clinic DB`, and choose region **South Asia (Mumbai)** or **Singapore**.
3. In the left menu, open **SQL Editor** &rarr; click **"New query"**.
4. Open the file `CLINIC_DATABASE_SETUP.sql` from this repository, copy all the SQL code, paste it into the SQL Editor, and click **RUN**.
   * *This will instantly create all 10 clinic tables, performance indexes, and initial doctor records in under 10 seconds.*
5. Go to **Project Settings** &rarr; **API**:
   * Copy the **Project URL** (`https://xxxx.supabase.co`)
   * Copy the **anon public key** (`eyJhbGci...`)
6. Paste these into your production environment variables (`SUPABASE_URL` and `SUPABASE_ANON_KEY`).

---

## 🔑 Step 2: Google Gemini AI Key Setup (100% Free)

To give the clinic its own dedicated AI engine:

1. Log into [aistudio.google.com](https://aistudio.google.com) with the clinic's Google account.
2. Click **"Get API key"** &rarr; **"Create API Key"**.
3. Copy the key and set it as `GEMINI_API_KEY` in `.env` or Vercel Environment Variables.
4. Quota: **1,500 patient conversations per day completely free**.

---

## 📱 Step 3: WhatsApp Bot Connection (Reception & Doctor PAs)

The clinic connects its own WhatsApp Business numbers directly via QR code inside the web dashboard:

1. Log into the dashboard as **Super Admin** (`Haroon` / `Haroon#321`).
2. Go to **Settings** &rarr; **WhatsApp Automation**.
3. Click **"Generate / Show QR Code"**.
4. On the clinic's reception phone: Open **WhatsApp** &rarr; **Linked Devices** &rarr; **Link a Device** &rarr; Scan the QR Code.
5. The bot connects in under 3 seconds and is immediately live to answer patient queries.

---

## 👨‍⚕️ Step 4: Doctor Practice Websites & Dedicated Portals

Every doctor has their own dedicated assets:

### 1. Prof. Dr. Saqib Bajwa (Psychiatry & Mental Health)
* **Dedicated Patient Website:** `https://consultantsclinic.vercel.app/saqib`
  * Features only Dr. Saqib, his qualifications (MBBS, FCPS, JSPN Japan), hours (Mon–Sat 7–9 PM), fee (PKR 3,000), direct slot booking, and WhatsApp PA button.
* **Doctor Login:**
  * Username: `dr.saqib`
  * Password: `Saqib#321`
* **Personal Assistant (PA) Login:**
  * Username: `pa.saqib`
  * Password: `SaqibPA#321`
  * Role: `pa` (Personal Assistant Copilot Mode: can pause AI, take over live chat, confirm bookings).

### 2. Clinic Management Accounts
* **Super Admin (Master Control):** Username `Haroon` / Password `Haroon#321`
* **Operations Admin:** Username `Lamees` / Password `Lamees#321`

---

## 💾 Step 5: 1-Click Clinic Data Export (Full Handover Backup)

At the moment of final handover:
1. Log in as Super Admin (`Haroon`).
2. Navigate to: `https://consultantsclinic.vercel.app/api/export-clinic-data`
3. The server immediately downloads a complete timestamped JSON file (`consultants_clinic_handover_backup_<date>.json`) containing:
   * All registered patients and their phone numbers
   * All booked appointments and triage logs
   * All doctor profiles, clinical hours, and fee policies
   * All billing invoices and audit records

---

## 🌐 Step 6: Transferring Vercel Hosting & Custom Domain

To hand over the live hosting to the clinic's domain (`consultantsclinic.pk`):
1. In the Vercel dashboard: Go to **Project Settings** &rarr; **Members** &rarr; Invite the clinic owner’s email as an Admin.
2. In **Project Settings** &rarr; **Domains**:
   * Add `www.consultantsclinic.pk` and `consultantsclinic.pk`
   * Point the clinic domain’s DNS CNAME to `cname.vercel-dns.com`
3. Optional custom subdomains for doctors:
   * Add `saqib.consultantsclinic.pk` pointing to the `/saqib` route.

---

*Manual prepared for Consultants Clinic Lahore Handover &bull; Fully Turnkey &bull; 100% Free Tier Scalable.*
