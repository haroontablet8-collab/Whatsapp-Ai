const fs = require('fs');
const path = require('path');

const dashPath = path.join(__dirname, '..', 'dashboard.html');
let html = fs.readFileSync(dashPath, 'utf8');

// 1. Add nav-prescriptions right before nav-invoices
const navInvoicesMarker = '<!-- Invoices -->';
const navPrescriptionsBtn = `<!-- Prescriptions -->
        <button onclick="showSection('prescriptions')" id="nav-prescriptions" class="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-left hover:bg-slate-800 hover:text-white transition-colors text-slate-300">
          <svg class="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
          <span>Prescriptions (Rx)</span>
        </button>

        `;

if (!html.includes('id="nav-prescriptions"')) {
  html = html.replace(navInvoicesMarker, navPrescriptionsBtn + navInvoicesMarker);
}

// 2. Add Live Real-Time Slot Synchronization widget to section-schedule
const scheduleMarker = '<div class="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">';
const simWidget = `
        <!-- Live Real-Time Slot Synchronization Simulation Widget (Blueprint Section 4) -->
        <div class="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-6 shadow-xl border border-indigo-800/40 relative overflow-hidden mb-6">
          <div class="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-indigo-800/40 pb-4 mb-5">
            <div>
              <div class="flex items-center gap-2">
                <span class="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></span>
                <span class="text-xs font-bold uppercase tracking-widest text-indigo-300">Central Booking Engine &bull; Concurrency Protection</span>
              </div>
              <h3 class="text-lg font-bold text-white mt-1">Real-Time Slot Synchronization Simulation</h3>
              <p class="text-xs text-indigo-200/80">One Database &rarr; One Appointment System &rarr; Multiple Connected Channels</p>
            </div>
            <div class="flex items-center gap-2">
              <button id="simBookBtn" onclick="runSlotSimulation('book')" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs transition shadow flex items-center gap-1.5 cursor-pointer">
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 6v6m0 0v6m0-6h6m-6 0H6"/></svg>
                Simulate Booking
              </button>
              <button id="simResetBtn" onclick="runSlotSimulation('reset')" class="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-indigo-200 font-bold rounded-xl text-xs transition border border-indigo-700/50 cursor-pointer">
                Reset
              </button>
            </div>
          </div>

          <!-- Stats Counters -->
          <div class="grid grid-cols-3 gap-3 mb-5">
            <div class="bg-indigo-900/30 border border-indigo-700/30 p-3.5 rounded-2xl text-center">
              <span class="text-[10px] uppercase font-bold tracking-wider text-indigo-300 block">Total Slots</span>
              <span id="simTotalSlots" class="text-2xl font-black text-white font-mono">10</span>
            </div>
            <div class="bg-rose-950/30 border border-rose-800/30 p-3.5 rounded-2xl text-center">
              <span class="text-[10px] uppercase font-bold tracking-wider text-rose-300 block">Booked</span>
              <span id="simBookedSlots" class="text-2xl font-black text-rose-400 font-mono">3</span>
            </div>
            <div class="bg-emerald-950/30 border border-emerald-800/30 p-3.5 rounded-2xl text-center">
              <span class="text-[10px] uppercase font-bold tracking-wider text-emerald-300 block">Remaining</span>
              <span id="simRemainingSlots" class="text-2xl font-black text-emerald-400 font-mono">7</span>
            </div>
          </div>

          <!-- Connected Channels Live Sync Status -->
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div class="bg-white/5 border border-white/10 rounded-xl p-3 flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span class="text-base">🌐</span>
                <span class="font-medium text-slate-300">Website</span>
              </div>
              <span id="simChannelWeb" class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 font-mono">7 available</span>
            </div>
            <div class="bg-white/5 border border-white/10 rounded-xl p-3 flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span class="text-base">💬</span>
                <span class="font-medium text-slate-300">WhatsApp AI</span>
              </div>
              <span id="simChannelWA" class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 font-mono">7 available</span>
            </div>
            <div class="bg-white/5 border border-white/10 rounded-xl p-3 flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span class="text-base">👨‍⚕️</span>
                <span class="font-medium text-slate-300">Doctor Dashboard</span>
              </div>
              <span id="simChannelDash" class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 font-mono">7 available</span>
            </div>
          </div>
        </div>
`;

if (!html.includes('id="simTotalSlots"')) {
  html = html.replace(scheduleMarker, simWidget + scheduleMarker);
}

// 3. Add section-prescriptions right before section-invoices
const secInvoicesMarker = '<!-- VIEW 7: PATIENT INVOICES & BILLING -->';
const secPrescriptions = `<!-- VIEW: CLINICAL PRESCRIPTIONS & EMR -->
      <section id="section-prescriptions" class="p-6 sm:p-8 space-y-6 hidden">
        <div class="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h3 class="text-xl font-bold text-slate-900 flex items-center gap-2">
              <span>Clinical Prescriptions &amp; Digital Rx</span>
              <span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">EMR System</span>
            </h3>
            <p class="text-xs text-slate-500 mt-1">Generate electronic prescriptions using pre-configured medical templates, export to printable PDF slips, and dispatch instantly to patient WhatsApp.</p>
          </div>
          <div class="flex items-center gap-2">
            <button onclick="openCreatePrescriptionModal()" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition flex items-center gap-2 cursor-pointer">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
              <span>+ New Prescription</span>
            </button>
          </div>
        </div>

        <!-- Prescriptions Table -->
        <div class="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
          <div class="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
            <div class="flex items-center gap-2">
              <input type="text" id="rxSearchInput" oninput="renderPrescriptionsSection()" placeholder="Search patient, diagnosis, Rx #..." class="px-3.5 py-2 rounded-xl border border-slate-300 text-xs bg-white outline-none w-64 focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div class="text-xs text-slate-500 font-medium">
              Showing active EMR prescriptions issued by clinic
            </div>
          </div>

          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse text-xs">
              <thead>
                <tr class="border-b border-slate-100 text-[10px] uppercase tracking-wider text-slate-400 font-bold bg-slate-50/40">
                  <th class="py-3 px-4">Rx Ref</th>
                  <th class="py-3 px-4">Patient</th>
                  <th class="py-3 px-4">Diagnosis</th>
                  <th class="py-3 px-4">Medicines</th>
                  <th class="py-3 px-4">Doctor</th>
                  <th class="py-3 px-4">Date</th>
                  <th class="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody id="prescriptionsTableBody" class="divide-y divide-slate-100">
                <tr><td colspan="7" class="py-6 text-center text-slate-400">Loading clinical prescriptions...</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      `;

if (!html.includes('id="section-prescriptions"')) {
  html = html.replace(secInvoicesMarker, secPrescriptions + secInvoicesMarker);
}

// 4. Add Prescription Generator Modal
const modalMarker = '<!-- MODAL: ADD PATIENT -->';
const rxModal = `<!-- MODAL: CREATE PRESCRIPTION -->
  <div id="createRxModal" class="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 hidden flex items-center justify-center p-4">
    <div class="bg-white rounded-3xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 sm:p-8 shadow-2xl border border-slate-200">
      <div class="flex justify-between items-center pb-4 border-b border-slate-100">
        <div>
          <h3 class="text-lg font-bold text-slate-900 flex items-center gap-2">
            <span class="text-emerald-600 font-serif italic text-xl font-bold">℞</span>
            <span>Issue Clinical Prescription</span>
          </h3>
          <p class="text-xs text-slate-500">Record digital diagnosis, posology, vitals, and dispatch via WhatsApp</p>
        </div>
        <button onclick="closePrescriptionModal()" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500">✕</button>
      </div>

      <div class="mt-4 space-y-4 text-xs">
        <!-- Quick Template Selector -->
        <div class="p-3 bg-emerald-50 rounded-2xl border border-emerald-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            <span class="text-base">📋</span>
            <span class="font-bold text-emerald-950">Quick-Load Medical Template:</span>
          </div>
          <select id="rxTemplateSelect" onchange="applyRxTemplate(this.value)" class="px-3 py-1.5 rounded-xl border border-emerald-300 bg-white text-xs font-semibold text-emerald-900 outline-none">
            <option value="">-- Choose Template --</option>
            <option value="post_op_chole">Post-Op Laparoscopic Cholecystectomy</option>
            <option value="gerd">GERD &amp; Acid Peptic Disease</option>
            <option value="hypertension">Essential Hypertension &amp; Angina</option>
            <option value="peds_urti">Pediatric Fever &amp; Respiratory Infection</option>
          </select>
        </div>

        <!-- Patient Info -->
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label class="block font-bold text-slate-700 mb-1">Patient Full Name *</label>
            <input type="text" id="rxPatName" placeholder="e.g. Zahid Mehmood" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>
          <div>
            <label class="block font-bold text-slate-700 mb-1">Patient WhatsApp / Phone *</label>
            <input type="tel" id="rxPatPhone" placeholder="0321 0000000" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs outline-none focus:ring-2 focus:ring-emerald-500 font-mono" />
          </div>
          <div>
            <label class="block font-bold text-slate-700 mb-1">Age &amp; Gender</label>
            <div class="flex gap-2">
              <input type="number" id="rxPatAge" placeholder="Age" class="w-16 px-2 py-2 rounded-xl border border-slate-300 text-xs outline-none" />
              <select id="rxPatGender" class="flex-1 px-2 py-2 rounded-xl border border-slate-300 text-xs outline-none">
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>
        </div>

        <!-- Vitals Strip -->
        <div class="grid grid-cols-4 gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
          <div>
            <label class="block text-[10px] text-slate-500">Blood Pressure</label>
            <input type="text" id="rxVitalsBP" placeholder="120/80" class="w-full px-2 py-1 bg-white rounded-lg border border-slate-200 text-xs font-mono" />
          </div>
          <div>
            <label class="block text-[10px] text-slate-500">Pulse (bpm)</label>
            <input type="text" id="rxVitalsPulse" placeholder="75" class="w-full px-2 py-1 bg-white rounded-lg border border-slate-200 text-xs font-mono" />
          </div>
          <div>
            <label class="block text-[10px] text-slate-500">Temp (°F)</label>
            <input type="text" id="rxVitalsTemp" placeholder="98.6" class="w-full px-2 py-1 bg-white rounded-lg border border-slate-200 text-xs font-mono" />
          </div>
          <div>
            <label class="block text-[10px] text-slate-500">Weight (kg)</label>
            <input type="text" id="rxVitalsWeight" placeholder="70" class="w-full px-2 py-1 bg-white rounded-lg border border-slate-200 text-xs font-mono" />
          </div>
        </div>

        <!-- Clinical Diagnosis -->
        <div>
          <label class="block font-bold text-slate-700 mb-1">Clinical Diagnosis *</label>
          <input type="text" id="rxDiagnosis" placeholder="e.g. Acute Cholecystitis / GERD" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs outline-none focus:ring-2 focus:ring-emerald-500 font-semibold" />
        </div>

        <!-- Dynamic Medicines List -->
        <div>
          <div class="flex justify-between items-center mb-2">
            <label class="block font-bold text-slate-700">Prescribed Medications</label>
            <button type="button" onclick="addMedicineRow()" class="px-2.5 py-1 bg-emerald-100 hover:bg-emerald-200 text-emerald-800 rounded-lg text-xs font-bold transition flex items-center gap-1 cursor-pointer">
              <span>+ Add Drug</span>
            </button>
          </div>
          <div id="rxMedicinesContainer" class="space-y-2">
            <!-- Dynamic rows injected here -->
          </div>
        </div>

        <!-- Advice & Follow-Up -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block font-bold text-slate-700 mb-1">Dietary &amp; Clinical Advice</label>
            <textarea id="rxAdvice" rows="2" placeholder="e.g. Low-fat diet, avoid lifting weights..." class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs outline-none focus:ring-2 focus:ring-emerald-500"></textarea>
          </div>
          <div>
            <label class="block font-bold text-slate-700 mb-1">Next Follow-Up Date</label>
            <input type="date" id="rxFollowUpDate" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs outline-none focus:ring-2 focus:ring-emerald-500" />
            <p class="text-[10px] text-slate-400 mt-1">Patient will receive an automated WhatsApp reminder before this date.</p>
          </div>
        </div>

        <!-- Actions -->
        <div class="pt-4 border-t border-slate-100 flex justify-end gap-3">
          <button type="button" onclick="closePrescriptionModal()" class="px-4 py-2 rounded-xl border border-slate-300 text-slate-600 font-semibold text-xs hover:bg-slate-100">Cancel</button>
          <button type="button" onclick="savePrescription()" id="saveRxBtn" class="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md transition flex items-center gap-2 cursor-pointer">
            <span>💾 Save &amp; Issue Prescription</span>
          </button>
        </div>
      </div>
    </div>
  </div>

  `;

if (!html.includes('id="createRxModal"')) {
  html = html.replace(modalMarker, rxModal + modalMarker);
}

// 5. Update _showSectionInner and add JS handlers at the end of script
const showSectionOld = "const sections = ['schedule', 'applications', 'appointments', 'patients', 'invoices', 'pa', 'chats', 'team', 'audit', 'error-logs', 'whatsapp-logs', 'settings'];";
const showSectionNew = "const sections = ['schedule', 'prescriptions', 'applications', 'appointments', 'patients', 'invoices', 'pa', 'chats', 'team', 'audit', 'error-logs', 'whatsapp-logs', 'settings'];";

if (html.includes(showSectionOld)) {
  html = html.replace(showSectionOld, showSectionNew);
}

const renderCallOld = "if (sectionId === 'invoices') renderInvoicesSection();";
const renderCallNew = "if (sectionId === 'invoices') renderInvoicesSection();\n      if (sectionId === 'prescriptions') renderPrescriptionsSection();";

if (html.includes(renderCallOld) && !html.includes("if (sectionId === 'prescriptions')")) {
  html = html.replace(renderCallOld, renderCallNew);
}

// 6. Inject prescription JS helper methods right before </script>
const endScriptMarker = '</script>\n</body>';
const rxJsCode = `
    // =========================================================================
    // CLINICAL PRESCRIPTIONS & REAL-TIME SLOT SIMULATION
    // =========================================================================
    let CACHED_PRESCRIPTIONS = [];

    async function renderPrescriptionsSection() {
      const tbody = document.getElementById('prescriptionsTableBody');
      if (!tbody) return;
      try {
        const res = await fetch('/api/prescriptions', { credentials: 'same-origin' });
        const data = await res.json();
        CACHED_PRESCRIPTIONS = data.prescriptions || [];
        
        const q = (document.getElementById('rxSearchInput')?.value || '').toLowerCase();
        const filtered = CACHED_PRESCRIPTIONS.filter(r => 
          (r.patient_name || '').toLowerCase().includes(q) ||
          (r.diagnosis || '').toLowerCase().includes(q) ||
          (r.id || '').toLowerCase().includes(q) ||
          (r.patient_phone || '').includes(q)
        );

        if (filtered.length === 0) {
          tbody.innerHTML = '<tr><td colspan="7" class="py-8 text-center text-slate-400">No clinical prescriptions found. Click "+ New Prescription" to issue one.</td></tr>';
          return;
        }

        tbody.innerHTML = filtered.map(rx => {
          const dateStr = new Date(rx.created_at || Date.now()).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
          const medsCount = Array.isArray(rx.medicines) ? rx.medicines.length : 0;
          return \`
            <tr class="hover:bg-slate-50 transition-colors">
              <td class="py-3 px-4 font-mono font-bold text-slate-700">\${rx.id}</td>
              <td class="py-3 px-4">
                <div class="font-bold text-slate-800">\${rx.patient_name}</div>
                <div class="text-[10px] text-slate-400 font-mono">\${rx.patient_phone || '-'}</div>
              </td>
              <td class="py-3 px-4">
                <span class="inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                  \${rx.diagnosis}
                </span>
              </td>
              <td class="py-3 px-4 text-slate-600">\${medsCount} Drugs Prescribed</td>
              <td class="py-3 px-4 text-slate-700 font-medium">\${rx.doctor_name || 'Prof. Dr. Saqib Bajwa'}</td>
              <td class="py-3 px-4 text-slate-500 text-[11px]">\${dateStr}</td>
              <td class="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                <a href="/prescription/view/\${rx.id}" target="_blank" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] transition">
                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
                  <span>View / Print</span>
                </a>
                <button onclick="sendPrescriptionWhatsApp('\${rx.id}')" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] transition shadow-xs cursor-pointer">
                  <svg class="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.711 2.598 2.664-.698c.969.584 1.961.949 3.018.949 3.203 0 5.768-2.587 5.768-5.767 0-3.18-2.565-5.767-5.768-5.767zm7.534 5.766c0 4.159-3.384 7.542-7.534 7.542-1.288 0-2.496-.327-3.568-.9l-4.463 1.171 1.191-4.354c-.66-1.127-1.042-2.439-1.042-3.834 0-4.159 3.384-7.542 7.534-7.542 4.15 0 7.534 3.383 7.534 7.542z"/></svg>
                  <span>Send WhatsApp</span>
                </button>
              </td>
            </tr>
          \`;
        }).join('');
      } catch (e) {
        tbody.innerHTML = '<tr><td colspan="7" class="py-6 text-center text-rose-500">Failed loading prescriptions: ' + e.message + '</td></tr>';
      }
    }

    function openCreatePrescriptionModal(prefillPatient = null) {
      const modal = document.getElementById('createRxModal');
      if (!modal) return;
      modal.classList.remove('hidden');
      if (prefillPatient) {
        document.getElementById('rxPatName').value = prefillPatient.name || '';
        document.getElementById('rxPatPhone').value = prefillPatient.phone || '';
      }
      const container = document.getElementById('rxMedicinesContainer');
      if (container && container.children.length === 0) {
        addMedicineRow();
      }
    }

    function closePrescriptionModal() {
      const modal = document.getElementById('createRxModal');
      if (modal) modal.classList.add('hidden');
    }

    function addMedicineRow(name = '', dosage = '', frequency = 'TDS', duration = '5 days', instructions = 'After meals') {
      const container = document.getElementById('rxMedicinesContainer');
      if (!container) return;
      const row = document.createElement('div');
      row.className = 'grid grid-cols-12 gap-2 p-2 bg-slate-50 border border-slate-200 rounded-xl items-center text-xs rx-med-row';
      row.innerHTML = \`
        <div class="col-span-4">
          <input type="text" placeholder="Drug name & strength" value="\${name}" class="w-full px-2 py-1.5 bg-white rounded-lg border border-slate-300 text-xs font-semibold med-name outline-none" />
        </div>
        <div class="col-span-2">
          <input type="text" placeholder="Dosage (e.g. 1 tab)" value="\${dosage}" class="w-full px-2 py-1.5 bg-white rounded-lg border border-slate-300 text-xs med-dosage outline-none" />
        </div>
        <div class="col-span-2">
          <select class="w-full px-2 py-1.5 bg-white rounded-lg border border-slate-300 text-xs med-frequency outline-none">
            <option value="OD" \${frequency === 'OD' ? 'selected' : ''}>OD (Once daily)</option>
            <option value="BD" \${frequency === 'BD' ? 'selected' : ''}>BD (Twice daily)</option>
            <option value="TDS" \${frequency === 'TDS' ? 'selected' : ''}>TDS (3x daily)</option>
            <option value="QID" \${frequency === 'QID' ? 'selected' : ''}>QID (4x daily)</option>
            <option value="SOS" \${frequency === 'SOS' ? 'selected' : ''}>SOS (As needed)</option>
          </select>
        </div>
        <div class="col-span-2">
          <input type="text" placeholder="Duration (e.g. 5 days)" value="\${duration}" class="w-full px-2 py-1.5 bg-white rounded-lg border border-slate-300 text-xs med-duration outline-none" />
        </div>
        <div class="col-span-2 flex items-center gap-1">
          <input type="text" placeholder="Instructions" value="\${instructions}" class="w-full px-2 py-1.5 bg-white rounded-lg border border-slate-300 text-[11px] med-instructions outline-none" />
          <button type="button" onclick="this.closest('.rx-med-row').remove()" class="w-6 h-6 rounded-md bg-rose-100 hover:bg-rose-200 text-rose-600 font-bold shrink-0">✕</button>
        </div>
      \`;
      container.appendChild(row);
    }

    const RX_TEMPLATES_LIB = {
      post_op_chole: {
        diagnosis: 'Post-Op Status: Day 3 Laparoscopic Cholecystectomy',
        advice: 'Keep port wounds clean and dry. Avoid lifting heavy weights for 3 weeks. Take light, low-fat soft meals. Follow up on Day 7.',
        medicines: [
          { name: 'Tab. Augmentin 625mg', dosage: '1 tab', frequency: 'TDS', duration: '5 days', instructions: 'After meals' },
          { name: 'Tab. Paracetamol 500mg', dosage: '2 tabs', frequency: 'SOS', duration: '5 days', instructions: 'For pain' },
          { name: 'Cap. Omeprazole 40mg', dosage: '1 cap', frequency: 'OD', duration: '14 days', instructions: 'Before breakfast' }
        ]
      },
      gerd: {
        diagnosis: 'Gastroesophageal Reflux Disease (GERD) & Dyspepsia',
        advice: 'Elevate head of bed by 6 inches. Avoid spicy foods, caffeine, and smoking. Do not lie down within 2 hours of meals.',
        medicines: [
          { name: 'Cap. Dexlansoprazole 60mg', dosage: '1 cap', frequency: 'OD', duration: '30 days', instructions: 'Before breakfast' },
          { name: 'Syp. Gaviscon Double Action', dosage: '2 tsp', frequency: 'TDS', duration: '14 days', instructions: 'After meals and bedtime' }
        ]
      },
      hypertension: {
        diagnosis: 'Essential Hypertension (Stage 2) with Angina pectoris',
        advice: 'Low salt diet (<2g sodium/day). Daily 30 mins brisk walking. Monitor BP twice daily and maintain log.',
        medicines: [
          { name: 'Tab. Amlodipine 5mg', dosage: '1 tab', frequency: 'OD', duration: '30 days', instructions: 'Morning with water' },
          { name: 'Tab. Bisoprolol 2.5mg', dosage: '1 tab', frequency: 'OD', duration: '30 days', instructions: 'Morning' }
        ]
      },
      peds_urti: {
        diagnosis: 'Acute Upper Respiratory Tract Infection (Pediatric)',
        advice: 'Steam inhalation twice daily. Adequate oral fluids. Tepid sponging if temp exceeds 101°F.',
        medicines: [
          { name: 'Syp. Paracetamol 120mg/5ml', dosage: '5 ml', frequency: 'TDS', duration: '3 days', instructions: 'For fever' },
          { name: 'Syp. Cetirizine 5mg/5ml', dosage: '2.5 ml', frequency: 'OD', duration: '5 days', instructions: 'At night' }
        ]
      }
    };

    function applyRxTemplate(key) {
      const t = RX_TEMPLATES_LIB[key];
      if (!t) return;
      document.getElementById('rxDiagnosis').value = t.diagnosis || '';
      document.getElementById('rxAdvice').value = t.advice || '';
      const container = document.getElementById('rxMedicinesContainer');
      container.innerHTML = '';
      (t.medicines || []).forEach(m => {
        addMedicineRow(m.name, m.dosage, m.frequency, m.duration, m.instructions);
      });
      showToast('Loaded ' + key + ' template', 'success');
    }

    async function savePrescription() {
      const patientName = (document.getElementById('rxPatName')?.value || '').trim();
      const patientPhone = (document.getElementById('rxPatPhone')?.value || '').trim();
      const diagnosis = (document.getElementById('rxDiagnosis')?.value || '').trim();
      if (!patientName || !diagnosis) {
        showToast('Patient name and diagnosis are required', 'error');
        return;
      }

      const rows = document.querySelectorAll('.rx-med-row');
      const medicines = [];
      rows.forEach(r => {
        const name = (r.querySelector('.med-name')?.value || '').trim();
        if (name) {
          medicines.push({
            name,
            dosage: r.querySelector('.med-dosage')?.value || '',
            frequency: r.querySelector('.med-frequency')?.value || 'TDS',
            duration: r.querySelector('.med-duration')?.value || '5 days',
            instructions: r.querySelector('.med-instructions')?.value || 'After meals'
          });
        }
      });

      const payload = {
        patient_name: patientName,
        patient_phone: patientPhone,
        patient_age: document.getElementById('rxPatAge')?.value || null,
        patient_gender: document.getElementById('rxPatGender')?.value || 'male',
        diagnosis,
        vitals: {
          bp: document.getElementById('rxVitalsBP')?.value || '120/80',
          pulse: document.getElementById('rxVitalsPulse')?.value || '75',
          temp: document.getElementById('rxVitalsTemp')?.value || '98.6',
          weight: document.getElementById('rxVitalsWeight')?.value || '70'
        },
        medicines,
        advice: document.getElementById('rxAdvice')?.value || '',
        follow_up_date: document.getElementById('rxFollowUpDate')?.value || null
      };

      const btn = document.getElementById('saveRxBtn');
      btn.disabled = true;
      btn.textContent = 'Saving Prescription...';

      try {
        const res = await fetch('/api/prescriptions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.success) {
          showToast('Prescription issued successfully: ' + data.prescription.id, 'success');
          closePrescriptionModal();
          renderPrescriptionsSection();
        } else {
          showToast(data.error || 'Failed to save prescription', 'error');
        }
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = '💾 Save & Issue Prescription';
      }
    }

    async function sendPrescriptionWhatsApp(rxId) {
      if (!confirm('Send this prescription slip directly to the patient WhatsApp?')) return;
      try {
        const res = await fetch(\`/api/prescriptions/\${rxId}/send-whatsapp\`, {
          method: 'POST',
          credentials: 'same-origin'
        });
        const data = await res.json();
        if (data.success) {
          showToast(data.message || 'Prescription sent via WhatsApp successfully!', 'success');
        } else {
          showToast(data.error || 'Failed sending WhatsApp message', 'error');
        }
      } catch (e) {
        showToast(e.message, 'error');
      }
    }

    // Interactive Real-Time Slot Simulation Demo (Blueprint Section 4)
    async function runSlotSimulation(action) {
      try {
        const res = await fetch('/api/slots/simulate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ action })
        });
        const data = await res.json();
        if (data.success) {
          document.getElementById('simTotalSlots').textContent = data.totalSlots;
          document.getElementById('simBookedSlots').textContent = data.booked;
          document.getElementById('simRemainingSlots').textContent = data.remaining;
          document.getElementById('simChannelWeb').textContent = data.channels.website;
          document.getElementById('simChannelWA').textContent = data.channels.whatsapp;
          document.getElementById('simChannelDash').textContent = data.channels.doctorDashboard;
          showToast(\`Synced: \${data.remaining} slots remaining across all 3 channels\`, 'success');
        }
      } catch (e) {
        showToast(e.message, 'error');
      }
    }
  `;

if (!html.includes('runSlotSimulation')) {
  html = html.replace(endScriptMarker, rxJsCode + '\n' + endScriptMarker);
}

fs.writeFileSync(dashPath, html, 'utf8');
console.log('Successfully enhanced dashboard.html with Prescriptions and Slot Simulation!');
