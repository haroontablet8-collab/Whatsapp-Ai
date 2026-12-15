/**
 * Consultants Clinic - Dashboard Client Runtime (Externalized & CSP-Strict)
 */
(function initDashboardCsrfAndFetch() {
  function readCsrfCookie() {
    const match = document.cookie.match(/(?:^|;\s*)clinic_csrf_token=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : '';
  }

  const origFetch = window.fetch.bind(window);
  let lastReportedKey = '';
  let lastReportedAt = 0;
  function reportClientError(payload) {
    try {
      const msg = String(payload && payload.message || '').slice(0, 400);
      if (!msg) return;
      const key = `${payload.status || 0}:${msg}`;
      const now = Date.now();
      if (key === lastReportedKey && now - lastReportedAt < 5000) return;
      lastReportedKey = key;
      lastReportedAt = now;
      origFetch('/api/client-errors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: payload.source || 'dashboard',
          message: msg,
          stack: String(payload.stack || '').slice(0, 800),
          url: String(payload.url || window.location.pathname).slice(0, 250),
          status: Number(payload.status) || 0
        }),
        keepalive: true
      }).catch(() => {});
    } catch (_) {}
  }

  window.addEventListener('error', (event) => {
    reportClientError({
      source: 'dashboard-js',
      message: event.message || 'Uncaught script error',
      stack: event.error && event.error.stack ? event.error.stack : `${event.filename || ''}:${event.lineno || 0}:${event.colno || 0}`
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    reportClientError({
      source: 'dashboard-promise',
      message: reason && reason.message ? reason.message : String(reason || 'Unhandled promise rejection'),
      stack: reason && reason.stack ? reason.stack : ''
    });
  });

  window.fetch = function(input, init) {
    const reqInit = init ? { ...init } : {};
    const urlStr = typeof input === 'string' ? input : (input && input.url) || '';
    const method = String(reqInit.method || (input && input.method) || 'GET').toUpperCase();
    const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
    const isSameOriginApi = urlStr.startsWith('/api/') || urlStr.startsWith(window.location.origin + '/api/');
    if (isMutating && isSameOriginApi) {
      const headers = new Headers(reqInit.headers || {});
      const csrf = readCsrfCookie();
      if (csrf && !headers.has('X-CSRF-Token')) {
        headers.set('X-CSRF-Token', csrf);
      }
      reqInit.headers = headers;
      if (!reqInit.credentials) reqInit.credentials = 'same-origin';
    }
    return origFetch(input, reqInit).then((res) => {
      if (res && res.status >= 500 && !urlStr.includes('/api/client-errors')) {
        reportClientError({
          source: 'dashboard-fetch',
          message: `HTTP ${res.status} on ${method} ${urlStr}`,
          status: res.status
        });
      }
      return res;
    });
  };
})();

window.__EARLY_DASH_FETCH = fetch('/api/dashboard-data', { credentials: 'same-origin' });

    /* Universal HTML Escaping to prevent Zero-Click Stored XSS */
    function escapeHtml(str) {
      return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function safeNum(val, fallback = 0) {
      if (val == null) return fallback;
      if (typeof val === 'number') return Number.isFinite(val) ? val : fallback;
      const cleaned = String(val).replace(/[^0-9.-]/g, '');
      const num = parseFloat(cleaned);
      return Number.isFinite(num) ? num : fallback;
    }

    /* Default Application State */
    /* Default Application State (Synced with Supabase) */

    /* Superadmin Data Deletion Operations */
    async function deleteAppointmentSuperadmin(id) {
      if (STATE.role !== 'superadmin') return;
      const ok = await showConfirmActionModal({
        title: 'Delete Appointment Record',
        subtitle: 'Permanent Admin Deletion',
        message: `Are you sure you want to permanently delete appointment #${id}? This will remove it from all schedules and telemetry.`,
        warningNote: 'Deleted appointment cannot be recovered!',
        confirmLabel: 'Yes, Delete Appointment',
        tone: 'danger'
      });
      if (!ok) return;

      try {
        const res = await fetch(`/api/appointments/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin'
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success !== false) {
          showToast('Appointment permanently deleted', 'success');
          appointments = appointments.filter(a => a.id !== id);
          if (Array.isArray(STATE.appointments)) {
            STATE.appointments = STATE.appointments.filter(a => a.id !== id);
          }
          renderAppointmentsTable();
          renderSlotsGrid();
        } else {
          showToast(data.error || 'Failed to delete appointment', 'error');
        }
      } catch (err) {
        showToast('Network error while deleting appointment: ' + err.message, 'error');
      }
    }

    async function deletePatientSuperadmin(phone) {
      if (STATE.role !== 'superadmin') return;
      const ok = await showConfirmActionModal({
        title: 'Delete Patient Record',
        subtitle: 'Permanent Admin Deletion',
        message: `Are you sure you want to permanently delete patient with phone ${phone}?`,
        warningNote: 'All associated patient profile data will be permanently wiped!',
        confirmLabel: 'Yes, Delete Patient',
        tone: 'danger'
      });
      if (!ok) return;

      try {
        const res = await fetch(`/api/patients/${encodeURIComponent(phone)}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin'
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success !== false) {
          showToast('Patient record permanently deleted', 'success');
          if (Array.isArray(STATE.patients)) {
            STATE.patients = STATE.patients.filter(p => p.phone !== phone);
          }
          renderPatientsGrid();
        } else {
          showToast(data.error || 'Failed to delete patient', 'error');
        }
      } catch (err) {
        showToast('Network error deleting patient: ' + err.message, 'error');
      }
    }

    async function deleteInvoiceSuperadmin(id) {
      if (STATE.role !== 'superadmin') return;
      const ok = await showConfirmActionModal({
        title: 'Delete Invoice Record',
        subtitle: 'Permanent Admin Deletion',
        message: `Are you sure you want to permanently delete invoice ${id}?`,
        warningNote: 'Financial transaction record will be permanently deleted!',
        confirmLabel: 'Yes, Delete Invoice',
        tone: 'danger'
      });
      if (!ok) return;

      try {
        const res = await fetch(`/api/invoices/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin'
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success !== false) {
          showToast('Invoice permanently deleted', 'success');
          if (Array.isArray(STATE.invoices)) {
            STATE.invoices = STATE.invoices.filter(inv => inv.id !== id);
          }
          renderInvoicesSection();
        } else {
          showToast(data.error || 'Failed to delete invoice', 'error');
        }
      } catch (err) {
        showToast('Network error deleting invoice: ' + err.message, 'error');
      }
    }

    async function deletePrescriptionSuperadmin(id) {
      if (STATE.role !== 'superadmin') return;
      const ok = await showConfirmActionModal({
        title: 'Delete Prescription Record',
        subtitle: 'Permanent Super Admin Deletion',
        message: `Are you sure you want to permanently delete prescription ${id}?`,
        warningNote: 'Prescription record cannot be recovered once deleted!',
        confirmLabel: 'Yes, Delete Prescription',
        tone: 'danger'
      });
      if (!ok) return;

      try {
        const res = await fetch(`/api/prescriptions/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin'
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success !== false) {
          showToast('Prescription permanently deleted', 'success');
          if (Array.isArray(STATE.prescriptions)) {
            STATE.prescriptions = STATE.prescriptions.filter(rx => rx.id !== id);
          }
          renderPrescriptionsSection();
        } else {
          showToast(data.error || 'Failed to delete prescription', 'error');
        }
      } catch (err) {
        showToast('Network error deleting prescription: ' + err.message, 'error');
      }
    }


    /* Universal Day/Month/Year (DD/MM/YYYY) helpers */
    function formatDateDMY(dateInput) {
      if (!dateInput) return '';
      if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
        const parts = dateInput.trim().split('-');
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
      }
      const d = new Date(dateInput);
      if (isNaN(d.getTime())) return String(dateInput);
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const year = d.getFullYear();
      return `${day}/${month}/${year}`;
    }

    function formatDateTimeDMY(dateInput) {
      if (!dateInput) return '';
      const d = new Date(dateInput);
      if (isNaN(d.getTime())) {
        return formatDateDMY(dateInput);
      }
      const dmy = formatDateDMY(d);
      let hours = d.getHours();
      const minutes = String(d.getMinutes()).padStart(2, '0');
      const ampm = hours >= 12 ? 'PM' : 'AM';
      hours = hours % 12 || 12;
      return `${dmy}, ${hours}:${minutes} ${ampm}`;
    }

    const TODAY_ISO = new Date().toISOString().split('T')[0];
    const STATE = {
      role: '',
      userName: '',
      currentDoctor: '',
      currentDoctorSpecialty: 'Consultant Specialist',
      currentDoctorClinic: 'Consultants Clinic',
      activeSection: 'schedule',
      selectedDate: TODAY_ISO,
      slotLength: 15,
      activeSlotBooking: null,
      activeAppointmentId: null,
      reviewingAppId: null,
      doctors: [],
      admins: [],
      patients: [],
      invoices: [],
      applications: [],
      doctorHours: {},
      clinicSettings: {},
      blockedSlots: [],
      pausedChats: {},
      auditLogs: [],
      loginHistory: [],
      chats: [],
      activeChatJid: null
    };

    const DEFAULT_APPLICATIONS = [];
    let appointments = [];

    function formatPgTimeTo12h(pgTime) {
      if (!pgTime) return '7:00 PM';
      const str = String(pgTime).trim();
      if (/AM|PM/i.test(str)) return str;
      const m = str.match(/^(\d{1,2}):(\d{2})/);
      if (!m) return str;
      let h = parseInt(m[1], 10);
      const mins = parseInt(m[2], 10);
      return formatMinutesToTime(h * 60 + mins);
    }

    function getStoredApplications() {
      return STATE.applications || [];
    }

    function saveApplications(apps) {
      STATE.applications = apps;
      renderApplicationsTable();
      updateApplicationsBadge();
    }

    function populateDoctorDropdowns() {
      if (STATE.role === 'doctor') {
        STATE.currentDoctor = STATE.userName;
      } else if (STATE.role === 'pa') {
        STATE.currentDoctor = STATE.doctorName || STATE.userName;
      }
      const uniqueDocs = [];
      const seen = new Set();
      (STATE.doctors || []).forEach(d => {
        const n = (d.name || '').trim();
        if (n && !seen.has(n)) { seen.add(n); uniqueDocs.push(d); }
      });
      const docs = uniqueDocs.length ? uniqueDocs : (STATE.currentDoctor ? [{ name: STATE.currentDoctor }] : []);
      const schedSel = document.getElementById('scheduleDoctorFilter');
      if (schedSel) {
        const canFilterDocs = ['superadmin', 'admin'].includes(STATE.role);
        const prev = STATE.currentDoctor || (docs[0] && docs[0].name) || '';
        const allOpt = canFilterDocs ? '<option value="ALL">All</option>' : '';
        schedSel.innerHTML = allOpt + docs.map(d => `<option value="${d.name}">${d.name}</option>`).join('');
        if (canFilterDocs && prev === 'ALL') {
          schedSel.value = 'ALL';
        } else if (docs.some(d => d.name === prev)) {
          schedSel.value = prev;
        } else if (docs.length > 0) {
          STATE.currentDoctor = docs[0].name;
          schedSel.value = docs[0].name;
        }
        schedSel.style.display = canFilterDocs ? 'inline-block' : 'none';
        schedSel.classList.toggle('hidden', !canFilterDocs);
      }

      const invSel = document.getElementById('invDoctorName');
      if (invSel) {
        invSel.innerHTML = docs.map(d => `<option value="${d.name}">${d.name}</option>`).join('');
        if (STATE.currentDoctor && docs.some(d => d.name === STATE.currentDoctor)) {
          invSel.value = STATE.currentDoctor;
        }
      }
    }

    function onChangeScheduleDoctor(docName) {
      STATE.currentDoctor = docName;
      renderSlotsGrid();
      if (docName !== 'ALL') {
        renderSettingsClinicHours();
      }
    }

    function toggleMobileSidebar(forceOpen) {
      const sidebar = document.getElementById('dashboardSidebar');
      const backdrop = document.getElementById('sidebarBackdrop');
      if (!sidebar || !backdrop) return;
      const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : sidebar.classList.contains('-translate-x-full');
      sidebar.classList.toggle('-translate-x-full', !shouldOpen);
      backdrop.classList.toggle('hidden', !shouldOpen);
    }

    function toggleAdvancedSettings() {
      const grp = document.getElementById('advancedSettingsGroup');
      const icon = document.getElementById('toggleMoreSettingsIcon');
      const text = document.getElementById('toggleMoreSettingsText');
      if (!grp) return;
      const isHidden = grp.classList.toggle('hidden');
      if (icon) icon.textContent = isHidden ? '▾' : '▴';
      if (text) text.textContent = isHidden
        ? 'Additional Clinical Settings (Types, Discounts, Assistants, Location)'
        : 'Hide Additional Settings';
    }

    async function loadDashboardFromBackend() {
      try {
        let res;
        if (window.__EARLY_DASH_FETCH) {
          res = await window.__EARLY_DASH_FETCH;
          window.__EARLY_DASH_FETCH = null;
        } else {
          res = await fetch('/api/dashboard-data?t=' + Date.now(), { credentials: 'same-origin' });
        }
        if (res.status === 401) {
          window.location.href = '/login';
          return;
        }
        if (!res.ok) return;
        const data = await res.json();

        if (data.currentUser) {
          STATE.currentUser = data.currentUser;
          STATE.role = data.currentUser.role;
          STATE.userName = data.currentUser.name || data.currentUser.username;
          if (data.currentUser.name) {
            STATE.currentDoctor = data.currentUser.name;
          }
          updateClinicalTitle();
        }

        STATE.doctors = data.doctors || [];
        STATE.admins = data.admins || [];
        STATE.passwordResetRequests = ['superadmin', 'admin'].includes(STATE.role)
          ? (Array.isArray(data.passwordResetRequests) ? data.passwordResetRequests : [])
          : [];
        loadClinicPAs();
        let backendPatients = data.patients || [];
        if (window._pinnedLocalPatients && window._pinnedLocalPatients.size > 0) {
          const currentPhones = new Set(backendPatients.map(p => (p.phone || '').replace(/\D/g, '')));
          window._pinnedLocalPatients.forEach((p, ph) => {
            if (!currentPhones.has(ph)) {
              backendPatients.unshift(p);
            }
          });
        }
        STATE.patients = backendPatients;
        STATE.applications = data.applications || [];
        STATE.doctorHours = data.doctorHours || {};
        STATE.clinicSettings = data.clinicSettings || {};
        STATE.blockedSlots = data.blockedSlots || [];
        STATE.pausedChats = data.pausedChats || {};
        STATE.auditLogs = (['superadmin', 'admin'].includes(STATE.role)) ? (data.auditLogs || []) : [];
        STATE.roles = data.roles || [];
        STATE.catalogServices = data.catalogServices || [];

        if (data.runtimeStatus && typeof data.runtimeStatus.isAiPaused === 'boolean') {
          const pill = document.getElementById('headerBotStatusPill');
          if (pill) {
            pill.textContent = data.runtimeStatus.isAiPaused ? 'AI Receptionist OFF' : 'AI Receptionist ON';
            pill.className = data.runtimeStatus.isAiPaused
              ? 'hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200'
              : 'hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200';
          }
        }

        const backendAppts = (data.appointments || []).map(a => ({
          id: a.id,
          patientName: a.patient_name || a.patientName || 'Patient',
          patientPhone: (a.patient_phone || a.patientPhone || '').replace('@s.whatsapp.net', '').replace('@c.us', ''),
          rawPhone: a.patient_phone || a.patientPhone || '',
          doctorName: a.doctor_name || a.doctorName || 'Consultant',
          time: formatPgTimeTo12h(a.appointment_time || a.time),
          pgTime: a.appointment_time || '',
          date: a.appointment_date || a.date || TODAY_ISO,
          service: a.service || (a.triage_status && a.triage_status !== 'standard' ? a.triage_status : 'Consultation'),
          status: a.status || 'confirmed',
          channel: a.channel || 'whatsapp',
          queueToken: a.queueToken || null,
          rescheduleRequest: a.rescheduleRequest || null
        }));

        if (window._pinnedLocalAppointments && window._pinnedLocalAppointments.size > 0) {
          window._pinnedLocalAppointments.forEach((localApt, tempId) => {
            const exists = backendAppts.some(b => String(b.id) === String(localApt.id) || String(b.id) === String(tempId));
            if (!exists) {
              backendAppts.unshift(localApt);
            }
          });
        }

        appointments = backendAppts;
        STATE.appointments = appointments;

        if (STATE.clinicSettings.slotLength) {
          STATE.slotLength = parseInt(STATE.clinicSettings.slotLength, 10) || 15;
          const slotSel = document.getElementById('defaultSlotDurationSelect');
          if (slotSel) slotSel.value = String(STATE.slotLength);
        }
        if (STATE.clinicSettings.staffDiscountLimit !== undefined && document.getElementById('staffDiscountLimit')) {
          document.getElementById('staffDiscountLimit').value = STATE.clinicSettings.staffDiscountLimit;
        }
        if (STATE.clinicSettings.assistantName && document.getElementById('assistantName')) {
          document.getElementById('assistantName').value = STATE.clinicSettings.assistantName;
        }
        if (STATE.clinicSettings.assistantPhone && document.getElementById('assistantPhone')) {
          document.getElementById('assistantPhone').value = STATE.clinicSettings.assistantPhone;
        }
        if (STATE.clinicSettings.clinicGps && document.getElementById('clinicGpsInput')) {
          document.getElementById('clinicGpsInput').value = STATE.clinicSettings.clinicGps;
        }

        // Hydrate Settings radio groups (paymentOption, appointmentApprovalOption, patientApprovalOption)
        ['paymentOption', 'appointmentApprovalOption', 'patientApprovalOption'].forEach(radioName => {
          const val = STATE.clinicSettings[radioName];
          if (val) {
            const match = document.querySelector(`input[name="${radioName}"][value="${val}"]`);
            if (match) match.checked = true;
          }
        });

        if (Array.isArray(STATE.clinicSettings.appointmentTypes) && STATE.clinicSettings.appointmentTypes.length) {
          const list = document.getElementById('appointmentTypesList');
          if (list) {
            list.innerHTML = STATE.clinicSettings.appointmentTypes.map(item => {
              const label = typeof item === 'string' ? item : `${item.name} (${item.duration}m)`;
              return `<span class="px-3 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">${label}</span>`;
            }).join('');
          }
        }
        populateModalAppointmentTypes();

        // Hydrate custom doctor hours into local cache cleanly
        Object.entries(STATE.doctorHours).forEach(([k, h]) => {
          localStorage.setItem('cc_hours_' + k, JSON.stringify(h));
        });

        // Paint all sections immediately so all newly booked appointments & patients appear instantly
        populateDoctorDropdowns();
        applyRoleUI(STATE.role);
        updateDateSubtitle();
        renderSlotsGrid();
        updateApplicationsBadge();
        renderAppointmentsTable();
        renderPatientsGrid();
        renderApplicationsTable();
        renderTeamSection();
        renderAuditLogSection();
        populateDoctorOwnProfileForm();
        renderSettingsClinicHours();
        renderPasswordResetNotifications();
        maybeShowDoctorFirstLoginPrompt(data.currentUser);
      } catch (err) {
        console.warn('Dashboard sync error:', err);
      }
    }

    /* Strictly Authenticated Initialization (Zero /api/me Waterfall) */
    
    function updateClinicalTitle() {
      if (STATE.role === 'superadmin' || STATE.role === 'admin') {
        document.title = `${STATE.userName ? STATE.userName + ' · ' : ''}Consultants Clinic Portal`;
      } else if (STATE.userName) {
        document.title = `${STATE.userName} · Consultants Clinic Portal`;
      } else {
        document.title = 'Consultants Clinic Portal';
      }
    }
    updateClinicalTitle();
            updateFloatingWidgetUser();

    window.addEventListener('DOMContentLoaded', async () => {
      updateDateSubtitle();
      await loadDashboardFromBackend();
      try { restoreTabFromHash(); } catch (e) {}
    });

    // Real-Time Background Auto-Sync: Updates schedule & appointments silently without page refresh
    let _isSilentSyncing = false;
    async function silentBackgroundSync() {
      if (_isSilentSyncing) return;
      if (document.visibilityState === 'hidden') return;
      _isSilentSyncing = true;
      try {
        const res = await fetch('/api/dashboard-data');
        if (!res.ok) return;
        const data = await res.json();
        if (!data || !Array.isArray(data.appointments)) return;

        const newAppointments = (data.appointments || []).map(a => ({
          id: a.id,
          patientName: a.patient_name || a.patientName || 'Patient',
          patientPhone: (a.patient_phone || a.patientPhone || '').replace('@s.whatsapp.net', '').replace('@c.us', ''),
          rawPhone: a.patient_phone || a.patientPhone || '',
          doctorName: a.doctor_name || a.doctorName || 'Consultant',
          time: formatPgTimeTo12h(a.appointment_time || a.time),
          pgTime: a.appointment_time || '',
          date: a.appointment_date || a.date || TODAY_ISO,
          service: a.service || (a.triage_status && a.triage_status !== 'standard' ? a.triage_status : 'Consultation'),
          status: a.status || 'confirmed',
          channel: a.channel || 'whatsapp',
          queueToken: a.queueToken || null,
          rescheduleRequest: a.rescheduleRequest || null
        }));

        // Preserve optimistic appointments not yet returned by backend
        const incomingIds = new Set(newAppointments.map(a => a.id));
        const pendingLocal = (appointments || []).filter(a => a && a.id && String(a.id).startsWith('apt_') && !incomingIds.has(a.id));
        if (pendingLocal.length > 0) {
          newAppointments = [...pendingLocal, ...newAppointments];
        }

        // Preserve locally registered patients not yet returned by backend
        let incomingPatients = data.patients || STATE.patients || [];
        if (window._pinnedLocalPatients && window._pinnedLocalPatients.size > 0) {
          const currentPhones = new Set(incomingPatients.map(p => (p.phone || '').replace(/\D/g, '')));
          window._pinnedLocalPatients.forEach((p, ph) => {
            if (!currentPhones.has(ph)) {
              incomingPatients.unshift(p);
            }
          });
        }

        // Footprint diff check to prevent unnecessary DOM re-renders
        const oldFootprint = appointments.map(a => `${a.id}:${a.status}:${a.date}:${a.time}`).join('|');
        const newFootprint = newAppointments.map(a => `${a.id}:${a.status}:${a.date}:${a.time}`).join('|');
        const oldBlocks = (STATE.blockedSlots || []).map(b => `${b.id}:${b.date}:${b.time}:${b.fullDay}`).join('|');
        const newBlocks = (data.blockedSlots || []).map(b => `${b.id}:${b.date}:${b.time}:${b.fullDay}`).join('|');
        const oldResets = (STATE.passwordResetRequests || []).map(r => `${r.id}:${r.status}`).join('|');
        const nextResetsList = ['superadmin', 'admin'].includes(STATE.role) ? (data.passwordResetRequests || []) : [];
        const newResets = nextResetsList.map(r => `${r.id}:${r.status}`).join('|');

        if (oldResets !== newResets) {
          STATE.passwordResetRequests = nextResetsList;
          renderPasswordResetNotifications();
        }

        if (oldFootprint !== newFootprint || oldBlocks !== newBlocks) {
          appointments = newAppointments;
          STATE.appointments = appointments;
          STATE.blockedSlots = data.blockedSlots || [];
          STATE.patients = incomingPatients;
          renderSlotsGrid();
          renderAppointmentsTable();
          renderPatientsGrid();
          renderBlockedSlotsList();
          updateDateSubtitle();
        }
      } catch (e) {
        // Silent catch
      } finally {
        _isSilentSyncing = false;
      }
    }

    setInterval(silentBackgroundSync, 4000);
    window.addEventListener('focus', silentBackgroundSync);

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (typeof resolveConfirmAction === 'function') resolveConfirmAction(false);
        ['bookingModal', 'addPatientModal', 'reviewAppModal', 'appointmentActionModal', 'blockSlotModal'].forEach(id => {
          document.getElementById(id)?.classList.add('hidden');
        });
      }
    });

    /* Reusable Confirmation Modal Guard */
    let __confirmResolver = null;
    function showConfirmActionModal({
      title = 'Confirm Action',
      subtitle = 'Please confirm before proceeding.',
      message = 'Are you sure you want to continue?',
      warningNote = 'This action cannot be undone!',
      confirmLabel = 'Yes, Confirm',
      tone = 'danger'
    } = {}) {
      const modal = document.getElementById('confirmActionModal');
      if (!modal) return Promise.resolve(true);

      const titleEl = document.getElementById('confirmModalTitle');
      const subEl = document.getElementById('confirmModalSubtitle');
      const msgEl = document.getElementById('confirmModalMessage');
      const warnEl = document.getElementById('confirmModalWarningBox');
      const iconBox = document.getElementById('confirmModalIconBox');
      const confirmBtn = document.getElementById('confirmModalConfirmBtn');

      if (titleEl) titleEl.textContent = title;
      if (subEl) subEl.textContent = subtitle;
      if (msgEl) msgEl.textContent = message;
      if (warnEl) {
        if (warningNote) {
          warnEl.textContent = warningNote;
          warnEl.classList.remove('hidden');
        } else {
          warnEl.classList.add('hidden');
        }
      }

      const isAmber = tone === 'warning';
      if (iconBox) {
        iconBox.className = isAmber
          ? 'w-10 h-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center text-lg shrink-0'
          : 'w-10 h-10 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center text-lg shrink-0';
      }
      if (warnEl) {
        warnEl.className = isAmber
          ? 'p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800'
          : 'p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800';
      }
      if (confirmBtn) {
        confirmBtn.textContent = confirmLabel;
        confirmBtn.className = isAmber
          ? 'px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow-xs transition'
          : 'px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs transition';
      }

      modal.classList.remove('hidden');
      return new Promise(resolve => {
        __confirmResolver = resolve;
      });
    }

    function resolveConfirmAction(accepted) {
      const modal = document.getElementById('confirmActionModal');
      if (modal) modal.classList.add('hidden');
      if (__confirmResolver) {
        const fn = __confirmResolver;
        __confirmResolver = null;
        fn(Boolean(accepted));
      }
    }

    
    function updateNavGroupVisibility() {
      const isSuperOrAdmin = ['superadmin', 'admin'].includes(STATE.role);
      const isDoctorRole = STATE.role === 'doctor';
      const groups = [
        { id: 'nav-group-operations', items: ['nav-schedule', 'nav-appointments', 'nav-patients', 'nav-prescriptions', 'nav-invoices'] },
        { id: 'nav-group-team', items: ['nav-team', 'nav-applications'] },
        { id: 'nav-group-diagnostics', items: ['nav-pa', 'nav-audit', 'nav-error-logs', 'nav-whatsapp-logs'] },
        { id: 'nav-group-settings', items: ['nav-settings'] }
      ];
      groups.forEach(g => {
        const groupEl = document.getElementById(g.id);
        if (!groupEl) return;
        // Doctors may open their own activity history; other diagnostics remain admin-only.
        if (g.id === 'nav-group-diagnostics' && !isSuperOrAdmin && !isDoctorRole) {
          groupEl.style.display = 'none';
          groupEl.classList.add('hidden');
          return;
        }
        if (g.id === 'nav-group-diagnostics' && isDoctorRole) {
          ['nav-pa', 'nav-error-logs', 'nav-whatsapp-logs'].forEach(itemId => {
            const item = document.getElementById(itemId);
            if (item) { item.style.display = 'none'; item.classList.add('hidden'); }
          });
        }
        const anyVisible = g.items.some(itemId => {
          const itemEl = document.getElementById(itemId);
          return itemEl && !itemEl.classList.contains('hidden') && itemEl.style.display !== 'none';
        });
        groupEl.style.display = anyVisible ? 'block' : 'none';
        groupEl.classList.toggle('hidden', !anyVisible);
      });
    }

    /* Apply strict RBAC UI according to Authenticated Role */
    function applyRoleUI(role) {
      // Reveal navigation & top header, hide skeleton placeholders
      const navSkeleton = document.getElementById('sidebarNavSkeleton');
      const navEl = document.getElementById('dashboardNav');
      if (navSkeleton) navSkeleton.classList.add('hidden');
      if (navSkeleton) {
        navSkeleton.style.display = 'none';
        navSkeleton.classList.remove('animate-pulse');
      }
      if (navEl) navEl.classList.remove('hidden');

      const greetingSkeleton = document.getElementById('topGreetingSkeleton');
      const greetingContent = document.getElementById('topGreetingContent');
      if (greetingSkeleton) greetingSkeleton.classList.add('hidden');
      if (greetingSkeleton) {
        greetingSkeleton.style.display = 'none';
        greetingSkeleton.classList.remove('animate-pulse');
      }
      if (greetingContent) greetingContent.classList.remove('hidden');

      const headerUserSkeleton = document.getElementById('topHeaderUserSkeleton');
      const headerUserContent = document.getElementById('topHeaderUserContent');
      if (headerUserSkeleton) headerUserSkeleton.classList.add('hidden');
      if (headerUserSkeleton) {
        headerUserSkeleton.style.display = 'none';
        headerUserSkeleton.classList.remove('animate-pulse', 'sm:inline-flex');
      }
      if (headerUserContent) headerUserContent.classList.remove('hidden');

      const navApplications = document.getElementById('nav-applications');
      const navPatients = document.getElementById('nav-patients');
      const navPA = document.getElementById('nav-pa');
      const navPALabel = document.getElementById('nav-pa-label');
      const navChats = document.getElementById('nav-chats');
      const navTeam = document.getElementById('nav-team');
      const navTeamLabel = document.getElementById('nav-team-label');
      const navAudit = document.getElementById('nav-audit');
      const navSettings = document.getElementById('nav-settings');
      const customTimeHeaderBtn = document.getElementById('customTimeHeaderBtn');

      const currentUserAvatar = document.getElementById('currentUserAvatar');
      const currentUserName = document.getElementById('currentUserName');
      const currentUserRoleBadge = document.getElementById('currentUserRoleBadge');
      const topGreeting = document.getElementById('topGreeting');
      const roleHeaderBadge = document.getElementById('roleHeaderBadge');

      const toggleEl = (id, show) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('hidden', !show);
      };

      const isSA = role === 'superadmin' || (STATE.userName || '').toLowerCase().includes('haroon');
      const isAdm = role === 'admin';
      const isSuperOrAdmin = isSA || isAdm;
      const isDoctorRole = role === 'doctor';
      const isPA = role === 'pa';
      const isDoc = isDoctorRole || isPA;
      const hasFullClinicalOwnership = isSA || isAdm || isDoc;

      if (navPatients) navPatients.style.display = 'flex';
      if (navSettings) navSettings.style.display = 'flex';
      if (customTimeHeaderBtn) customTimeHeaderBtn.style.display = 'flex';
      const docResetBtn = document.getElementById('doctorRequestResetBtn');
      if (docResetBtn) {
        docResetBtn.classList.toggle('hidden', !isDoctorRole);
        docResetBtn.classList.toggle('inline-flex', isDoctorRole);
      }
      if (navApplications) {
        navApplications.style.display = isSuperOrAdmin ? 'flex' : 'none';
        navApplications.classList.toggle('hidden', !isSuperOrAdmin);
      }
      if (navPA) {
        // Only Admins and Superadmins have access to Clinic AI Control & QR pairing
        navPA.style.display = isSuperOrAdmin ? 'flex' : 'none';
        navPA.classList.toggle('hidden', !isSuperOrAdmin);
        if (navPALabel) {
          navPALabel.textContent = 'Clinic AI Control';
        }
      }
      if (navChats) {
        navChats.style.display = 'none';
        navChats.classList.add('hidden');
      }
      if (navAudit) {
        navAudit.style.display = (isSuperOrAdmin || isDoctorRole) ? 'flex' : 'none';
        navAudit.classList.toggle('hidden', !(isSuperOrAdmin || isDoctorRole));
        const auditLabel = navAudit.querySelector('span');
        if (auditLabel) auditLabel.textContent = isDoctorRole ? 'My Changes' : 'Activity & Sign-ins';
      }
      const navErrorLogs = document.getElementById('nav-error-logs');
      if (navErrorLogs) {
        navErrorLogs.style.display = isSuperOrAdmin ? 'flex' : 'none';
        navErrorLogs.classList.toggle('hidden', !isSuperOrAdmin);
      }
      const navWhatsAppLogs = document.getElementById('nav-whatsapp-logs');
      if (navWhatsAppLogs) {
        navWhatsAppLogs.style.display = isSuperOrAdmin ? 'flex' : 'none';
        navWhatsAppLogs.classList.toggle('hidden', !isSuperOrAdmin);
      }
      const navGroupDiagnostics = document.getElementById('nav-group-diagnostics');
      if (navGroupDiagnostics) {
        navGroupDiagnostics.style.display = (isSuperOrAdmin || isDoctorRole) ? 'block' : 'none';
        navGroupDiagnostics.classList.toggle('hidden', !(isSuperOrAdmin || isDoctorRole));
      }
      const diagnosticsHeading = navGroupDiagnostics && navGroupDiagnostics.querySelector('div');
      if (diagnosticsHeading && isDoctorRole) diagnosticsHeading.textContent = 'MY ACTIVITY';
      else if (diagnosticsHeading) diagnosticsHeading.textContent = 'AUTOMATION & DIAGNOSTICS';
      if (navTeam) {
        const canAccessTeam = isSuperOrAdmin || isDoctorRole;
        navTeam.style.display = canAccessTeam ? 'flex' : 'none';
        navTeam.classList.toggle('hidden', !canAccessTeam);
      }
      if (navTeamLabel) {
        if (isDoctorRole) {
          navTeamLabel.textContent = 'Personal Assistant (PA)';
        } else if (isSA) {
          navTeamLabel.textContent = 'Doctors & Admins';
        } else {
          navTeamLabel.textContent = 'Clinical Staff & Admins';
        }
      }

      const schedFilter = document.getElementById('scheduleDoctorFilter');
      if (schedFilter) {
        schedFilter.style.display = isSuperOrAdmin ? 'inline-block' : 'none';
        schedFilter.classList.toggle('hidden', !isSuperOrAdmin);
      }

      if (isPA) {
        // PA Role Scope: Overview, Appointments, Patients (subject to Doctor's granted permissions)
        const paPerms = (STATE.currentUser && STATE.currentUser.permissions) || { overview: true, appointments: true, patients: true, canBook: true, canReschedule: true, canBlock: false };
        const allowOverview = paPerms.overview !== false;
        const allowAppts = paPerms.appointments !== false;
        const allowPatients = paPerms.patients !== false;

        const navSchedule = document.getElementById('nav-schedule');
        if (navSchedule) {
          navSchedule.style.display = allowOverview ? 'flex' : 'none';
          navSchedule.classList.toggle('hidden', !allowOverview);
        }

        const navAppts = document.getElementById('nav-appointments');
        if (navAppts) {
          navAppts.style.display = allowAppts ? 'flex' : 'none';
          navAppts.classList.toggle('hidden', !allowAppts);
        }

        if (navPatients) {
          navPatients.style.display = allowPatients ? 'flex' : 'none';
          navPatients.classList.toggle('hidden', !allowPatients);
        }

        // Hide administrative/clinical tabs not authorized for PA
        const hiddenNavs = ['nav-prescriptions', 'nav-invoices', 'nav-settings', 'nav-pa', 'nav-chats', 'nav-team', 'nav-audit', 'nav-error-logs', 'nav-whatsapp-logs', 'nav-applications'];
        hiddenNavs.forEach(id => {
          const el = document.getElementById(id);
          if (el) {
            el.style.display = 'none';
            el.classList.add('hidden');
          }
        });
        if (currentUserRoleBadge) currentUserRoleBadge.textContent = 'Personal Assistant (PA)';
        if (roleHeaderBadge) roleHeaderBadge.textContent = 'PA Access (Overview, Appts, Patients)';

        const availableTabs = [];
        if (allowOverview) availableTabs.push('schedule');
        if (allowAppts) availableTabs.push('appointments');
        if (allowPatients) availableTabs.push('patients');
        if (availableTabs.length && !availableTabs.includes(STATE.activeSection)) {
          setTimeout(() => showSection(availableTabs[0]), 0);
        }
      }

      // Settings cards by role: Doctor and PA have clinical profile cards
      toggleEl('doctorOwnProfileCard', isDoc && !isPA);
      toggleEl('superadminSettingsBlock', isSuperOrAdmin);
      toggleEl('superadminHandoverBlock', isSA);
      toggleEl('settingsHoursCard', true);
      toggleEl('settingsCoreOpsWrapper', true);
      toggleEl('settingsApptApprovalCard', true);
      toggleEl('moreSettingsToggleRow', true);
      toggleEl('settingsAdminReadOnlyHint', false);

      toggleEl('settingsAppointmentTypesCard', true);
      toggleEl('settingsDiscountsCard', true);
      toggleEl('settingsPatientApprovalCard', true);
      toggleEl('settingsAssistantsCard', true);
      toggleEl('settingsLocationCard', true);

      // Super Admin, Admin, and Doctors have clinical editing access
      const canEditClinicSettings = isSuperOrAdmin || isDoc;
      document.querySelectorAll('[data-sa-edit-only="true"]').forEach(card => {
        card.querySelectorAll('input, select, textarea').forEach(inp => {
          inp.disabled = !canEditClinicSettings;
          inp.classList.toggle('bg-slate-100', !canEditClinicSettings);
          inp.classList.toggle('text-slate-500', !canEditClinicSettings);
        });
        card.querySelectorAll('.sa-save-btn').forEach(btn => {
          btn.classList.toggle('hidden', !canEditClinicSettings);
        });
        card.querySelectorAll('.sa-readonly-pill').forEach(pill => {
          pill.classList.toggle('hidden', canEditClinicSettings);
        });
      });

      const settingsSub = document.getElementById('settingsPageSubtitle');
      if (settingsSub) {
        if (isSA || isAdm) settingsSub.textContent = 'Master Administrator control over AI bot, WhatsApp QR, API keys, discounts, assistants & clinic rules.';
        else settingsSub.textContent = 'Clinical Portal: Manage profile, timings, appointment rules, discounts, and staff.';
      }

      const setTopHeaderUser = (initials, name, role) => {
        const topAv = document.getElementById('topHeaderAvatar');
        const topName = document.getElementById('topHeaderDoctorName');
        const topRole = document.getElementById('topHeaderDoctorRole');
        if (topAv) topAv.textContent = initials;
        if (topName) topName.textContent = name;
        if (topRole) topRole.textContent = role;
      };

      const setSidebarUser = (avatar, name, role) => {
        if (currentUserAvatar) currentUserAvatar.textContent = avatar;
        if (currentUserName) currentUserName.textContent = name;
        if (currentUserRoleBadge) currentUserRoleBadge.textContent = role;
      };

      if (isSA) {
        const name = STATE.userName || 'Super Admin';
        const initials = name.replace(/^(Prof\.|Dr\.)\s*/i, '').trim().charAt(0).toUpperCase() || 'SA';
        setSidebarUser(initials, name, 'Super Administrator');
        if (topGreeting) topGreeting.textContent = `Welcome, ${name}`;
        if (roleHeaderBadge) {
          roleHeaderBadge.textContent = 'Superadmin Workspace';
          roleHeaderBadge.className = 'hidden sm:inline-block ml-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200/80';
        }
        setTopHeaderUser(initials, name, 'Super Admin');
      } else if (isPA) {
        const name = STATE.userName || 'Executive PA';
        setSidebarUser('PA', name, 'Clinical Coordinator');
        if (topGreeting) topGreeting.textContent = `Welcome, ${name}`;
        if (roleHeaderBadge) {
          roleHeaderBadge.textContent = 'Clinical Coordinator';
          roleHeaderBadge.className = 'hidden sm:inline-block ml-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-cyan-50 text-cyan-800 border border-cyan-200/80';
        }
        setTopHeaderUser('PA', name, 'Clinical Coordinator');
      } else if (isAdm) {
        const name = STATE.userName || 'Clinic Admin';
        const initials = name.replace(/^(Prof\.|Dr\.)\s*/i, '').trim().charAt(0).toUpperCase() || 'AD';
        setSidebarUser(initials, name, 'Administrator');
        if (topGreeting) topGreeting.textContent = `Welcome, ${name}`;
        if (roleHeaderBadge) {
          roleHeaderBadge.textContent = 'Admin Workspace';
          roleHeaderBadge.className = 'hidden sm:inline-block ml-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-indigo-50 text-indigo-800 border border-indigo-200/80';
        }
        setTopHeaderUser(initials, name, 'Administrator');
      } else {
        const docName = STATE.userName || STATE.currentDoctor || 'Doctor';
        const docInitials = docName.replace(/^(Prof\.|Dr\.)\s*/i, '').trim().charAt(0).toUpperCase() || 'D';
        setSidebarUser(docInitials, docName, 'Consultant Specialist');
        if (topGreeting) topGreeting.textContent = `Welcome, ${docName}`;
        if (roleHeaderBadge) {
          roleHeaderBadge.textContent = 'Consultant Specialist';
          roleHeaderBadge.className = 'hidden sm:inline-block ml-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-800 border border-blue-200/80';
        }
        setTopHeaderUser(docInitials, docName, 'Consultant');
      }

      // Update sidebar group visibility cleanly
      updateNavGroupVisibility();
    }

    // Inline controls use global handlers; explicitly expose this function so
    // the mobile drawer works in both classic and module-wrapped deployments.
    window.toggleMobileSidebar = toggleMobileSidebar;

    /* Navigation Sections */
    function showSection(sectionId) {
      if (_hasUnsavedSettings && STATE.activeSection === 'settings' && sectionId !== 'settings') {
        const discard = window.confirm("You have unsaved changes in Settings! If you switch tabs, your unsaved changes will be lost.\n\nClick OK to discard changes and leave, or Cancel to stay in Settings.");
        if (!discard) {
          return false;
        }
        markSettingsClean();
      }
      if (document.startViewTransition) {
        document.startViewTransition(() => _showSectionInner(sectionId));
      } else {
        _showSectionInner(sectionId);
      }
    }

    // The dashboard navigation is also used by inline onclick attributes.
    window.showSection = showSection;

    function _showSectionInner(sectionId) {
      if (sectionId === 'chats') {
        _showSectionInner('pa');
        switchControlCenterTab('chats');
        return;
      }
      if (STATE.role === 'pa') {
        sectionId = 'appointments';
      }
      const isSuperOrAdmin = STATE.role === 'superadmin' || STATE.role === 'admin';
      const isDoctorRole = STATE.role === 'doctor';
      if (['applications', 'whatsapp-logs', 'error-logs', 'departments'].includes(sectionId) && !isSuperOrAdmin) {
        showToast('Restricted to Clinic Administrators', '');
        sectionId = 'schedule';
      }
      if (sectionId === 'departments') {
        renderDepartmentsSection();
      }
      if (sectionId === 'audit' && !isSuperOrAdmin && !isDoctorRole) {
        showToast('Restricted to Clinic Administrators and Doctors', '');
        sectionId = 'schedule';
      }
      if (sectionId === 'team' && !isSuperOrAdmin && !isDoctorRole) {
        showToast('Restricted to Administrators & Doctors', '');
        sectionId = 'schedule';
      }

      STATE.activeSection = sectionId;
      try {
        if (window.location.hash !== '#' + sectionId) {
          history.replaceState(null, '', '#' + sectionId);
        }
      } catch (e) {}
      const isPA = STATE.role === 'pa';
      const sections = ['schedule', 'prescriptions', 'applications', 'appointments', 'patients', 'invoices', 'pa', 'chats', 'team', 'departments', 'audit', 'error-logs', 'whatsapp-logs', 'settings'];
      sections.forEach(s => {
        const secElem = document.getElementById('section-' + s);
        const navElem = document.getElementById('nav-' + s);
        if (secElem) {
          secElem.classList.toggle('hidden', s !== sectionId);
        }
        if (navElem) {
          const shouldHide = (
            (['pa', 'chats', 'audit', 'error-logs', 'whatsapp-logs', 'departments'].includes(s) && !isSuperOrAdmin) ||
            (s === 'applications' && !isSuperOrAdmin) ||
            (s === 'team' && !isSuperOrAdmin && !isDoctorRole) ||
            (isPA && ['prescriptions', 'invoices', 'settings', 'team'].includes(s))
          );
          if (shouldHide) {
            navElem.style.display = 'none';
            navElem.classList.add('hidden');
          } else {
            navElem.style.display = 'flex';
            navElem.classList.remove('hidden');
            navElem.className = s === sectionId
              ? "w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-left transition-colors active-nav"
              : "w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-left hover:bg-slate-800 hover:text-white transition-colors text-slate-300";
          }
        }
      });
      updateNavGroupVisibility();

      // Strict Floating Save Banner scoping: ONLY show on Settings tab
      const banner = document.getElementById('unsavedChangesFloatingBanner');
      if (banner) {
        if (sectionId === 'settings' && _hasUnsavedSettings) {
          banner.style.display = 'flex';
          banner.classList.remove('hidden');
        } else {
          banner.style.display = 'none';
          banner.classList.add('hidden');
        }
      }

      toggleMobileSidebar(false);
      if (sectionId === 'appointments') renderAppointmentsTable();
      if (sectionId === 'invoices') renderInvoicesSection();
      if (sectionId === 'prescriptions') renderPrescriptionsSection();
      if (sectionId === 'patients') renderPatientsGrid();
      if (sectionId === 'schedule') renderSlotsGrid();
      if (sectionId === 'applications') renderApplicationsTable();
      if (sectionId === 'pa') {
        loadDoctorPAData();
        loadGuardrails();
        const chatsTab = document.getElementById('controlCenterTab-chats');
        if (chatsTab && !chatsTab.classList.contains('hidden')) {
          loadWhatsAppChats();
        }
      }
      if (sectionId === 'team') renderTeamSection();
      if (sectionId === 'chats') loadWhatsAppChats();
      if (sectionId === 'audit') renderAuditLogSection();
      if (sectionId === 'error-logs') loadErrorLogs();
      if (sectionId === 'whatsapp-logs') loadWhatsAppDiagnostics();
      if (sectionId === 'settings' && isSuperOrAdmin) {
        loadSuperAdminConfig();
        refreshWaStatus();
      }
    }

    function switchControlCenterTab(tab) {
      const promptTab = document.getElementById('controlCenterTab-prompt');
      const chatsTab = document.getElementById('controlCenterTab-chats');
      const btnPrompt = document.getElementById('tabBtn-ai-prompt');
      const btnChats = document.getElementById('tabBtn-ai-chats');

      if (tab === 'chats') {
        if (promptTab) promptTab.classList.add('hidden');
        if (chatsTab) chatsTab.classList.remove('hidden');
        if (btnPrompt) {
          btnPrompt.className = "px-4 py-2 rounded-lg text-xs font-semibold transition-all text-slate-600 hover:text-slate-900 flex items-center gap-2 cursor-pointer";
        }
        if (btnChats) {
          btnChats.className = "px-4 py-2 rounded-lg text-xs font-bold transition-all bg-white text-slate-900 shadow-xs flex items-center gap-2 cursor-pointer";
        }
        loadWhatsAppChats();
      } else {
        if (chatsTab) chatsTab.classList.add('hidden');
        if (promptTab) promptTab.classList.remove('hidden');
        if (btnPrompt) {
          btnPrompt.className = "px-4 py-2 rounded-lg text-xs font-bold transition-all bg-white text-slate-900 shadow-xs flex items-center gap-2 cursor-pointer";
        }
        if (btnChats) {
          btnChats.className = "px-4 py-2 rounded-lg text-xs font-semibold transition-all text-slate-600 hover:text-slate-900 flex items-center gap-2 cursor-pointer";
        }
        loadDoctorPAData();
        loadGuardrails();
      }
    }

    function handlePARefresh() {
      const chatsTab = document.getElementById('controlCenterTab-chats');
      const isChatsTab = chatsTab && !chatsTab.classList.contains('hidden');
      loadDoctorPAData();
      loadGuardrails();
      if (isChatsTab) {
        loadWhatsAppChats();
      }
    }

    /* ================================================= */
    /* CLINICAL APPOINTMENT SCHEDULER ENGINE & TIMINGS   */
    /* ================================================= */
    const DAYS_OF_WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const FULL_DAY_NAMES = {
      'Mon': 'Monday', 'Tue': 'Tuesday', 'Wed': 'Wednesday', 'Thu': 'Thursday',
      'Fri': 'Friday', 'Sat': 'Saturday', 'Sun': 'Sunday'
    };

    const DEFAULT_CLINIC_HOURS = {
      Mon: { isOpen: true, start: '07:00 PM', end: '09:00 PM', hasEvening: false, eveStart: '07:00 PM', eveEnd: '09:00 PM' },
      Tue: { isOpen: true, start: '07:00 PM', end: '09:00 PM', hasEvening: false, eveStart: '07:00 PM', eveEnd: '09:00 PM' },
      Wed: { isOpen: true, start: '07:00 PM', end: '09:00 PM', hasEvening: false, eveStart: '07:00 PM', eveEnd: '09:00 PM' },
      Thu: { isOpen: true, start: '07:00 PM', end: '09:00 PM', hasEvening: false, eveStart: '07:00 PM', eveEnd: '09:00 PM' },
      Fri: { isOpen: true, start: '07:00 PM', end: '09:00 PM', hasEvening: false, eveStart: '07:00 PM', eveEnd: '09:00 PM' },
      Sat: { isOpen: true, start: '07:00 PM', end: '09:00 PM', hasEvening: false, eveStart: '07:00 PM', eveEnd: '09:00 PM' },
      Sun: { isOpen: false, start: '07:00 PM', end: '09:00 PM', hasEvening: false, eveStart: '07:00 PM', eveEnd: '09:00 PM' }
    };

    function parseDoctorTimingsToHours(timingsStr) {
      const txt = String(timingsStr || '').trim();
      if (!txt) return null;

      const dayKeys = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const dayTokens = {
        sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2,
        wed: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4,
        fri: 5, friday: 5, sat: 6, saturday: 6
      };

      const openSet = new Set();
      const lower = txt.toLowerCase();
      if (/\b7 days\b|\bincluding sunday\b/i.test(lower)) {
        dayKeys.forEach(d => openSet.add(d));
      } else if (/\bdaily\b|\bevery\s*day\b|\ball days\b/i.test(lower)) {
        ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].forEach(d => openSet.add(d));
      } else {
        const rangeMatch = lower.match(/\b(mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday|sun|sunday)\s*(?:-|to|–|—)\s*(mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday|sun|sunday)\b/i);
        if (rangeMatch) {
          let sIdx = dayTokens[rangeMatch[1].toLowerCase()];
          const eIdx = dayTokens[rangeMatch[2].toLowerCase()];
          if (sIdx !== undefined && eIdx !== undefined) {
            for (let step = 0; step < 7; step++) {
              const idx = (sIdx + step) % 7;
              openSet.add(dayKeys[idx]);
              if (idx === eIdx) break;
            }
          }
        }
        Object.keys(dayTokens).forEach(tok => {
          if (new RegExp(`\\b${tok}\\b`, 'i').test(lower)) {
            openSet.add(dayKeys[dayTokens[tok]]);
          }
        });
        if (openSet.size === 0) {
          ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].forEach(d => openSet.add(d));
        }
      }

      // Clinic policy: Sundays are closed unless explicitly stated
      if (!/\bincluding sunday\b|\bsunday open\b/i.test(lower)) {
        openSet.delete('Sun');
      }

      const ranges = [];
      const rangeRegex = /(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/gi;
      let match;
      while ((match = rangeRegex.exec(txt)) !== null) {
        let h1 = parseInt(match[1], 10);
        const m1 = parseInt(match[2] || '0', 10);
        let ap1 = match[3] ? match[3].toUpperCase() : '';
        let h2 = parseInt(match[4], 10);
        const m2 = parseInt(match[5] || '0', 10);
        let ap2 = match[6] ? match[6].toUpperCase() : '';
        if (!ap2 && ap1) ap2 = ap1;
        if (!ap1 && ap2) ap1 = (h1 <= h2 || h1 === 12) ? ap2 : (ap2 === 'PM' ? 'AM' : 'PM');
        if (!ap1 && !ap2) {
          ap1 = (h1 >= 1 && h1 <= 7) ? 'PM' : 'AM';
          ap2 = (h2 >= 1 && h2 <= 10) ? 'PM' : ap1;
        }
        const sMins = parseTimeToMinutes(`${h1}:${String(m1).padStart(2, '0')} ${ap1}`);
        const eMins = parseTimeToMinutes(`${h2}:${String(m2).padStart(2, '0')} ${ap2}`);
        if (sMins !== null && eMins !== null && eMins > sMins) {
          ranges.push({
            sMins,
            eMins,
            startStr: formatMinutesToTime(sMins).replace(/^(\d):/, '0$1:'),
            endStr: formatMinutesToTime(eMins).replace(/^(\d):/, '0$1:')
          });
        }
      }

      if (ranges.length === 0) return null;

      let dayRange = ranges.find(r => r.sMins < 17 * 60) || null;
      let eveRange = ranges.find(r => r.sMins >= 17 * 60) || null;
      const result = {};
      dayKeys.forEach(day => {
        result[day] = {
          isOpen: openSet.has(day),
          start: dayRange ? dayRange.startStr : (eveRange ? eveRange.startStr : '07:00 PM'),
          end: dayRange ? dayRange.endStr : (eveRange ? eveRange.endStr : '09:00 PM'),
          hasEvening: Boolean(dayRange && eveRange),
          eveStart: eveRange ? eveRange.startStr : '07:00 PM',
          eveEnd: eveRange ? eveRange.endStr : '09:00 PM'
        };
      });
      return result;
    }

    function getDoctorClinicHours(doctorName) {
      const doc = doctorName || STATE.currentDoctor || (STATE.doctors[0] && STATE.doctors[0].name) || 'Consultant';
      const docKey = doc.toLowerCase().replace(/[^a-z0-9]/g, '_');

      // 1. Check local storage first for real-time doctor overrides
      const custom = localStorage.getItem('cc_hours_' + docKey);
      if (custom) {
        try {
          const parsed = JSON.parse(custom);
          if (parsed && typeof parsed === 'object') return parsed;
        } catch(e) {}
      }

      // 2. Check in-memory STATE.doctorHours
      if (STATE.doctorHours && STATE.doctorHours[docKey] && typeof STATE.doctorHours[docKey] === 'object') {
        return STATE.doctorHours[docKey];
      }

      // 3. Check doctors roster
      const matchedDoc = (STATE.doctors || []).find(d => d.name && slotDoctorMatch(d.name, doc));
      if (matchedDoc) {
        if (matchedDoc.clinicHours && typeof matchedDoc.clinicHours === 'object') {
          return matchedDoc.clinicHours;
        }
        const parsedFromTimings = parseDoctorTimingsToHours(matchedDoc.timings);
        if (parsedFromTimings) return parsedFromTimings;
      }

      // 4. Check applications
      const apps = getStoredApplications();
      const matchedApp = apps.find(a => a.name && (a.name.toLowerCase() === doc.toLowerCase() || a.name.toLowerCase().includes(doc.toLowerCase())));
      if (matchedApp && matchedApp.clinicHours && typeof matchedApp.clinicHours === 'object') {
        return matchedApp.clinicHours;
      }
      return JSON.parse(JSON.stringify(DEFAULT_CLINIC_HOURS));
    }

    function saveDoctorClinicHours(doctorName, hoursObj) {
      const doc = doctorName || STATE.currentDoctor || (STATE.doctors[0] && STATE.doctors[0].name) || 'Consultant';
      const docKey = doc.toLowerCase().replace(/[^a-z0-9]/g, '_');
      const storedKey = 'cc_hours_' + docKey;
      localStorage.setItem(storedKey, JSON.stringify(hoursObj));
      if (!STATE.doctorHours) STATE.doctorHours = {};
      STATE.doctorHours[docKey] = hoursObj;
    }

    function parseTimeToMinutes(timeStr) {
      if (!timeStr) return null;
      const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
      if (!match) return null;
      let h = parseInt(match[1], 10);
      const m = parseInt(match[2], 10);
      const ampm = (match[3] || 'AM').toUpperCase();
      if (ampm === 'PM' && h < 12) h += 12;
      if (ampm === 'AM' && h === 12) h = 0;
      return h * 60 + m;
    }

    function formatMinutesToTime(mins) {
      let h = Math.floor(mins / 60);
      const m = mins % 60;
      const ampm = h >= 12 ? 'PM' : 'AM';
      let displayH = h % 12;
      if (displayH === 0) displayH = 12;
      return `${displayH}:${m === 0 ? '00' : (m < 10 ? '0' + m : m)} ${ampm}`;
    }

    function splitTimeParts(timeStr) {
      if (!timeStr) return ['09', '00', 'AM'];
      const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
      if (!match) return ['09', '00', 'AM'];
      return [match[1].padStart(2, '0'), match[2], (match[3] || 'AM').toUpperCase()];
    }

    function renderHourOptions(selectedHour) {
      const hours = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];
      return hours.map(h => `<option value="${h}" ${h === selectedHour ? 'selected' : ''}>${parseInt(h, 10)}</option>`).join('');
    }

    function renderMinOptions(selectedMin) {
      const mins = ['00', '15', '20', '30', '45'];
      return mins.map(m => `<option value="${m}" ${m === selectedMin ? 'selected' : ''}>${m}</option>`).join('');
    }

    /* Day-Aware & Shift-Aware Slot Time Generation */
    function generateSlotTimes(dateStr, doctorName) {
      const dStr = dateStr || STATE.selectedDate || '2026-11-10';
      const targetDoc = doctorName || STATE.currentDoctor;
      const d = new Date(dStr + 'T12:00:00');
      const dayIndex = d.getDay();
      const dayName = DAYS_OF_WEEK[dayIndex];

      const docHours = getDoctorClinicHours(targetDoc);
      const dayConfig = docHours[dayName] || { isOpen: false };

      if (!dayConfig.isOpen) {
        return {
          isClosed: true,
          dayConfig: dayConfig,
          dayName: FULL_DAY_NAMES[dayName] || dayName,
          dayCode: dayName,
          date: dStr,
          slots: []
        };
      }

      const slots = [];
      const seenTimes = new Set();
      const step = STATE.slotLength || 15;

      // 1. Primary Consultation Hours (e.g. 7:00 PM – 9:00 PM, filling all 10 slots)
      const startMins = parseTimeToMinutes(dayConfig.start || '07:00 PM');
      const endMins = parseTimeToMinutes(dayConfig.end || '09:00 PM');

      if (startMins !== null && endMins !== null && endMins > startMins) {
        for (let cur = startMins; cur + step <= endMins; cur += step) {
          const tStr = formatMinutesToTime(cur);
          if (!seenTimes.has(tStr)) {
            seenTimes.add(tStr);
            slots.push({ time: tStr, shift: (startMins >= 17 * 60 ? 'evening' : 'day'), status: 'Available' });
          }
        }
      }

      // 2. Secondary Shift (if doctor configured a second consultation window)
      if (dayConfig.hasEvening) {
        const eveStartMins = parseTimeToMinutes(dayConfig.eveStart || '07:00 PM');
        const eveEndMins = parseTimeToMinutes(dayConfig.eveEnd || '09:00 PM');
        if (eveStartMins !== null && eveEndMins !== null && eveEndMins > eveStartMins) {
          for (let cur = eveStartMins; cur + step <= eveEndMins; cur += step) {
            const tStr = formatMinutesToTime(cur);
            if (!seenTimes.has(tStr)) {
              seenTimes.add(tStr);
              slots.push({ time: tStr, shift: 'evening', status: 'Available' });
            }
          }
        }
      }

      return {
        isClosed: slots.length === 0,
        dayConfig: dayConfig,
        dayName: FULL_DAY_NAMES[dayName] || dayName,
        dayCode: dayName,
        date: dStr,
        slots: slots
      };
    }

    function updateShiftBadges(dayConfig, isClosed) {
      const dayBadge = document.getElementById('shiftDayBadge');
      const eveBadge = document.getElementById('shiftEveBadge');
      if (!dayBadge || !eveBadge) return;

      if (isClosed || !dayConfig || !dayConfig.isOpen) {
        dayBadge.textContent = 'Closed';
        dayBadge.className = 'px-3 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200';
        eveBadge.classList.add('hidden');
        return;
      }

      const sMins = parseTimeToMinutes(dayConfig.start);
      const eMins = parseTimeToMinutes(dayConfig.end);
      if (sMins !== null && eMins !== null && eMins > sMins) {
        dayBadge.textContent = `${dayConfig.start} – ${dayConfig.end}`;
        dayBadge.className = 'px-3 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200 shadow-2xs';
        dayBadge.classList.remove('hidden');
      } else {
        dayBadge.classList.add('hidden');
      }

      if (dayConfig.hasEvening) {
        const eStart = dayConfig.eveStart || '07:00 PM';
        const eEnd = dayConfig.eveEnd || '09:00 PM';
        eveBadge.textContent = `Shift 2: ${eStart} – ${eEnd}`;
        eveBadge.className = 'px-3 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 shadow-2xs';
        eveBadge.classList.remove('hidden');
      } else {
        eveBadge.classList.add('hidden');
      }
    }

    function slotDoctorMatch(a, b) {
      const ca = String(a || '').toLowerCase().replace(/^(prof\.?\s*)?dr\.?\s+/i, '').replace(/\(.*?\)/g, '').trim();
      const cb = String(b || '').toLowerCase().replace(/^(prof\.?\s*)?dr\.?\s+/i, '').replace(/\(.*?\)/g, '').trim();
      if (!ca || !cb) return false;
      const ta = ca.split(/\s+/).pop();
      const tb = cb.split(/\s+/).pop();
      return ca === cb || (ta && ta.length > 2 && cb.includes(ta)) || (tb && tb.length > 2 && ca.includes(tb));
    }

    function normalize12h(tStr) {
      return String(tStr || '').trim().replace(/^0/, '').toUpperCase();
    }

    function pgTo12hFromBlock(pgTime) {
      return normalize12h(formatPgTimeTo12h(pgTime));
    }

    /* Render Slots Grid (MyMedin Layout + Off Days + Blocked Slots + Queue Tokens) */
        /* Render Skeleton Screens (Matching 5-Column Slot Geometry) */
    function renderSlotsSkeleton() {
      const container = document.getElementById('slotsContainer');
      if (!container) return;
      container.innerHTML = Array.from({ length: 10 }).map(() => `
        <div class="p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 bg-white shadow-2xs animate-pulse space-y-3 min-h-[96px]">
          <div class="flex items-center justify-between">
            <div class="h-4 w-16 bg-slate-200 rounded-md"></div>
            <div class="h-3.5 w-10 bg-slate-100 rounded-full"></div>
          </div>
          <div class="h-4 w-20 bg-slate-100 rounded-md"></div>
          <div class="pt-1 flex items-center justify-between">
            <div class="h-3 w-12 bg-slate-100 rounded"></div>
            <div class="h-3 w-8 bg-slate-100 rounded"></div>
          </div>
        </div>
      `).join('');
    }

    function renderAllDoctorsSlotsGrid(container, blockedList) {
      const uniqueDocs = [];
      const seenDoc = new Set();
      (STATE.doctors || []).forEach(d => {
        const n = (d && d.name ? d.name : '').trim();
        if (n && !seenDoc.has(n.toLowerCase())) {
          seenDoc.add(n.toLowerCase());
          uniqueDocs.push(d);
        }
      });

      const allDayApts = (appointments || []).filter(a =>
        a && a.date === STATE.selectedDate && a.status !== 'cancelled'
      );

      const allSlotsMap = new Map();
      let firstOpenConfig = null;
      uniqueDocs.forEach(d => {
        const isDocFullDayBlocked = blockedList.some(b =>
          b.date === STATE.selectedDate &&
          b.fullDay &&
          (b.doctorName === 'ALL' || slotDoctorMatch(b.doctorName, d.name))
        );
        if (isDocFullDayBlocked) return;
        const res = generateSlotTimes(STATE.selectedDate, d.name);
        if (!res.isClosed) {
          if (!firstOpenConfig) firstOpenConfig = res.dayConfig;
          (res.slots || []).forEach(s => {
            const norm = normalize12h(s.time);
            if (!allSlotsMap.has(norm)) {
              const mins = parseTimeToMinutes(s.time);
              allSlotsMap.set(norm, {
                time: s.time,
                shift: s.shift,
                mins: mins !== null ? mins : 9999
              });
            }
          });
        }
      });

      // Ensure every booked appointment on this date appears even if outside standard hours
      allDayApts.forEach(a => {
        const norm = normalize12h(a.time || '');
        if (norm && !allSlotsMap.has(norm)) {
          const mins = parseTimeToMinutes(a.time);
          allSlotsMap.set(norm, {
            time: a.time,
            shift: (mins !== null && mins >= 17 * 60) ? 'evening' : 'day',
            mins: mins !== null ? mins : 9999
          });
        }
      });

      const sortedSlots = Array.from(allSlotsMap.entries())
        .sort((a, b) => a[1].mins - b[1].mins);

      const bookedText = document.getElementById('bookedCountText');
      if (sortedSlots.length === 0) {
        updateShiftBadges(null, true);
        if (bookedText) bookedText.textContent = '0 booked';
        container.innerHTML = `
          <div class="col-span-full py-12 px-6 bg-slate-50 border-2 border-dashed border-slate-200 rounded-3xl text-center space-y-3">
            <div class="w-12 h-12 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center mx-auto text-xl font-bold">📅</div>
            <div>
              <h4 class="text-base font-bold text-slate-800">No Slots Open on ${STATE.selectedDate}</h4>
              <p class="text-xs text-slate-500 max-w-md mx-auto mt-1">No doctors have open consultation slots or appointments on this date.</p>
            </div>
            <div class="flex items-center justify-center gap-2 pt-1">
              <button data-onclick="goToNextOpenDay()" class="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold text-xs hover:bg-blue-700 transition">Jump to Next Open Day</button>
            </div>
          </div>
        `;
        return;
      }

      updateShiftBadges(firstOpenConfig || { isOpen: true, start: '07:00 PM', end: '09:00 PM' }, false);

      let bookedCount = 0;
      container.innerHTML = sortedSlots.map(([slotNorm, slotObj], idx) => {
        const slotApts = allDayApts.filter(a => normalize12h(a.time) === slotNorm);
        bookedCount += slotApts.length;

        const docSet = new Set();
        slotApts.forEach(a => {
          docSet.add((a.doctorName || 'Consultant').trim().toLowerCase());
        });
        const doctorCount = docSet.size;
        const safeTimeAttr = escapeHtml(slotObj.time).replace(/'/g, '&#39;');

        if (doctorCount > 0) {
          const isMulti = doctorCount > 1;
          const cardTheme = isMulti
            ? 'bg-blue-50 border-blue-300 text-blue-950'
            : 'bg-emerald-50 border-emerald-200 text-emerald-950';
          const dotColor = isMulti ? 'bg-blue-600' : 'bg-emerald-500';
          const docLabel = doctorCount === 1 ? '1 doctor' : `${doctorCount} doctors`;
          return `
            <div data-onclick="openAllModeSlotModal('${safeTimeAttr}')" class="slot-card ${cardTheme} rounded-2xl p-4 border shadow-xs cursor-pointer hover:shadow-md hover:-translate-y-0.5 transition min-h-[76px] flex flex-col justify-between">
              <div class="flex items-center justify-between gap-1">
                <span class="text-sm font-bold tnum">${escapeHtml(slotObj.time)}</span>
                <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white/80 border border-slate-200 text-slate-700">${docLabel}</span>
              </div>
              <div class="flex items-center gap-1.5 mt-2">
                <span class="w-2 h-2 rounded-full ${dotColor} shrink-0"></span>
                <span class="text-[11px] font-bold uppercase tracking-wide opacity-80">Click to view</span>
              </div>
            </div>
          `;
        }

        return `
          <div data-onclick="openAllModeSlotModal('${safeTimeAttr}')" class="slot-card bg-white rounded-2xl p-4 border border-slate-200 hover:border-blue-500 hover:-translate-y-0.5 hover:shadow-md cursor-pointer group transition-fluid slot-stagger min-h-[76px] flex flex-col justify-between" style="--i: ${idx}; animation-delay: calc(var(--i, 0) * 16ms);">
            <div class="text-sm font-bold text-slate-900 group-hover:text-blue-600 transition-colors tnum">${escapeHtml(slotObj.time)}</div>
            <div class="text-xs text-slate-400 mt-1 flex items-center justify-between">
              <span class="font-medium text-slate-500">0 doctors</span>
              ${slotObj.shift === 'evening' ? '<span class="text-[9px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 px-1.5 py-0.5 rounded tnum optical-center">7-9 PM</span>' : ''}
            </div>
          </div>
        `;
      }).join('');

      if (bookedText) bookedText.textContent = `${bookedCount} booked`;
    }

    function openAllModeSlotModal(timeStr) {
      const modal = document.getElementById('allModeSlotModal');
      const titleEl = document.getElementById('allSlotModalTitle');
      const subEl = document.getElementById('allSlotModalSubtitle');
      const bodyEl = document.getElementById('allSlotModalBody');
      if (!modal || !bodyEl) return;

      STATE._allModeActiveTime = timeStr;
      const targetNorm = normalize12h(timeStr);
      const slotApts = (appointments || []).filter(a =>
        a && a.date === STATE.selectedDate &&
        a.status !== 'cancelled' &&
        normalize12h(a.time) === targetNorm
      );

      const groupedByDoc = new Map();
      slotApts.forEach(apt => {
        const docName = (apt.doctorName || 'Consultant').trim();
        const key = docName.toLowerCase();
        if (!groupedByDoc.has(key)) {
          groupedByDoc.set(key, { doctorName: docName, items: [] });
        }
        groupedByDoc.get(key).items.push(apt);
      });

      const docCount = groupedByDoc.size;
      if (titleEl) titleEl.textContent = `${timeStr} · ${STATE.selectedDate}`;
      if (subEl) {
        subEl.textContent = docCount === 0
          ? 'No doctors have an appointment at this time'
          : (docCount === 1
            ? '1 doctor has an appointment at this time'
            : `${docCount} doctors have appointments at this time`);
      }

      if (docCount === 0) {
        bodyEl.innerHTML = `
          <div class="py-6 text-center text-slate-500 space-y-2">
            <p class="font-semibold text-slate-700">No appointments booked for ${escapeHtml(timeStr)}.</p>
            <p class="text-[11px] text-slate-400">Click "+ Book Appointment" below to schedule a patient for any doctor.</p>
          </div>
        `;
      } else {
        bodyEl.innerHTML = Array.from(groupedByDoc.values()).map(group => `
          <div class="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <span class="font-bold text-slate-900 text-sm">${escapeHtml(group.doctorName)}</span>
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">${group.items.length} appt${group.items.length > 1 ? 's' : ''}</span>
            </div>
            <div class="space-y-1.5">
              ${group.items.map(apt => `
                <div class="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-slate-200">
                  <div class="min-w-0">
                    <p class="font-semibold text-slate-800 truncate">${escapeHtml(apt.patientName || 'Patient')}</p>
                    <p class="text-[10px] text-slate-500 uppercase font-bold">${escapeHtml((apt.status || 'confirmed').replace(/_/g, ' '))}${apt.queueToken ? ` · #${escapeHtml(apt.queueToken)}` : ''}</p>
                  </div>
                  <button type="button" data-onclick="openAppointmentFromAllModal('${escapeHtml(apt.id)}')" class="shrink-0 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-[11px] border border-blue-200">
                    Manage
                  </button>
                </div>
              `).join('')}
            </div>
          </div>
        `).join('');
      }

      modal.classList.remove('hidden');
    }

    function closeAllModeSlotModal() {
      const modal = document.getElementById('allModeSlotModal');
      if (modal) modal.classList.add('hidden');
    }

    function openAppointmentFromAllModal(aptId) {
      closeAllModeSlotModal();
      openAppointmentActionModal(aptId);
    }

    function bookFromAllModeSlotModal() {
      const timeStr = STATE._allModeActiveTime || 'Custom Time';
      closeAllModeSlotModal();
      openSlotBooking(timeStr, timeStr === 'Custom Time');
    }

    function renderSlotsGrid() {
      const container = document.getElementById('slotsContainer');
      if (!container) return;

      try {
        const blockedList = STATE.blockedSlots || [];
        if (STATE.currentDoctor === 'ALL') {
          return renderAllDoctorsSlotsGrid(container, blockedList);
        }
        const dayOffBlock = blockedList.find(b =>
          b.date === STATE.selectedDate &&
          b.fullDay &&
          (b.doctorName === 'ALL' || slotDoctorMatch(b.doctorName, STATE.currentDoctor))
        );

        if (dayOffBlock) {
          updateShiftBadges(null, true);
          const bookedText = document.getElementById('bookedCountText');
          if (bookedText) bookedText.textContent = 'Doctor Off / Leave';
          container.innerHTML = `
            <div class="col-span-full py-10 px-6 bg-amber-50/60 border-2 border-dashed border-amber-300 rounded-3xl text-center space-y-3">
              <div class="w-14 h-14 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto text-2xl font-bold">🏖️</div>
              <div>
                <h4 class="text-lg font-bold text-slate-900">Off Day / Leave: ${STATE.selectedDate}</h4>
                <p class="text-xs text-slate-600 mt-1">${dayOffBlock.doctorName === 'ALL' ? 'Clinic-wide off day' : dayOffBlock.doctorName} · Reason: ${dayOffBlock.reason || 'Unavailable'}</p>
              </div>
              <div class="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button data-onclick="unblockSlotById('${dayOffBlock.id}')" class="px-4 py-2 rounded-xl bg-white border border-amber-300 text-amber-800 font-bold text-xs hover:bg-amber-100 transition">
                  ✓ Remove Off-Day Block
                </button>
                <button data-onclick="goToNextOpenDay()" class="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold text-xs hover:bg-blue-700 transition">
                  Jump to Next Open Day
                </button>
              </div>
            </div>
          `;
          return;
        }

        const result = generateSlotTimes(STATE.selectedDate);
        const bookedText = document.getElementById('bookedCountText');

        if (result.isClosed) {
          updateShiftBadges(result.dayConfig, true);
          if (bookedText) bookedText.textContent = 'Clinic Closed';
          container.innerHTML = `
            <div class="col-span-full py-12 px-6 bg-slate-50 border-2 border-dashed border-slate-300 rounded-3xl text-center space-y-4">
              <div class="w-16 h-16 rounded-full bg-slate-200 text-slate-500 flex items-center justify-center mx-auto text-2xl font-bold">
                🏥
              </div>
              <div>
                <h4 class="text-lg font-bold text-slate-800">Clinic Closed on ${result.dayName}</h4>
                <p class="text-xs text-slate-500 max-w-md mx-auto mt-1">${STATE.currentDoctor} does not have standard consultation slots configured for ${result.dayName}s.</p>
              </div>
              <div class="flex flex-wrap items-center justify-center gap-2 pt-2">
                <button data-onclick="goToNextOpenDay()" class="px-4 py-2.5 rounded-xl bg-blue-600 text-white font-bold text-xs shadow-xs hover:bg-blue-700 transition flex items-center gap-1.5">
                  <span>Jump to Next Open Day</span>
                </button>
                <button data-onclick="enableEmergencyHoursToday()" class="px-4 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs shadow-xs hover:bg-amber-400 transition flex items-center gap-1.5">
                  <span>Open Emergency Hours Today</span>
                </button>
                <button data-onclick="showSection('settings')" class="px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold text-xs hover:bg-slate-50 transition flex items-center gap-1.5">
                  <span>Edit Hours in Settings</span>
                </button>
              </div>
            </div>
          `;
          return;
        }

        updateShiftBadges(result.dayConfig, false);
        let bookedCount = 0;
        const dayAppointments = (appointments || []).filter(a =>
          a && a.date === STATE.selectedDate &&
          a.status !== 'cancelled' &&
          slotDoctorMatch(a.doctorName, STATE.currentDoctor)
        );

        const standardTimes = new Set((result.slots || []).map(s => normalize12h(s.time)));
        const customAppointments = dayAppointments.filter(a => !standardTimes.has(normalize12h(a.time)));

        const renderBookedSlotCard = (apt, isCustom = false) => {
          bookedCount++;
          const aptStatus = apt.status || 'confirmed';
          const isResched = aptStatus === 'reschedule_pending';
          const isPending = aptStatus === 'pending';
          const cardTheme = isResched
            ? 'bg-amber-50 border-amber-300 text-amber-950'
            : (isPending ? 'bg-yellow-50 border-yellow-300 text-yellow-950' : (isCustom ? 'bg-indigo-50 border-indigo-200 text-indigo-950' : 'bg-emerald-50 border-emerald-200 text-emerald-950'));
          const dotColor = isResched ? 'bg-amber-500' : (isPending ? 'bg-yellow-500' : (isCustom ? 'bg-indigo-500' : 'bg-emerald-500'));
          const timeDisplay = apt.time || 'Consultation';
          const patientDisplay = escapeHtml(apt.patientName || 'Patient');
          return `
            <div data-onclick="openAppointmentActionModal('${apt.id}')" class="slot-card ${cardTheme} rounded-2xl p-4 border shadow-xs cursor-pointer hover:shadow-md transition">
              <div class="flex items-center justify-between gap-1">
                <span class="text-sm font-bold">${timeDisplay}</span>
                ${apt.queueToken ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white/80 border border-slate-200 text-slate-700">#${apt.queueToken}</span>` : ''}
              </div>
              <div class="flex items-center gap-1.5 mt-1">
                <span class="w-2 h-2 rounded-full ${dotColor} shrink-0"></span>
                <span class="text-xs font-semibold truncate">${patientDisplay}</span>
              </div>
              <p class="text-[10px] font-bold uppercase tracking-wide opacity-75 mt-1 truncate">${aptStatus.replace(/_/g, ' ')}</p>
            </div>
          `;
        };

        const customHtml = customAppointments.map(apt => renderBookedSlotCard(apt, true)).join('');

        if ((result.slots || []).length === 0 && customAppointments.length === 0) {
          container.innerHTML = `
            <div class="col-span-full py-12 px-6 bg-slate-50 border-2 border-dashed border-slate-200 rounded-3xl text-center space-y-3">
              <div class="w-12 h-12 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center mx-auto text-xl font-bold">📅</div>
              <div>
                <h4 class="text-base font-bold text-slate-800">No Consultation Slots on ${result.dayName}</h4>
                <p class="text-xs text-slate-500 max-w-md mx-auto mt-1">${STATE.currentDoctor} has no consultation hours configured for ${result.dayName}.</p>
              </div>
              <div class="flex items-center justify-center gap-2 pt-1">
                <button data-onclick="goToNextOpenDay()" class="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold text-xs hover:bg-blue-700 transition">Jump to Next Open Day</button>
              </div>
            </div>
          `;
          if (bookedText) bookedText.textContent = '0 booked';
          return;
        }

        container.innerHTML = customHtml + (result.slots || []).map((slot, idx) => {
          const slotNorm = normalize12h(slot.time);
          const slotBlock = blockedList.find(b =>
            b.date === STATE.selectedDate &&
            !b.fullDay &&
            (b.doctorName === 'ALL' || slotDoctorMatch(b.doctorName, STATE.currentDoctor)) &&
            pgTo12hFromBlock(b.time) === slotNorm
          );

          const apt = dayAppointments.find(a => normalize12h(a.time) === slotNorm);
          if (apt) return renderBookedSlotCard(apt, false);

          if (slotBlock) {
            return `
              <div data-onclick="unblockSlotById('${slotBlock.id}')" title="Click to unblock" class="slot-card bg-slate-100 rounded-2xl p-4 border border-slate-300 shadow-2xs cursor-pointer hover:bg-slate-200 transition">
                <div class="text-sm font-bold text-slate-600 line-through">${slot.time}</div>
                <div class="text-[11px] font-bold text-rose-600 mt-1 truncate">Blocked · Click to free</div>
              </div>
            `;
          }

          return `
            <div data-onclick="openSlotBookingWithOrigin('${slot.time}', event)" class="slot-card bg-white rounded-2xl p-4 border border-slate-200 hover:border-blue-500 hover:-translate-y-0.5 hover:shadow-md cursor-pointer group transition-fluid slot-stagger min-h-[76px] flex flex-col justify-between" style="--i: ${idx}; animation-delay: calc(var(--i, 0) * 16ms);">
              <div class="text-sm font-bold text-slate-900 group-hover:text-blue-600 transition-colors tnum">${slot.time}</div>
              <div class="text-xs text-slate-400 mt-1 flex items-center justify-between">
                <span class="font-medium text-slate-500">Available</span>
                ${slot.shift === 'evening' ? '<span class="text-[9px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 px-1.5 py-0.5 rounded tnum optical-center">7-9 PM</span>' : ''}
              </div>
            </div>
          `;
        }).join('');

        if (bookedText) bookedText.textContent = `${bookedCount} booked`;
      } catch (err) {
        console.error('Error rendering slots grid:', err);
        container.innerHTML = `
          <div class="col-span-full py-8 text-center text-rose-600 text-xs">
            Unable to render slots for ${STATE.selectedDate}. Please refresh.
          </div>
        `;
      }
    }

    function goToNextOpenDay() {
      if (STATE.currentDoctor === 'ALL') {
        let cur = new Date(STATE.selectedDate + 'T12:00:00');
        for (let i = 1; i <= 7; i++) {
          cur.setDate(cur.getDate() + 1);
          const dayName = DAYS_OF_WEEK[cur.getDay()];
          const anyOpen = (STATE.doctors || []).some(d => {
            const h = getDoctorClinicHours(d.name);
            return h[dayName] && h[dayName].isOpen;
          });
          if (anyOpen) {
            STATE.selectedDate = cur.toISOString().split('T')[0];
            updateDateSubtitle();
            renderSlotsGrid();
            showToast(`Navigated to next open clinic day: ${FULL_DAY_NAMES[dayName]} (${STATE.selectedDate})`, '');
            return;
          }
        }
        showToast('No open consultation days found in schedule', '');
        return;
      }
      const targetHoursDoc = STATE.currentDoctor === 'ALL'
        ? ((STATE.doctors && STATE.doctors[0] && STATE.doctors[0].name) || 'Consultant')
        : STATE.currentDoctor;
      const docHours = getDoctorClinicHours(targetHoursDoc);
      let cur = new Date(STATE.selectedDate + 'T12:00:00');
      for (let i = 1; i <= 7; i++) {
        cur.setDate(cur.getDate() + 1);
        const dayName = DAYS_OF_WEEK[cur.getDay()];
        if (docHours[dayName] && docHours[dayName].isOpen) {
          STATE.selectedDate = cur.toISOString().split('T')[0];
          updateDateSubtitle();
          renderSlotsGrid();
          showToast(`Navigated to next open clinic day: ${FULL_DAY_NAMES[dayName]} (${STATE.selectedDate})`, '');
          return;
        }
      }
      showToast('No open consultation days found in schedule', '');
    }

    async function enableEmergencyHoursToday() {
      const d = new Date(STATE.selectedDate + 'T12:00:00');
      const dayName = DAYS_OF_WEEK[d.getDay()];
      const targetHoursDoc = STATE.currentDoctor === 'ALL'
        ? ((STATE.doctors && STATE.doctors[0] && STATE.doctors[0].name) || 'Consultant')
        : STATE.currentDoctor;
      const docHours = getDoctorClinicHours(targetHoursDoc);
      docHours[dayName] = {
        isOpen: true,
        start: '10:00 AM',
        end: '02:00 PM',
        hasEvening: true,
        eveStart: '07:00 PM',
        eveEnd: '09:00 PM'
      };
      const docKey = (STATE.currentDoctor || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
      if (STATE.doctorHours && docKey) STATE.doctorHours[docKey] = docHours;
      saveDoctorClinicHours(STATE.currentDoctor, docHours);
      try {
        await fetch('/api/settings/hours', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ doctorName: STATE.currentDoctor, hours: docHours })
        });
      } catch (e) {}
      renderSlotsGrid();
      renderSettingsClinicHours();
      showToast(`Emergency hours unlocked for ${FULL_DAY_NAMES[dayName]}!`, '');
    }

    /* Time Formatting Helpers for Custom Slot Picker */
    function to24HourInput(timeStr) {
      const mins = parseTimeToMinutes(timeStr);
      if (mins === null) return '09:00';
      const h = String(Math.floor(mins / 60)).padStart(2, '0');
      const m = String(mins % 60).padStart(2, '0');
      return `${h}:${m}`;
    }

    function from24HourInput(val24) {
      if (!val24 || !val24.includes(':')) return '';
      const [hStr, mStr] = val24.split(':');
      const h = parseInt(hStr, 10);
      const m = parseInt(mStr, 10);
      return formatMinutesToTime(h * 60 + m);
    }

    function populateModalAppointmentTypes() {
      const sel = document.getElementById('modalAppointmentType');
      if (!sel) return;
      const types = Array.isArray(STATE.clinicSettings?.appointmentTypes) && STATE.clinicSettings.appointmentTypes.length
        ? STATE.clinicSettings.appointmentTypes
        : [
            { name: 'Consultation', duration: 20 },
            { name: 'Skin Checkup', duration: 20 },
            { name: 'PRP Session', duration: 40 },
            { name: 'Follow-up', duration: 15 }
          ];
      const prev = sel.value;
      sel.innerHTML = types.map(item => {
        const name = typeof item === 'string' ? item : item.name;
        const dur = typeof item === 'string' ? '' : (item.duration ? ` (${item.duration} min)` : '');
        return `<option value="${name}">${name}${dur}</option>`;
      }).join('');
      if (prev && Array.from(sel.options).some(o => o.value === prev)) {
        sel.value = prev;
      }
    }

    function syncCustomTimeFromSlot(slotTime) {
      const chosen = slotTime || document.getElementById('modalSlotSelect')?.value || STATE.activeSlotBooking || '7:00 PM';
      STATE.activeSlotBooking = chosen;
      const dateVal = document.getElementById('modalBookingDate')?.value || STATE.selectedDate;
      const labelEl = document.getElementById('modalSlotTime');
      if (labelEl) labelEl.textContent = `${chosen} · ${dateVal}`;
      const customInput = document.getElementById('modalCustomTime');
      if (customInput && chosen && chosen !== 'Custom Time') {
        customInput.value = to24HourInput(chosen);
      }
    }

    function refreshModalAvailableSlots(preferredTime = '') {
      const docName = document.getElementById('modalDoctorSelect')?.value || STATE.currentDoctor;
      const dateStr = document.getElementById('modalBookingDate')?.value || STATE.selectedDate;
      const slotSel = document.getElementById('modalSlotSelect');
      const blockedList = STATE.blockedSlots || [];

      const dayOffBlock = blockedList.find(b =>
        b.date === dateStr &&
        b.fullDay &&
        (b.doctorName === 'ALL' || slotDoctorMatch(b.doctorName, docName))
      );

      const generated = generateSlotTimes(dateStr, docName);
      const bookedTimes = new Set(
        appointments
          .filter(a => a.date === dateStr && a.status !== 'cancelled' && slotDoctorMatch(a.doctorName, docName))
          .map(a => normalize12h(a.time))
      );

      const availableSlots = (dayOffBlock || generated.isClosed)
        ? []
        : generated.slots.filter(s => {
            const norm = normalize12h(s.time);
            const isBlocked = blockedList.some(b =>
              b.date === dateStr &&
              !b.fullDay &&
              (b.doctorName === 'ALL' || slotDoctorMatch(b.doctorName, docName)) &&
              pgTo12hFromBlock(b.time) === norm
            );
            return !isBlocked && !bookedTimes.has(norm);
          });

      if (slotSel) {
        if (dayOffBlock) {
          slotSel.innerHTML = `<option value="">Doctor Off / Leave (${dayOffBlock.reason || 'Unavailable'})</option>`;
        } else if (availableSlots.length === 0) {
          if (['superadmin', 'admin', 'doctor', 'pa'].includes(STATE.role)) {
            slotSel.innerHTML = `
              <option value="7:00 PM">7:00 PM (Clinical Direct Booking)</option>
              <option value="7:15 PM">7:15 PM (Clinical Direct Booking)</option>
              <option value="7:30 PM">7:30 PM (Clinical Direct Booking)</option>
              <option value="8:00 PM">8:00 PM (Clinical Direct Booking)</option>
            `;
          } else {
            slotSel.innerHTML = `<option value="">No standard slots free (use Custom Time below)</option>`;
          }
        } else {
          slotSel.innerHTML = availableSlots.map(s => `<option value="${s.time}">${s.time}${s.shift === 'evening' ? ' (Evening)' : ''}</option>`).join('');
        }

        const prefNorm = normalize12h(preferredTime);
        if (preferredTime && availableSlots.some(s => normalize12h(s.time) === prefNorm)) {
          const exact = availableSlots.find(s => normalize12h(s.time) === prefNorm);
          slotSel.value = exact.time;
        } else if (availableSlots.length > 0 && !preferredTime) {
          slotSel.value = availableSlots[0].time;
        }
      }

      const activeTime = preferredTime || (availableSlots[0]?.time) || '7:00 PM';
      syncCustomTimeFromSlot(activeTime);
    }

    /* Slot Booking Modal Controls */
    function openSlotBooking(time, isCustomMode = false, overrideDoctor = null, overrideDate = null) {
      const canSetCustomTime = ['doctor', 'admin', 'superadmin'].includes(STATE.role);
      const customWrapper = document.getElementById('customTimeFieldWrapper');
      const docSelect = document.getElementById('modalDoctorSelect');
      const docWrapper = document.getElementById('modalDoctorFieldWrapper');
      const dateInput = document.getElementById('modalBookingDate');

      populateModalAppointmentTypes();

      const docs = STATE.doctors.length ? STATE.doctors : (STATE.currentDoctor && STATE.currentDoctor !== 'ALL' ? [{ name: STATE.currentDoctor }] : []);
      const defaultSelectedDoc = STATE.currentDoctor === 'ALL' ? (docs[0]?.name || '') : STATE.currentDoctor;
      const selectedDoc = (STATE.role === 'doctor')
        ? (defaultSelectedDoc || STATE.userName)
        : (overrideDoctor || defaultSelectedDoc || docs[0]?.name || '');

      if (docSelect) {
        docSelect.innerHTML = docs.map(d => `<option value="${d.name}">${d.name}</option>`).join('');
        const matched = docs.find(d => d.name === selectedDoc || slotDoctorMatch(d.name, selectedDoc));
        if (matched) {
          docSelect.value = matched.name;
        } else {
          docSelect.innerHTML = `<option value="${selectedDoc}">${selectedDoc}</option>` + docSelect.innerHTML;
          docSelect.value = selectedDoc;
        }
        docSelect.disabled = (STATE.role === 'doctor');
      }
      if (docWrapper && STATE.role === 'doctor') {
        docWrapper.classList.add('opacity-80');
      } else if (docWrapper) {
        docWrapper.classList.remove('opacity-80');
      }

      if (dateInput) {
        dateInput.value = overrideDate || STATE.selectedDate || TODAY_ISO;
      }

      const cleanTime = (isCustomMode || !time || time === 'Custom Time') ? '' : time;
      refreshModalAvailableSlots(cleanTime);

      if (customWrapper) {
        customWrapper.classList.toggle('hidden', !canSetCustomTime);
      }
      const customInput = document.getElementById('modalCustomTime');
      if (customInput) {
        if (canSetCustomTime) {
          customInput.value = to24HourInput(STATE.activeSlotBooking || '7:00 PM');
        } else {
          customInput.value = '';
        }
      }

      document.getElementById('bookingModal').classList.remove('hidden');
    }

    function openNewBookingModal() {
      const defaultDoc = STATE.currentDoctor || (docs[0] && docs[0].name) || 'Consultant';
      openSlotBooking('', false, defaultDoc, STATE.selectedDate || TODAY_ISO);
    }

    function closeBookingModal() {
      document.getElementById('bookingModal').classList.add('hidden');
      document.getElementById('slotBookingForm').reset();
    }

    async function handleSlotBookingSubmit(e) {
      e.preventDefault();
      const submitBtn = e.target?.querySelector('button[type="submit"]');
      if (submitBtn) {
        if (submitBtn.disabled) return;
        submitBtn.disabled = true;
        submitBtn.classList.add('pointer-events-none', 'opacity-70');
      }

      const patientName = document.getElementById('modalPatientName').value.trim();
      const patientPhone = document.getElementById('modalPatientPhone').value.trim();
      let doctorName = document.getElementById('modalDoctorSelect')?.value || STATE.currentDoctor || (STATE.doctors[0] && STATE.doctors[0].name) || 'Consultant';
      if (STATE.role === 'doctor') {
        doctorName = STATE.currentDoctor || STATE.userName;
      }
      const appointmentDate = document.getElementById('modalBookingDate')?.value || STATE.selectedDate || TODAY_ISO;
      const service = document.getElementById('modalAppointmentType').value;
      const notes = document.getElementById('modalNotes')?.value.trim() || '';

      let chosenTime = document.getElementById('modalSlotSelect')?.value || STATE.activeSlotBooking || '';
      const canSetCustomTime = ['doctor', 'admin', 'superadmin', 'pa'].includes(STATE.role);
      const customVal = document.getElementById('modalCustomTime')?.value;
      if (canSetCustomTime && customVal) {
        chosenTime = from24HourInput(customVal);
      }

      if (!chosenTime) {
        chosenTime = '7:00 PM';
      }

      // Optimistic UI: Apply immediately so user gets 0ms instant feedback
      const tempAptId = 'apt_' + Date.now();
      const localApt = {
        id: tempAptId,
        patientName: patientName,
        patientPhone: patientPhone.replace(/@.+/, ''),
        rawPhone: patientPhone,
        doctorName: doctorName,
        time: formatPgTimeTo12h(chosenTime),
        pgTime: chosenTime,
        date: appointmentDate,
        service: service || 'Consultation',
        status: 'confirmed',
        channel: 'dashboard',
        queueToken: null,
        rescheduleRequest: null
      };

      // Pin locally so background syncs never drop it
      if (!window._pinnedLocalAppointments) window._pinnedLocalAppointments = new Map();
      window._pinnedLocalAppointments.set(tempAptId, localApt);

      appointments = [localApt, ...appointments];
      STATE.appointments = appointments;
      closeBookingModal();
      renderAppointmentsTable();
      renderSlotsGrid();
      showToast(`Appointment reserved for ${patientName} at ${chosenTime}!`, 'success');

      try {
        const res = await fetch('/api/appointments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            patientName,
            patientPhone,
            doctorName,
            appointmentDate,
            appointmentTime: chosenTime,
            service,
            notes,
            channel: 'dashboard'
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Database save failed');
        if (data.appointment && data.appointment.id) {
          const idx = appointments.findIndex(a => a.id === tempAptId);
          if (idx !== -1) {
            appointments[idx].id = data.appointment.id;
            appointments[idx].status = data.appointment.status || 'confirmed';
          }
          if (window._pinnedLocalAppointments) {
            window._pinnedLocalAppointments.delete(tempAptId);
            window._pinnedLocalAppointments.set(data.appointment.id, appointments[idx] || localApt);
          }
        }
      } catch (err) {
        console.warn('Backend appointment save note:', err.message);
        showToast('Appointment recorded in local roster: ' + (err.message || 'Saved locally'), 'info');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.classList.remove('pointer-events-none', 'opacity-70');
        }
      }
    }

    /* Add Patient Modal Controls */
    function openAddPatientModal() {
      const form = document.getElementById('addPatientForm');
      if (form) form.reset();
      document.getElementById('addPatientModal')?.classList.remove('hidden');
    }

    function closeAddPatientModal() {
      document.getElementById('addPatientModal')?.classList.add('hidden');
      document.getElementById('addPatientForm')?.reset();
    }

    async function handleAddPatientSubmit(e) {
      e.preventDefault();
      const name = document.getElementById('newPatName')?.value.trim() || '';
      const phone = document.getElementById('newPatPhone')?.value.trim() || '';
      const notes = document.getElementById('newPatNotes')?.value.trim() || '';
      if (!name || !phone) {
        showToast('Patient name and phone are required', '');
        return;
      }
      const submitBtn = e.target?.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;
      try {
        const res = await fetch('/api/patients', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fullName: name, name, phone, notes })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not save patient');
        closeAddPatientModal();

        // Optimistically insert patient into STATE.patients immediately
        const savedPat = data.patient || {};
        const cleanDigits = phone.replace(/\D/g, '');
        const localPat = {
          id: savedPat.id || ('pat_' + Date.now()),
          name: savedPat.full_name || name,
          phone: cleanDigits || phone,
          rawPhone: savedPat.phone || phone,
          notes: savedPat.notes || notes,
          visits: 1,
          lastVisit: 'Just added'
        };
        STATE.patients = [localPat, ...(STATE.patients || []).filter(p => (p.phone || '').replace(/\D/g, '') !== cleanDigits)];
        renderPatientsGrid();

        // Pin locally added patient across background syncs so they never disappear
        if (!window._pinnedLocalPatients) window._pinnedLocalPatients = new Map();
        window._pinnedLocalPatients.set(cleanDigits, localPat);

        // Sync with backend in background
        loadDashboardFromBackend().then(() => {
          if (window._pinnedLocalPatients && window._pinnedLocalPatients.size > 0) {
            const currentPhones = new Set((STATE.patients || []).map(p => (p.phone || '').replace(/\D/g, '')));
            window._pinnedLocalPatients.forEach((p, ph) => {
              if (!currentPhones.has(ph)) {
                STATE.patients.unshift(p);
              }
            });
          }
          renderPatientsGrid();
        });

        showToast(`Patient ${name} saved to clinical EMR!`, '');
      } catch (err) {
        showToast(err.message || 'Failed to add patient', '');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    }

    function openScheduleDatePicker() {
      const input = document.getElementById('scheduleDateInput');
      if (!input) return;
      input.value = STATE.selectedDate || TODAY_ISO;
      if (typeof input.showPicker === 'function') {
        try {
          input.showPicker();
          return;
        } catch (err) {}
      }
      input.click();
      input.focus();
    }

    /* Date Navigation */
    function changeScheduleDay(delta) {
      renderSlotsSkeleton();
      const parts = (STATE.selectedDate || TODAY_ISO).split('-');
      const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      d.setDate(d.getDate() + delta);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      STATE.selectedDate = `${y}-${m}-${day}`;
      updateDateSubtitle();
      setTimeout(renderSlotsGrid, 50);
    }

    function resetScheduleToday() {
      renderSlotsSkeleton();
      STATE.selectedDate = TODAY_ISO;
      updateDateSubtitle();
      renderSlotsGrid();
    }

    function onCustomDatePick(val) {
      if (val) {
        STATE.selectedDate = val;
        updateDateSubtitle();
        renderSlotsGrid();
      }
    }

    function updateDateSubtitle() {
      const selected = STATE.selectedDate || TODAY_ISO;
      const parts = selected.split('-').map(Number);
      const targetDate = new Date(parts[0], parts[1] - 1, parts[2]);

      const todayParts = TODAY_ISO.split('-').map(Number);
      const baseToday = new Date(todayParts[0], todayParts[1] - 1, todayParts[2]);

      const diffDays = Math.round((targetDate - baseToday) / 86400000);

      const headingEl = document.getElementById('scheduleMainHeading');
      const todayBtn = document.getElementById('scheduleTodayBtn');
      const subtitleEl = document.getElementById('scheduleDateSubtitle');

      const fullFormat = targetDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
      const shortFormat = targetDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

      if (diffDays === 0) {
        if (headingEl) headingEl.textContent = "Today's schedule";
        if (todayBtn) {
          todayBtn.textContent = 'Today';
          todayBtn.className = 'px-3.5 py-1 text-xs font-bold text-blue-700 bg-blue-50/80 rounded-full transition-colors';
          todayBtn.title = 'Currently viewing Today';
        }
      } else if (diffDays === 1) {
        if (headingEl) headingEl.textContent = "Tomorrow's schedule";
        if (todayBtn) {
          todayBtn.textContent = 'Tomorrow';
          todayBtn.className = 'px-3.5 py-1 text-xs font-bold text-slate-800 hover:bg-slate-50 rounded-full transition-colors';
          todayBtn.title = 'Click to return to Today';
        }
      } else if (diffDays === -1) {
        if (headingEl) headingEl.textContent = "Yesterday's schedule";
        if (todayBtn) {
          todayBtn.textContent = 'Yesterday';
          todayBtn.className = 'px-3.5 py-1 text-xs font-bold text-slate-800 hover:bg-slate-50 rounded-full transition-colors';
          todayBtn.title = 'Click to return to Today';
        }
      } else {
        if (headingEl) headingEl.textContent = `${fullFormat} schedule`;
        if (todayBtn) {
          todayBtn.textContent = shortFormat;
          todayBtn.className = 'px-3.5 py-1 text-xs font-bold text-blue-700 hover:bg-blue-50 rounded-full transition-colors';
          todayBtn.title = 'Click to return to Today';
        }
      }

      if (subtitleEl) {
        const booked = (appointments || []).filter(a => a && a.date === selected && a.status !== 'cancelled').length;
        subtitleEl.innerHTML = `<span class="font-bold text-slate-900">${fullFormat}</span> · <span id="bookedCountText">${booked} booked</span>`;
      }
    }

    async function refreshSchedule() {
      renderSlotsSkeleton();
      await loadDashboardFromBackend();
      showToast('Schedule synced live from Supabase', '');
    }

    /* ================================================= */
    /* DOCTOR APPLICATIONS MANAGEMENT (SUPER ADMIN QUEUE)*/
    /* ================================================= */
    function updateApplicationsBadge() {
      const apps = getStoredApplications();
      const pendingCount = apps.filter(a => a.status === 'pending').length;
      const badge = document.getElementById('pendingApplicationsCount');
      if (badge) {
        badge.textContent = pendingCount;
        badge.style.display = pendingCount > 0 ? 'inline-block' : 'none';
      }
    }

    function renderApplicationsTable() {
      const tbody = document.getElementById('doctorApplicationsTableBody');
      if (!tbody) return;

      const apps = getStoredApplications();
      if (apps.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-slate-400">No applications received yet.</td></tr>`;
        return;
      }

      // Compare with active doctors on roster to automatically detect if a doctor was deleted/removed
      const activeDocNames = (STATE.doctors || []).map(d => (d.name || '').toLowerCase());

      tbody.innerHTML = apps.map(app => {
        const appDocName = (app.name || '').toLowerCase();
        const isStillOnRoster = activeDocNames.some(n => doctorMatches(n, appDocName) || n.includes(appDocName) || appDocName.includes(n));

        const isRemoved = app.status === 'removed' || (app.status === 'approved' && !isStillOnRoster);
        const isApproved = app.status === 'approved' && isStillOnRoster;
        const isRejected = app.status === 'rejected';
        const docSpecialty = app.specialty || app.specialization || 'General Specialist';
        const docClinic = app.clinic || app.clinicName || 'Consultants Clinic';
        const docExp = app.experience || (app.experienceYears ? `${app.experienceYears} yrs` : '1 yr');
        const docDate = app.appliedAt || (app.submittedAt ? new Date(app.submittedAt).toLocaleDateString() : 'Recent');

        let statusBadge = `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800">Pending Review</span>`;
        if (isApproved) {
          statusBadge = `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">Approved</span>`;
        } else if (isRemoved) {
          statusBadge = `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-200">Removed</span>`;
        } else if (isRejected) {
          statusBadge = `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800">Rejected</span>`;
        }

        const isFinalized = isApproved || isRejected || isRemoved;
        const finalizedLabel = isApproved ? 'Active on Roster' : (isRemoved ? 'Removed from Roster' : 'Declined');

        return `
          <tr class="hover:bg-slate-50/80 transition-colors">
            <td class="py-3 px-4 font-bold text-slate-900 flex items-center gap-2">
              <div class="w-8 h-8 rounded-full bg-blue-100 text-blue-700 font-bold flex items-center justify-center text-xs">
                ${app.name.charAt(app.name.indexOf(' ') + 1) || 'D'}
              </div>
              <div>
                <span>${escapeHtml(app.name)}</span>
                <span class="block text-[11px] font-normal text-slate-500">${escapeHtml(docExp)} exp</span>
              </div>
            </td>
            <td class="py-3 px-4">
              <div class="font-medium text-slate-800">${escapeHtml(docSpecialty)}</div>
              <div class="text-xs text-slate-500">${escapeHtml(docClinic)}</div>
            </td>
            <td class="py-3 px-4 text-xs">
              <div class="text-slate-800 font-medium">${escapeHtml(app.phone)}</div>
              <div class="text-slate-500">${escapeHtml(app.email || '-')}</div>
            </td>
            <td class="py-3 px-4 text-xs text-slate-600">
              ${escapeHtml(app.hours || 'Mon-Sun: 9:00 AM - 5:00 PM')}
            </td>
            <td class="py-3 px-4 text-xs text-slate-500">
              ${escapeHtml(docDate)}
            </td>
            <td class="py-3 px-4">
              ${statusBadge}
            </td>
            <td class="py-3 px-4 text-right">
              ${!isFinalized ? `
                <div class="inline-flex items-center gap-1.5">
                  <button data-onclick="openReviewModal('${app.id}')" class="max-w-fit shrink-0 inline-flex items-center px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-xs border border-blue-200 cursor-pointer">
                    Review
                  </button>
                  <button data-onclick="quickAcceptApp('${app.id}')" title="Accept" class="max-w-fit shrink-0 inline-flex items-center justify-center p-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 cursor-pointer">
                    ✓
                  </button>
                  <button data-onclick="quickRejectApp('${app.id}')" title="Reject" class="max-w-fit shrink-0 inline-flex items-center justify-center p-1 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 cursor-pointer">
                    ✕
                  </button>
                </div>
              ` : `
                <div class="inline-flex items-center gap-1.5 justify-end">
                  <span class="text-xs ${isApproved ? 'text-emerald-700' : (isRemoved ? 'text-rose-600' : 'text-slate-400')} font-semibold">${finalizedLabel}</span>
                  ${isApproved && ['superadmin', 'admin'].includes(STATE.role) ? `
                    <button data-onclick="removeApplicationDoctor('${app.id}', '${(app.name || '').replace(/'/g, "\\'")}')" class="max-w-fit shrink-0 inline-flex items-center px-2 py-0.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 font-bold text-[11px] border border-rose-200 cursor-pointer">
                      Remove
                    </button>
                  ` : ''}
                </div>
              `}
            </td>
          </tr>
        `;
      }).join('');
    }

    function openReviewModal(appId) {
      STATE.reviewingAppId = appId;
      const apps = getStoredApplications();
      const app = apps.find(a => a.id === appId);
      if (!app) return;

      const docSpecialty = app.specialty || app.specialization || 'General Specialist';
      const docClinic = app.clinic || app.clinicName || 'Consultants Clinic';
      const docExp = app.experience || (app.experienceYears ? `${app.experienceYears} yrs` : '1 yr');

      const details = document.getElementById('reviewAppDetails');
      details.innerHTML = `
        <div class="p-3 bg-slate-50 rounded-xl space-y-1.5 border border-slate-200">
          <p><strong class="text-slate-900">Applicant:</strong> ${escapeHtml(app.name)}</p>
          <p><strong class="text-slate-900">Specialization:</strong> ${escapeHtml(docSpecialty)}</p>
          <p><strong class="text-slate-900">Clinic Name:</strong> ${escapeHtml(docClinic)}</p>
          <p><strong class="text-slate-900">Experience:</strong> ${escapeHtml(docExp)}</p>
          <p><strong class="text-slate-900">Email:</strong> ${escapeHtml(app.email)}</p>
          <p><strong class="text-slate-900">Phone:</strong> ${escapeHtml(app.phone)}</p>
          <p><strong class="text-slate-900">Clinic Hours:</strong> ${escapeHtml(app.hours || 'Mon-Sun: 9:00 AM - 5:00 PM')}</p>
          ${app.about ? `<p><strong class="text-slate-900">Professional Profile / Bio:</strong> ${escapeHtml(app.about)}</p>` : ''}
        </div>
      `;

      document.getElementById('reviewAppModal').classList.remove('hidden');
    }

    function closeReviewModal() {
      document.getElementById('reviewAppModal').classList.add('hidden');
      STATE.reviewingAppId = null;
    }

    function acceptApplicationAction() {
      if (!STATE.reviewingAppId) return;
      quickAcceptApp(STATE.reviewingAppId);
      closeReviewModal();
    }

    async function rejectApplicationAction() {
      if (!STATE.reviewingAppId) return;
      const appId = STATE.reviewingAppId;
      const done = await quickRejectApp(appId);
      if (done) closeReviewModal();
    }

    async function quickAcceptApp(appId) {
      try {
        const res = await fetch(`/api/doctor-applications/${appId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'approved' })
        });
        if (!res.ok) throw new Error('Approval request failed');
        const data = await res.json();
        await loadDashboardFromBackend();
        showToast(`${data.application?.name || 'Doctor'} approved & synced to Website, Dashboard & WhatsApp AI!`, '');
      } catch (e) {
        showToast('Error approving doctor application', '');
      }
    }

    async function quickRejectApp(appId) {
      const apps = getStoredApplications();
      const app = apps.find(a => a.id === appId);
      const docName = (app && app.name) || 'this doctor application';
      const confirmed = await showConfirmActionModal({
        title: 'Reject Doctor Application',
        subtitle: 'Application decision',
        message: `Are you sure you want to reject ${docName}?`,
        warningNote: 'Rejected applications cannot be approved later without a new sign-up submission.',
        confirmLabel: 'Yes, Reject Application',
        tone: 'danger'
      });
      if (!confirmed) return false;

      try {
        const res = await fetch(`/api/doctor-applications/${appId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'rejected' })
        });
        if (!res.ok) throw new Error('Reject request failed');
        await loadDashboardFromBackend();
        showToast('Application rejected.', '');
        return true;
      } catch (e) {
        showToast('Error rejecting application', '');
        return false;
      }
    }

    /* Render Appointments Table */
    function renderAppointmentsTable() {
      const tbody = document.getElementById('appointmentsTableBody');
      if (!tbody) return;

      const q = (document.getElementById('appointmentSearchInput')?.value || '').toLowerCase().trim();
      let list = appointments;
      if (q) {
        list = list.filter(a =>
          (a.patientName || '').toLowerCase().includes(q) ||
          (a.patientPhone || '').toLowerCase().includes(q) ||
          (a.doctorName || '').toLowerCase().includes(q) ||
          (a.service || '').toLowerCase().includes(q) ||
          (a.date || '').toLowerCase().includes(q)
        );
      }

      if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-slate-400 text-xs">${q ? 'No matching appointments found for search query.' : 'No appointments recorded yet.'}</td></tr>`;
        return;
      }

      // Sort with newest / upcoming dates first so newly added appointments are immediately at the top
      const sortedAppts = [...list].sort((a, b) => {
        const da = (b.date || '') + ' ' + (b.pgTime || '');
        const db = (a.date || '') + ' ' + (a.pgTime || '');
        return da.localeCompare(db);
      });

      tbody.innerHTML = sortedAppts.map(apt => {
        const st = (apt.status || 'confirmed').toLowerCase();
        const badgeStyle = st === 'reschedule_pending'
          ? 'text-amber-800 bg-amber-50 border-amber-300'
          : (st === 'cancelled'
            ? 'text-rose-700 bg-rose-50 border-rose-200'
            : (st === 'pending' ? 'text-yellow-800 bg-yellow-50 border-yellow-200' : 'text-emerald-700 bg-emerald-50 border-emerald-200'));
        const reqNote = apt.rescheduleRequest
          ? `<div class="text-[10px] text-amber-700 font-semibold mt-0.5">Req: ${apt.rescheduleRequest.requestedDate} ${formatPgTimeTo12h(apt.rescheduleRequest.requestedTime)}</div>`
          : '';
        return `
        <tr class="hover:bg-slate-50 text-slate-700">
          <td class="py-3 px-4 font-bold text-slate-900">
            <div class="flex items-center gap-1.5">
              ${apt.queueToken ? `<span class="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">#${apt.queueToken}</span>` : ''}
              <span>${escapeHtml(apt.patientName)}</span>
            </div>
            <span class="text-xs font-normal text-slate-500">${escapeHtml(apt.patientPhone)}</span>
          </td>
          <td class="py-3 px-4 font-medium">${escapeHtml(apt.doctorName)}</td>
          <td class="py-3 px-4"><span class="font-bold text-slate-800">${apt.time}</span><br><span class="text-xs text-slate-500">${formatDateDMY(apt.date)}</span></td>
          <td class="py-3 px-4 text-xs font-semibold text-slate-600">${escapeHtml(apt.service)}</td>
          <td class="py-3 px-4">
            <span class="text-xs font-bold px-2 py-0.5 rounded border uppercase ${badgeStyle}">${st.replace(/_/g, ' ')}</span>
            ${reqNote}
          </td>
          <td class="py-3 px-4 text-xs"><span class="text-slate-600 font-semibold">${apt.channel === 'whatsapp' ? 'WhatsApp AI' : 'Web / Desk'}</span></td>
          <td class="py-3 px-4 text-right space-x-1 whitespace-nowrap">
            <button data-onclick="openAppointmentActionModal('${escapeHtml(apt.id)}')" class="max-w-fit shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-bold border border-blue-200 transition cursor-pointer" title="Manage / Edit Appointment">
              <svg style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;" class="w-3.5 h-3.5 text-blue-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
              <span>Manage</span>
            </button>
            <button data-onclick="sendWhatsAppReminderManualById('${escapeHtml(String(apt.id))}')" class="max-w-fit shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs font-bold border border-emerald-200 transition cursor-pointer" title="Send WhatsApp Reminder">
              <svg style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;" class="w-3.5 h-3.5 text-emerald-600 shrink-0" fill="currentColor" viewBox="0 0 24 24"><path d="M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.711 2.598 2.664-.698c.969.584 1.961.949 3.018.949 3.203 0 5.768-2.587 5.768-5.767 0-3.18-2.565-5.767-5.768-5.767zm7.534 5.766c0 4.159-3.384 7.542-7.534 7.542-1.288 0-2.496-.327-3.568-.9l-4.463 1.171 1.191-4.354c-.66-1.127-1.042-2.439-1.042-3.834 0-4.159 3.384-7.542 7.534-7.542 4.15 0 7.534 3.383 7.534 7.542z"/></svg>
              <span>WhatsApp</span>
            </button>
            ${STATE.role === 'superadmin' ? `
            <button data-onclick="deleteAppointmentSuperadmin('${escapeHtml(apt.id)}')" class="max-w-fit shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-bold border border-rose-200 transition cursor-pointer" title="Delete Appointment">
              <svg style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;" class="w-3.5 h-3.5 text-rose-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
              <span>Delete</span>
            </button>` : ''}
          </td>
        </tr>
      `;}).join('');
    }

    
    /* ========================================================================== */
    /* UNSAVED CHANGES TRACKER & DRAFT AUTO-SAVE                                 */
    /* ========================================================================== */
    let _hasUnsavedSettings = false;

    function markSettingsDirty(btnId = 'saveClinicHoursBtn') {
      _hasUnsavedSettings = true;
      const banner = document.getElementById('unsavedChangesFloatingBanner');
      if (banner && STATE.activeSection === 'settings') {
        banner.style.display = 'flex';
        banner.classList.remove('hidden');
        banner.dataset.targetBtn = btnId;
      }
      // Save temporary draft to localStorage
      try {
        const draft = {
          timestamp: Date.now(),
          doctorName: STATE.currentDoctor,
          user: STATE.userName
        };
        localStorage.setItem('cc_settings_draft', JSON.stringify(draft));
      } catch (e) {}
    }

    function scrollToAndHighlightSaveBtn(btnId) {
      const targetId = btnId || document.getElementById('unsavedChangesFloatingBanner')?.dataset?.targetBtn || 'saveClinicHoursBtn';
      const btn = document.getElementById(targetId) || document.querySelector('.sa-save-btn:not(.hidden)') || document.querySelector('button[onclick*="save"]');
      if (btn) {
        btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        btn.classList.add('save-btn-highlight');
        setTimeout(() => btn.classList.remove('save-btn-highlight'), 3200);
        showToast('👉 Click here to save your settings changes!', '');
      } else {
        showToast('Settings changes noted.', '');
      }
    }

    function markSettingsClean() {
      _hasUnsavedSettings = false;
      const banner = document.getElementById('unsavedChangesFloatingBanner');
      if (banner) {
        banner.style.display = 'none';
        banner.classList.add('hidden');
      }
      try { localStorage.removeItem('cc_settings_draft'); } catch (e) {}
    }

    window.addEventListener('beforeunload', (e) => {
      if (_hasUnsavedSettings) {
        e.preventDefault();
        e.returnValue = 'You have unsaved changes in your clinic settings. Are you sure you want to leave?';
      }
    });

    // Wire change listeners across settings section
    document.addEventListener('DOMContentLoaded', () => {
      const settingsSec = document.getElementById('section-settings');
      if (settingsSec) {
        settingsSec.addEventListener('input', (e) => {
          if (e.target.matches('input, select, textarea')) {
            markSettingsDirty('saveClinicHoursBtn');
          }
        });
      }
    });

    /* ========================================================================== */
    /* URL HASH NAVIGATION PERSISTENCE                                           */
    /* ========================================================================== */
    function restoreTabFromHash() {
      if (STATE.role === 'pa') {
        showSection('appointments');
        return;
      }
      let rawHash = (window.location.hash || '').replace('#', '').trim().toLowerCase();
      if (!rawHash) return;
      const aliasMap = {
        'setting': 'settings',
        'settings': 'settings',
        'appointment': 'appointments',
        'appointments': 'appointments',
        'patient': 'patients',
        'patients': 'patients',
        'prescription': 'prescriptions',
        'prescriptions': 'prescriptions',
        'rx': 'prescriptions',
        'invoice': 'invoices',
        'invoices': 'invoices',
        'receipt': 'invoices',
        'receipts': 'invoices',
        'billing': 'invoices',
        'chat': 'chats',
        'chats': 'chats',
        'ai': 'pa',
        'pa': 'pa',
        'schedule': 'schedule',
        'today': 'schedule',
        'audit': 'audit',
        'error-logs': 'error-logs',
        'whatsapp-logs': 'whatsapp-logs',
        'team': 'team'
      };
      const target = aliasMap[rawHash] || rawHash;
      const valid = ['schedule', 'appointments', 'patients', 'prescriptions', 'invoices', 'settings', 'chats', 'pa', 'audit', 'error-logs', 'whatsapp-logs', 'team'];
      if (target && valid.includes(target)) {
        if (_hasUnsavedSettings && STATE.activeSection === 'settings' && target !== 'settings') {
          const discard = window.confirm("You have unsaved changes in Settings! If you switch tabs, your unsaved changes will be lost.\n\nClick OK to discard changes and leave, or Cancel to stay in Settings.");
          if (!discard) {
            history.replaceState(null, '', '#settings');
            return;
          }
          markSettingsClean();
        }
        const isSuperOrAdmin = STATE.role === 'superadmin' || STATE.role === 'admin';
        if (!isSuperOrAdmin && ['pa', 'audit', 'error-logs', 'whatsapp-logs'].includes(target)) {
          showSection('schedule');
          return;
        }
        showSection(target);
      }
    }
    window.addEventListener('hashchange', restoreTabFromHash);
    try { restoreTabFromHash(); } catch (e) {}

    /* ========================================================================== */
    /* SAVE THERMAL RECEIPT SLIP (TEXT & DOWNLOAD)                               */
    /* ========================================================================== */
    function saveReceiptSlip() {
      if (!CURRENT_RECEIPT_INVOICE) return showToast('No receipt currently open', '');
      const inv = CURRENT_RECEIPT_INVOICE;
      const net = Number(inv.netAmount || 0);
      const paid = Number(inv.paidAmount || 0);
      const due = Number(inv.balanceDue ?? Math.max(0, net - paid));
      const dmy = formatDateTimeDMY(inv.createdAt || inv.date);
      const bookingRef = inv.bookingCode || generateDoctorBookingCode(inv.doctorName, inv.createdAt || inv.date, 1);

      const content = [
        '==================================================',
        '       CONSULTANTS CLINIC - OFFICIAL RECEIPT       ',
        '      Specialized Medical Center & Diagnostics     ',
        '        Main Canal Road, Union Living, Lahore       ',
        '          UAN: 0321 042 0707 / 0321-505-8-505       ',
        '==================================================',
        `Receipt No:     ${inv.id.replace('INV-', 'REC-')}`,
        `Booking Ref:    ${bookingRef}`,
        `Date Issued:    ${dmy}`,
        `Payment Status: ${(inv.status || 'Verified').toUpperCase()}`,
        '--------------------------------------------------',
        `Patient Name:   ${inv.patientName || 'Patient'}`,
        `Contact:        ${inv.patientPhone || 'N/A'}`,
        `Consultant:      ${inv.doctorName || 'Consultant Specialist'}`,
        `Service:        ${inv.service || 'Medical Consultation'}`,
        '--------------------------------------------------',
        `Gross Total:    Rs. ${net.toLocaleString()}`,
        `Amount Paid:    Rs. ${paid.toLocaleString()}`,
        `Balance Due:    Rs. ${due.toLocaleString()}`,
        '==================================================',
        '      EMR Verified Cash Memo. Get Well Soon!      ',
        '=================================================='
      ].join('\n');

      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Receipt-${inv.id}-${Date.now()}.txt`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('Receipt slip downloaded successfully!', '');
    }

    /* ========================================================================== */
    /* PATIENTS QUICK ACTIONS: OPEN INVOICE FOR PATIENT                          */
    /* ========================================================================== */
    function openCreateInvoiceWithPatient(name, phone) {
      showSection('invoices');
      setTimeout(() => {
        openCreateInvoiceModal();
        switchInvoicePatientType('new');
        const nameInp = document.getElementById('invModalPatientName');
        const phoneInp = document.getElementById('invModalPatientPhone');
        if (nameInp) nameInp.value = name || '';
        if (phoneInp) phoneInp.value = phone || '';
        calculateInvoiceModalMath();
      }, 150);
    }

    /* ========================================================================== */
    /* DOCTOR MATCHING UTILITY & CLINICAL PRESCRIPTION MANAGEMENT                 */
    /* ========================================================================== */
    function doctorMatches(docNameA, docNameB) {
      const a = String(docNameA || '').toLowerCase().trim();
      const b = String(docNameB || '').toLowerCase().trim();
      if (!a || !b) return false;
      if (a === b) return true;
      const cleanA = a.replace(/^(prof\.?\s*)?dr\.?\s+/i, '').replace(/\(.+?\)/g, '').trim();
      const cleanB = b.replace(/^(prof\.?\s*)?dr\.?\s+/i, '').replace(/\(.+?\)/g, '').trim();
      const tokA = cleanA.split(/\s+/).pop();
      const tokB = cleanB.split(/\s+/).pop();
      return cleanA === cleanB || (tokA && tokA.length > 2 && cleanB.includes(tokA)) || (tokB && tokB.length > 2 && cleanA.includes(tokB));
    }

    function switchRxPatientType(type) {
      STATE.rxPatientType = type;
      const btnExist = document.getElementById('btnRxTabExisting');
      const btnNew = document.getElementById('btnRxTabNew');
      const blockExist = document.getElementById('rxExistingPatientBlock');
      const nameInput = document.getElementById('rxModalPatientName');
      const phoneInput = document.getElementById('rxModalPatientPhone');

      if (type === 'existing') {
        if (btnExist) btnExist.className = 'py-2 text-xs font-bold rounded-lg transition bg-white text-emerald-700 shadow-xs cursor-pointer flex items-center justify-center gap-1.5';
        if (btnNew) btnNew.className = 'py-2 text-xs font-bold rounded-lg transition text-slate-600 hover:text-slate-900 cursor-pointer flex items-center justify-center gap-1.5';
        if (blockExist) blockExist.classList.remove('hidden');
        populateRxExistingPatients();
      } else {
        if (btnExist) btnExist.className = 'py-2 text-xs font-bold rounded-lg transition text-slate-600 hover:text-slate-900 cursor-pointer flex items-center justify-center gap-1.5';
        if (btnNew) btnNew.className = 'py-2 text-xs font-bold rounded-lg transition bg-white text-emerald-700 shadow-xs cursor-pointer flex items-center justify-center gap-1.5';
        if (blockExist) blockExist.classList.add('hidden');
        if (nameInput) nameInput.value = '';
        if (phoneInput) phoneInput.value = '';
      }
    }

    function populateRxExistingPatients() {
      const sel = document.getElementById('rxSelectExistingPatient');
      if (!sel) return;
      const patients = STATE.patients || [];
      if (!patients.length) {
        sel.innerHTML = '<option value="">-- No registered patients found --</option>';
        return;
      }
      sel.innerHTML = '<option value="">-- Choose Registered Patient --</option>' +
        patients.map(p => {
          const name = p.name || p.full_name || 'Patient';
          const phone = p.phone || '';
          return `<option value="${escapeHtml(phone)}">${escapeHtml(name)} (${escapeHtml(phone)})</option>`;
        }).join('');
    }

    function onRxExistingPatientSelected(phone) {
      if (!phone) return;
      const patients = STATE.patients || [];
      const p = patients.find(x => x.phone === phone);
      if (p) {
        if (document.getElementById('rxModalPatientName')) document.getElementById('rxModalPatientName').value = p.name || p.full_name || '';
        if (document.getElementById('rxModalPatientPhone')) document.getElementById('rxModalPatientPhone').value = p.phone || '';
      }
    }

    function onRxQuickMedicineChange(val) {
      if (!val) return;
      const dosageInput = document.getElementById('rxQuickDosageInput');
      if (dosageInput && !dosageInput.value) {
        if (val.includes('Omeprazole') || val.includes('Esomeprazole')) {
          dosageInput.value = '1 Cap OD (Before Breakfast) x 14 Days';
        } else if (val.includes('Paracetamol') || val.includes('Panadol')) {
          dosageInput.value = '1 Tab TDS (After Meals) x 3 Days';
        } else if (val.includes('Ciprofloxacin') || val.includes('Metronidazole') || val.includes('Amoxicillin') || val.includes('Rifaximin')) {
          dosageInput.value = '1 Tab BD (After Meals) x 5 Days';
        } else if (val.includes('Domperidone') || val.includes('Itopride')) {
          dosageInput.value = '1 Tab TDS (15 mins Before Meals) x 7 Days';
        } else if (val.includes('Gaviscon')) {
          dosageInput.value = '2 Tsp TDS (After Meals & at Bedtime) x 5 Days';
        } else {
          dosageInput.value = '1 Tab BD x 5 Days';
        }
      }
    }

    function setRxDosagePreset(preset) {
      const input = document.getElementById('rxQuickDosageInput');
      if (input) input.value = preset;
    }

    function addMedicineToPrescriptionList() {
      const sel = document.getElementById('rxQuickMedicineSelect');
      const dosageInput = document.getElementById('rxQuickDosageInput');
      const textarea = document.getElementById('rxModalMedicines');
      if (!sel || !textarea) return;

      const medName = sel.value.trim();
      const dosage = (dosageInput?.value || '').trim();

      if (!medName) {
        showToast('Please select a medicine first', '');
        sel.focus();
        return;
      }
      if (!dosage) {
        showToast('Please enter dosage / how much to take', '');
        dosageInput?.focus();
        return;
      }

      const currentText = textarea.value.trim();
      const lines = currentText ? currentText.split('\n').filter(l => l.trim().length > 0) : [];
      const nextNum = lines.length + 1;
      const newLine = `${nextNum}. ${medName} — ${dosage}`;

      if (currentText) {
        textarea.value = `${currentText}\n${newLine}`;
      } else {
        textarea.value = newLine;
      }

      sel.value = '';
      if (dosageInput) dosageInput.value = '';
      showToast(`Added ${medName} (#${nextNum})`, '✓');
    }

    function clearRxMedicines() {
      const textarea = document.getElementById('rxModalMedicines');
      if (textarea) textarea.value = '';
      showToast('Medicine list cleared', '');
    }

    function openCreatePrescriptionModal() {
      STATE.editingPrescriptionId = null;
      const modal = document.getElementById('createPrescriptionModal');
      if (!modal) return;
      const titleEl = modal.querySelector('h3');
      if (titleEl) titleEl.textContent = 'Write Clinical Prescription';
      const subEl = modal.querySelector('p.text-slate-500');
      if (subEl) subEl.textContent = 'Record assessment, medications, and advice';
      const submitBtn = document.getElementById('btnSubmitPrescription');
      if (submitBtn) submitBtn.innerHTML = `<span>✓ Issue Prescription &amp; Log to EMR</span>`;
      document.getElementById('createPrescriptionForm')?.reset();
      populateRxExistingPatients();
      switchRxPatientType('existing');
      modal.classList.remove('hidden');
      document.getElementById('rxModalPatientName')?.focus();
    }

    function openEditPrescriptionModal(rxId) {
      const rx = (STATE.prescriptions || []).find(r => r.id === rxId);
      if (!rx) return showToast('Prescription record not found', '');
      
      STATE.editingPrescriptionId = rxId;
      const modal = document.getElementById('createPrescriptionModal');
      if (!modal) return;

      const titleEl = modal.querySelector('h3');
      if (titleEl) titleEl.textContent = `Edit Clinical Prescription (${rxId})`;
      const subEl = modal.querySelector('p.text-slate-500');
      if (subEl) subEl.textContent = 'Update medications, assessment & instructions';
      const submitBtn = document.getElementById('btnSubmitPrescription');
      if (submitBtn) submitBtn.innerHTML = `<span>✓ Save Changes to Prescription</span>`;

      if (document.getElementById('rxModalPatientName')) document.getElementById('rxModalPatientName').value = rx.patient_name || '';
      if (document.getElementById('rxModalPatientPhone')) document.getElementById('rxModalPatientPhone').value = rx.patient_phone || '';
      if (document.getElementById('rxModalDiagnosis')) document.getElementById('rxModalDiagnosis').value = rx.diagnosis || '';
      
      let medText = '';
      if (Array.isArray(rx.medicines)) {
        medText = rx.medicines.map((m, idx) => {
          if (typeof m === 'object') {
            return `${idx + 1}. ${m.name || 'Medicine'} ${m.dosage || ''} - ${m.frequency || ''} ${m.duration ? '(' + m.duration + ')' : ''}`.trim();
          }
          return `${idx + 1}. ${m}`;
        }).join('\n');
      } else {
        medText = String(rx.medicines || '');
      }
      if (document.getElementById('rxModalMedicines')) document.getElementById('rxModalMedicines').value = medText;
      if (document.getElementById('rxModalAdvice')) document.getElementById('rxModalAdvice').value = rx.advice || '';

      modal.classList.remove('hidden');
      document.getElementById('rxModalPatientName')?.focus();
    }

    function closeCreatePrescriptionModal() {
      STATE.editingPrescriptionId = null;
      document.getElementById('createPrescriptionModal')?.classList.add('hidden');
    }

    function printPrescriptionSlip(rxId) {
      const rx = (STATE.prescriptions || []).find(r => r.id === rxId);
      if (!rx) return showToast('Prescription not found', '');

      document.getElementById('printRxId').textContent = rx.id || 'RX-001';
      document.getElementById('printRxDate').textContent = formatDateDMY(rx.created_at || new Date());
      const docName = rx.doctor_name || STATE.currentDoctor || 'Consultant Specialist';
      document.getElementById('printRxDoctor').textContent = docName;
      
      const docObj = (STATE.doctors || []).find(d => doctorMatches(d.name, docName));
      document.getElementById('printRxSpecialty').textContent = docObj ? `${docObj.specialty || 'Consultant'} · ${docObj.hospital || 'Consultants Clinic'}` : 'Consultant Specialist';
      
      document.getElementById('printRxPatient').textContent = rx.patient_name || 'Patient';
      document.getElementById('printRxContact').textContent = (rx.patient_phone || 'N/A') + (rx.patient_age ? ` · Age: ${rx.patient_age}` : '') + (rx.patient_gender ? ` · ${rx.patient_gender}` : '');
      document.getElementById('printRxDiagnosis').textContent = rx.diagnosis || 'Clinical Evaluation';
      
      const medBox = document.getElementById('printRxMedicines');
      if (medBox) {
        let meds = [];
        if (Array.isArray(rx.medicines)) {
          meds = rx.medicines;
        } else if (typeof rx.medicines === 'string') {
          meds = rx.medicines.split('\n').filter(Boolean);
        }
        if (meds.length) {
          medBox.innerHTML = meds.map((m, i) => {
            const text = typeof m === 'object' ? `${m.name || 'Medicine'} ${m.dosage || ''} - ${m.frequency || ''} ${m.duration ? '(' + m.duration + ')' : ''}` : m;
            return `<div class="py-1 px-2 border-b border-slate-100 last:border-b-0 flex items-start gap-2"><span class="font-bold text-slate-400">${i + 1}.</span><span class="font-bold text-slate-800">${escapeHtml(text)}</span></div>`;
          }).join('');
        } else {
          medBox.innerHTML = '<p class="text-slate-400 italic">No specific medicines recorded.</p>';
        }
      }

      const adviceEl = document.getElementById('printRxAdvice');
      const adviceWrap = document.getElementById('printRxAdviceWrapper');
      if (rx.advice && rx.advice.trim()) {
        adviceEl.textContent = rx.advice.trim();
        adviceWrap.style.display = 'block';
      } else {
        adviceWrap.style.display = 'none';
      }

      document.getElementById('printRxSignature').textContent = docName;

      const modal = document.getElementById('prescriptionPrintModal');
      if (modal) modal.classList.remove('hidden');
    }

    function closePrescriptionPrintModal() {
      document.getElementById('prescriptionPrintModal')?.classList.add('hidden');
    }

    function triggerPrintRx() {
      window.print();
    }

    async function submitNewPrescription(e) {
      e.preventDefault();
      const patientName = document.getElementById('rxModalPatientName')?.value.trim();
      const patientPhone = document.getElementById('rxModalPatientPhone')?.value.trim();
      const diagnosis = document.getElementById('rxModalDiagnosis')?.value.trim();
      const medicinesText = document.getElementById('rxModalMedicines')?.value.trim();
      const advice = document.getElementById('rxModalAdvice')?.value.trim();
      const submitBtn = document.getElementById('btnSubmitPrescription');
      const isEdit = Boolean(STATE.editingPrescriptionId);
      const editingId = STATE.editingPrescriptionId;

      if (!patientName || !diagnosis || !medicinesText) {
        return showToast('Please fill all required prescription fields', '');
      }

      if (submitBtn) submitBtn.disabled = true;

      const payload = {
        patient_name: patientName,
        patient_phone: patientPhone,
        doctor_name: STATE.currentDoctor || (STATE.doctors[0] && STATE.doctors[0].name) || 'Consultant',
        diagnosis: diagnosis,
        medicines: medicinesText,
        advice: advice
      };

      try {
        const url = isEdit ? `/api/prescriptions/${editingId}` : '/api/prescriptions';
        const method = isEdit ? 'PUT' : 'POST';

        const res = await fetch(url, {
          method: method,
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(payload)
        });

        const data = await res.json().catch(() => ({}));
        
        if (isEdit) {
          const updatedRx = data.prescription || { id: editingId, ...payload, updated_at: new Date().toISOString() };
          if (STATE.prescriptions) {
            const idx = STATE.prescriptions.findIndex(r => r.id === editingId);
            if (idx >= 0) STATE.prescriptions[idx] = updatedRx;
          }
          showToast(`Prescription #${editingId} updated successfully!`, '');
        } else {
          const newRx = data.prescription || {
            id: 'RX-' + Math.floor(1000 + Math.random() * 9000),
            ...payload,
            created_at: new Date().toISOString()
          };
          if (!STATE.prescriptions) STATE.prescriptions = [];
          STATE.prescriptions.unshift(newRx);
          showToast('Prescription recorded and logged to EMR!', '');
        }

        closeCreatePrescriptionModal();
        document.getElementById('createPrescriptionForm')?.reset();
        renderPrescriptionsSection();
      } catch (err) {
        showToast('Error recording prescription', '');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    }

    async function renderPrescriptionsSection() {
      const tbody = document.getElementById('prescriptionsTableBody');
      if (!tbody) return;
      const search = (document.getElementById('rxSearchInput')?.value || '').toLowerCase().trim();

      try {
        let rxs = STATE.prescriptions || [];
        if (!rxs.length) {
          try {
            const res = await fetch('/api/prescriptions', { credentials: 'same-origin' });
            if (res.ok) {
              const data = await res.json();
              if (data && data.prescriptions) {
                STATE.prescriptions = data.prescriptions;
                rxs = data.prescriptions;
              }
            }
          } catch (e) {}
        }

        // Strict Doctor Isolation: If logged in as doctor or PA, only show their prescriptions
        const isDoctorOrPA = STATE.role === 'doctor' || STATE.role === 'pa';
        const loggedDoc = STATE.currentDoctor || (isDoctorOrPA ? STATE.userName : '');
        if (isDoctorOrPA && loggedDoc) {
          rxs = rxs.filter(r => doctorMatches(r.doctor_name, loggedDoc));
        }

        const filtered = rxs.filter(r =>
          !search ||
          (r.id || '').toLowerCase().includes(search) ||
          (r.patient_name || '').toLowerCase().includes(search) ||
          (r.diagnosis || '').toLowerCase().includes(search) ||
          (r.doctor_name || '').toLowerCase().includes(search)
        );

        if (!filtered.length) {
          const emptyMsg = loggedDoc
            ? `No prescriptions found for ${loggedDoc}. Click "+ New Prescription" above to write one.`
            : 'No prescriptions found matching search.';
          tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-slate-400 font-medium">${escapeHtml(emptyMsg)}</td></tr>`;
          return;
        }

        tbody.innerHTML = filtered.map(r => {
          const medText = Array.isArray(r.medicines) 
            ? r.medicines.map(m => typeof m === 'object' ? `${m.name} (${m.dosage || ''})` : m).join(', ')
            : String(r.medicines || 'Standard clinical course');
          const dmy = formatDateDMY(r.created_at || new Date());
          return `
            <tr class="border-b border-slate-100 hover:bg-slate-50/60 transition">
              <td class="py-3 px-4 font-mono font-bold text-slate-900">${escapeHtml(r.id || 'RX-001')}</td>
              <td class="py-3 px-4 font-semibold text-slate-800">${escapeHtml(r.patient_name || 'Patient')}</td>
              <td class="py-3 px-4 text-slate-600">${escapeHtml(r.diagnosis || 'Clinical Assessment')}</td>
              <td class="py-3 px-4 text-slate-600 max-w-xs truncate" title="${escapeHtml(medText)}">${escapeHtml(medText)}</td>
              <td class="py-3 px-4 text-slate-700">${escapeHtml(r.doctor_name || 'Attending Doctor')}</td>
              <td class="py-3 px-4 text-slate-500 font-mono text-[11px]">${dmy}</td>
              <td class="py-3 px-4">
                <div class="flex items-center gap-1.5">
                  <button type="button" data-onclick="openEditPrescriptionModal('${r.id}')" class="max-w-fit shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs transition cursor-pointer" title="Edit Prescription">
                    <svg style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;" class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
                    <span>Edit</span>
                  </button>
                  <button type="button" data-onclick="printPrescriptionSlip('${r.id}')" class="max-w-fit shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition cursor-pointer" title="Print Prescription Slip">
                    <svg style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;" class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4H7v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"/></svg>
                    <span>Print</span>
                  </button>
                  ${STATE.role === 'superadmin' ? `
                  <button type="button" data-onclick="deletePrescriptionSuperadmin('${r.id}')" class="max-w-fit shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs transition cursor-pointer border border-rose-200" title="Delete Prescription">
                    <svg style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;" class="w-3.5 h-3.5 text-rose-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                    <span>Delete</span>
                  </button>` : ''}
                </div>
              </td>
            </tr>
          `;
        }).join('');
      } catch (err) {
        tbody.innerHTML = '<tr><td colspan="7" class="py-6 text-center text-rose-500 font-medium">Failed to load prescriptions.</td></tr>';
      }
    }


    /* Render Patients Grid (Synced from Supabase + Searchable) */
    function renderPatientsGrid(filterQuery = '') {
      const container = document.getElementById('patientsCardGrid');
      if (!container) return;

      const q = (filterQuery || '').toLowerCase().trim();
      const filtered = (STATE.patients || []).filter(p =>
        !q ||
        (p.name || '').toLowerCase().includes(q) ||
        (p.phone || '').toLowerCase().includes(q) ||
        (p.notes || '').toLowerCase().includes(q)
      );

      if (!filtered.length) {
        container.innerHTML = `<div class="col-span-full py-10 text-center text-slate-400 text-xs bg-white rounded-2xl border border-slate-200">No matching patient records found.</div>`;
        return;
      }

      container.innerHTML = filtered.map(p => {
        const cleanDigits = (p.phone || '').replace(/\D/g, '');
        const waHref = cleanDigits ? `https://wa.me/${cleanDigits.startsWith('92') ? cleanDigits : '92' + cleanDigits.replace(/^0/, '')}` : '#';
        const telHref = cleanDigits ? `tel:${cleanDigits}` : '#';
        return `
          <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition flex flex-col justify-between gap-3">
            <div class="space-y-3">
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  <div class="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 font-bold text-xs flex items-center justify-center border border-blue-100 shrink-0">
                    ${(p.name || 'P').charAt(0).toUpperCase()}
                  </div>
                  <div class="min-w-0">
                    <h4 class="font-bold text-slate-900 text-sm truncate">${escapeHtml(p.name)}</h4>
                    <p class="text-[10px] font-mono text-slate-400 truncate">MR# CC-${p.id || 1001}</p>
                  </div>
                </div>
                <span class="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 shrink-0">${p.visits || 1} Visits</span>
              </div>

              <div class="space-y-1.5 text-xs text-slate-600">
                <p class="flex items-center gap-1.5">
                  <svg width="14" height="14" style="width: 14px; height: 14px; min-width: 14px; min-height: 14px; flex-shrink: 0;" class="text-slate-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"/></svg>
                  <span class="text-slate-400">Phone:</span>
                  <span class="font-mono font-bold text-slate-800">${escapeHtml(p.phone || 'N/A')}</span>
                </p>
                <p class="flex items-center gap-1.5">
                  <svg width="14" height="14" style="width: 14px; height: 14px; min-width: 14px; min-height: 14px; flex-shrink: 0;" class="text-slate-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                  <span class="text-slate-400">Last seen:</span>
                  <span>${p.lastVisit ? formatDateDMY(p.lastVisit) : 'Recent Consultation'}</span>
                </p>
              </div>

              ${p.notes ? `<p class="text-[11px] text-slate-600 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-100 truncate">Notes: ${escapeHtml(p.notes)}</p>` : ''}
            </div>

            <!-- Quick Action Buttons (Icon-only, uniform color, single line, instant CSS hover tooltip) -->
            <div class="pt-3 mt-auto flex items-center justify-between gap-2 border-t border-slate-100">
              <div class="flex items-center gap-2">
                <a href="${telHref}" data-tooltip="Call Patient" title="Call Patient" aria-label="Call Patient" style="width: 40px; min-width: 40px; height: 40px; min-height: 40px;" class="patient-action-btn shrink-0 inline-flex items-center justify-center rounded-xl bg-slate-50 hover:bg-blue-50 text-slate-600 hover:text-blue-700 border border-slate-200 hover:border-blue-200 transition">
                  <svg width="16" height="16" style="width: 16px; height: 16px; min-width: 16px; min-height: 16px;" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"/></svg>
                </a>
                <a href="${waHref}" target="_blank" rel="noopener" data-tooltip="WhatsApp" title="Message on WhatsApp" aria-label="Message on WhatsApp" style="width: 40px; min-width: 40px; height: 40px; min-height: 40px;" class="patient-action-btn shrink-0 inline-flex items-center justify-center rounded-xl bg-slate-50 hover:bg-emerald-50 text-slate-600 hover:text-emerald-700 border border-slate-200 hover:border-emerald-200 transition">
                  <svg width="16" height="16" style="width: 16px; height: 16px; min-width: 16px; min-height: 16px;" fill="currentColor" viewBox="0 0 24 24"><path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981z"/></svg>
                </a>
                <button type="button" data-patient-name="${escapeHtml(p.name)}" data-patient-phone="${escapeHtml(p.phone)}" data-onclick="openCreateInvoiceWithPatient(this.dataset.patientName, this.dataset.patientPhone)" data-tooltip="Create Invoice" title="Create / Print Invoice" aria-label="Create / Print Invoice" style="width: 40px; min-width: 40px; height: 40px; min-height: 40px; padding: 0;" class="patient-action-btn shrink-0 inline-flex items-center justify-center rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200 transition cursor-pointer">
                  <svg width="16" height="16" style="width: 16px; height: 16px; min-width: 16px; min-height: 16px;" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
                </button>
              </div>
              ${STATE.role === 'superadmin' ? `
              <button type="button" data-patient-phone="${escapeHtml(p.phone)}" data-onclick="deletePatientSuperadmin(this.dataset.patientPhone)" data-tooltip="Delete Patient" title="Delete Patient Record" aria-label="Delete Patient Record" style="width: 40px; min-width: 40px; height: 40px; min-height: 40px; padding: 0;" class="patient-action-btn shrink-0 inline-flex items-center justify-center rounded-xl bg-slate-50 hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-200 hover:border-rose-200 transition cursor-pointer">
                <svg width="16" height="16" style="width: 16px; height: 16px; min-width: 16px; min-height: 16px;" class="shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
              </button>` : ''}
            </div>
          </div>
        `;
      }).join('');
    }

    function filterPatients() {
      const val = document.getElementById('patientSearchInput')?.value || '';
      renderPatientsGrid(val);
    }

    
    function sendWhatsAppReminderManualById(aptId) {
      const apt = (appointments || []).find(a => String(a.id) === String(aptId));
      if (!apt) return showToast('Appointment not found', '');
      sendWhatsAppReminderManual(apt.patientPhone, apt.patientName, apt.time);
    }
  
    /* Manual WhatsApp sender */
    function sendWhatsAppReminderManual(phone, name, time) {
      const cleanPhone = phone.replace(/\D/g, '').replace(/^0/, '92');
      const text = encodeURIComponent(`Assalam-o-Alaikum ${name}, your consultation with ${STATE.currentDoctor || 'Consultants Clinic'} is confirmed for ${time}. Format: 100% Online Video Consultation (Zoom / WhatsApp Video).`);
      window.open(`https://wa.me/${cleanPhone}?text=${text}`, '_blank', 'noopener,noreferrer');
      showToast('WhatsApp message draft opened for ' + name, '');
    }

    /* ================================================= */
    /* APPOINTMENT STATUS & RESCHEDULE WORKFLOWS         */
    /* ================================================= */
    
    function updateReschedDatePreview() {
      const val = document.getElementById('actReschedDate')?.value;
      const prevEl = document.getElementById('actReschedDatePreview');
      if (prevEl) {
        prevEl.textContent = val ? `Selected: ${formatDateDMY(val)}` : '';
      }
    }
  
    function openAppointmentActionModal(aptId) {
      const apt = appointments.find(a => String(a.id) === String(aptId));
      if (!apt) return;
      STATE.activeAppointmentId = apt.id;
      document.getElementById('actModalTitle').textContent = apt.patientName + (apt.queueToken ? ` (Token #${apt.queueToken})` : '');
      document.getElementById('actModalSubtitle').textContent = `${apt.doctorName} · ${formatDateDMY(apt.date)} at ${apt.time} · Status: ${String(apt.status || 'confirmed').toUpperCase()}`;

      document.getElementById('actReschedDate').value = apt.date || TODAY_ISO;
      updateReschedDatePreview();
      document.getElementById('actReschedTime').value = to24HourInput(apt.time || '7:00 PM');

      const reqBox = document.getElementById('actRescheduleRequestBox');
      const reqText = document.getElementById('actRescheduleRequestText');
      const confirmBtn = document.getElementById('actConfirmRescheduleBtn');
      if (apt.status === 'reschedule_pending' || apt.rescheduleRequest) {
        reqBox.classList.remove('hidden');
        const r = apt.rescheduleRequest;
        reqText.textContent = r
          ? `Requested: ${r.requestedDate} at ${formatPgTimeTo12h(r.requestedTime)} (${r.reason || 'Patient WhatsApp request'})`
          : 'Patient requested a date/time change via WhatsApp.';
        if (confirmBtn) {
          confirmBtn.classList.toggle('hidden', !['admin', 'superadmin'].includes(STATE.role));
        }
      } else {
        reqBox.classList.add('hidden');
      }

      document.getElementById('appointmentActionModal').classList.remove('hidden');
    }

    function closeAppointmentActionModal() {
      document.getElementById('appointmentActionModal').classList.add('hidden');
      STATE.activeAppointmentId = null;
    }

    async function updateActiveAppointmentStatus(status) {
      if (!STATE.activeAppointmentId) return;
      if (status === 'cancelled') {
        const apt = appointments.find(a => String(a.id) === String(STATE.activeAppointmentId));
        const confirmed = await showConfirmActionModal({
          title: 'Cancel Appointment',
          subtitle: 'Appointment cancellation',
          message: `Cancel ${apt ? `${apt.patientName}'s appointment with ${apt.doctorName} (${formatDateDMY(apt.date)} at ${apt.time})` : 'this appointment'}?`,
          warningNote: 'Cancelled appointments release the booked slot back into availability.',
          confirmLabel: 'Yes, Cancel Appointment',
          tone: 'danger'
        });
        if (!confirmed) return;
      }
      try {
        const res = await fetch(`/api/appointments/${STATE.activeAppointmentId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Update failed');
        closeAppointmentActionModal();
        await loadDashboardFromBackend();
        showToast(`Appointment updated to ${status.replace(/_/g, ' ')}`, '');
      } catch (err) {
        showToast(err.message || 'Could not update status', '');
      }
    }

    async function confirmPatientReschedule() {
      if (!STATE.activeAppointmentId) return;
      try {
        const res = await fetch(`/api/appointments/${STATE.activeAppointmentId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ confirmReschedule: true })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Confirm failed');
        closeAppointmentActionModal();
        await loadDashboardFromBackend();
        showToast('Patient reschedule confirmed by Admin!', '');
      } catch (err) {
        showToast(err.message || 'Could not confirm reschedule', '');
      }
    }

    
    async function submitAppointmentReschedule() {
      return submitManualReschedule();
    }
    async function submitManualReschedule() {
      if (!STATE.activeAppointmentId) return;
      const newDate = document.getElementById('actReschedDate').value;
      const rawTime = document.getElementById('actReschedTime').value;
      const newTime = rawTime ? from24HourInput(rawTime) : '7:00 PM';
      try {
        const res = await fetch(`/api/appointments/${STATE.activeAppointmentId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ appointmentDate: newDate, appointmentTime: newTime })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Reschedule failed');
        closeAppointmentActionModal();
        await loadDashboardFromBackend();
        showToast(`Rescheduled to ${newDate} at ${newTime}`, '');
      } catch (err) {
        showToast(err.message || 'Reschedule conflict', '');
      }
    }

    /* Slot Blocking & Off-Day Leave Management */
    function openBlockSlotModal(defaultDoc) {
      const sel = document.getElementById('blkDoctorSelect');
      const uniqueDocs = [];
      const seen = new Set();
      (STATE.doctors || []).forEach(d => {
        const n = (d.name || '').trim();
        if (n && !seen.has(n)) { seen.add(n); uniqueDocs.push(d); }
      });
      const docs = uniqueDocs.length ? uniqueDocs : (STATE.currentDoctor && STATE.currentDoctor !== 'ALL' ? [{ name: STATE.currentDoctor }] : []);
      const targetDoc = defaultDoc || (STATE.currentDoctor === 'ALL' ? docs[0]?.name : STATE.currentDoctor) || docs[0]?.name || 'Consultant';

      if (sel) {
        if (STATE.role === 'doctor') {
          sel.innerHTML = `<option value="${STATE.currentDoctor}">${STATE.currentDoctor}</option>`;
          document.getElementById('leaveDoctorSelectorRow')?.classList.add('hidden');
        } else {
          sel.innerHTML = docs.map(d => `<option value="${d.name}">${d.name}</option>`).join('');
          sel.value = targetDoc;
          document.getElementById('leaveDoctorSelectorRow')?.classList.remove('hidden');
        }
      }

      const today = STATE.selectedDate || TODAY_ISO;
      const fromEl = document.getElementById('blkDateInput');
      const toEl = document.getElementById('leaveToDate');
      if (fromEl) fromEl.value = today;
      if (toEl) toEl.value = today;

      const titleDocEl = document.getElementById('leaveModalDoctorName');
      if (titleDocEl) titleDocEl.textContent = targetDoc;

      updateLeaveModalLiveStatus(targetDoc);
      document.getElementById('blockSlotModal')?.classList.remove('hidden');
    }

    function closeBlockSlotModal() {
      document.getElementById('blockSlotModal')?.classList.add('hidden');
    }

    function onLeaveDoctorChanged(docName) {
      const titleDocEl = document.getElementById('leaveModalDoctorName');
      if (titleDocEl) titleDocEl.textContent = docName;
      updateLeaveModalLiveStatus(docName);
    }

    function updateLeaveModalLiveStatus(docName) {
      const banner = document.getElementById('leaveLiveStatusBanner');
      const box = document.getElementById('activeBlockedSlotsList');
      const countEl = document.getElementById('leaveDoctorBlocksCount');
      if (!banner) return;

      const list = STATE.blockedSlots || [];
      const docBlocks = list.filter(b => b.doctorName === 'ALL' || doctorMatches(b.doctorName, docName));
      const today = TODAY_ISO;
      
      const isCurrentlyOnLeave = docBlocks.some(b => b.date === today && b.fullDay);

      if (isCurrentlyOnLeave) {
        banner.className = 'p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 bg-amber-50 border-amber-300 text-amber-900';
        banner.innerHTML = `
          <div class="flex items-center gap-2.5">
            <span class="w-3.5 h-3.5 rounded-full bg-amber-500 animate-pulse shrink-0"></span>
            <div>
              <span class="font-extrabold text-amber-900 text-xs block">Currently on Leave</span>
              <span class="text-[11px] text-amber-800">Doctor has leave scheduled today. WhatsApp AI auto-triages patient bookings.</span>
            </div>
          </div>
          <span class="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-amber-200 text-amber-900 border border-amber-300 whitespace-nowrap">ON LEAVE</span>
        `;
      } else {
        banner.className = 'p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 bg-emerald-50 border-emerald-200 text-emerald-800';
        banner.innerHTML = `
          <div class="flex items-center gap-2.5">
            <span class="w-3.5 h-3.5 rounded-full bg-emerald-500 shrink-0"></span>
            <div>
              <span class="font-extrabold text-emerald-900 text-xs block">Available on Regular Duty</span>
              <span class="text-[11px] text-emerald-700">No active leave today. Ready to receive patient consultations.</span>
            </div>
          </div>
          <span class="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200 whitespace-nowrap">ON DUTY</span>
        `;
      }

      if (countEl) countEl.textContent = `${docBlocks.length} day${docBlocks.length === 1 ? '' : 's'}`;

      if (box) {
        if (!docBlocks.length) {
          box.innerHTML = '<p class="text-slate-400 italic text-[11px]">No active leave or off-days scheduled for this doctor.</p>';
        } else {
          box.innerHTML = docBlocks.map(b => `
            <div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              <div class="truncate">
                <span class="font-bold text-slate-800 font-mono">${formatDateDMY(b.date)}</span>
                <span class="text-slate-500">· ${b.reason || (b.fullDay ? 'Doctor Leave' : 'Blocked Slot')}</span>
              </div>
              <button type="button" data-onclick="unblockSlotById('${b.id}')" class="px-2 py-0.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 font-bold shrink-0 text-[11px] transition">Remove</button>
            </div>
          `).join('');
        }
      }
    }

    function applyQuickLeavePreset(preset) {
      const today = new Date();
      let fromDate = new Date();
      let toDate = new Date();

      if (preset === 'today') {
        fromDate = new Date();
        toDate = new Date();
      } else if (preset === 'tomorrow') {
        fromDate.setDate(today.getDate() + 1);
        toDate.setDate(today.getDate() + 1);
      } else if (preset === '3days') {
        fromDate = new Date();
        toDate.setDate(today.getDate() + 2);
      } else if (preset === 'week') {
        fromDate = new Date();
        toDate.setDate(today.getDate() + 6);
      }

      const fromStr = fromDate.toISOString().split('T')[0];
      const toStr = toDate.toISOString().split('T')[0];

      const fromEl = document.getElementById('blkDateInput');
      const toEl = document.getElementById('leaveToDate');
      if (fromEl) fromEl.value = fromStr;
      if (toEl) toEl.value = toStr;
      showToast(`Selected date range: ${formatDateDMY(fromStr)} to ${formatDateDMY(toStr)}`, 'info');
    }

    function onLeaveDateRangeChanged() {
      const fromEl = document.getElementById('blkDateInput');
      const toEl = document.getElementById('leaveToDate');
      if (fromEl && toEl && fromEl.value && toEl.value) {
        if (fromEl.value > toEl.value) {
          toEl.value = fromEl.value;
        }
      }
    }

    async function handleSaveDoctorLeave(e) {
      e.preventDefault();
      const submitBtn = document.getElementById('saveLeaveSubmitBtn');
      if (submitBtn) {
        if (submitBtn.disabled) return;
        submitBtn.disabled = true;
        submitBtn.classList.add('opacity-70', 'pointer-events-none');
      }

      const doctorName = document.getElementById('blkDoctorSelect')?.value || STATE.currentDoctor;
      const dateFrom = document.getElementById('blkDateInput')?.value || TODAY_ISO;
      const dateTo = document.getElementById('leaveToDate')?.value || dateFrom;
      const reason = document.getElementById('blkReasonInput')?.value.trim() || 'Doctor Leave / Conference';

      try {
        const res = await fetch('/api/blocked-slots', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            doctorName,
            dateFrom,
            dateTo,
            fullDay: true,
            reason
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to save leave');

        showToast(`Leave scheduled for ${doctorName} (${formatDateDMY(dateFrom)} – ${formatDateDMY(dateTo)})`, 'success');
        await loadDashboardFromBackend();
        updateLeaveModalLiveStatus(doctorName);
        renderSlotsGrid();
        setTimeout(closeBlockSlotModal, 300);
      } catch (err) {
        showToast('Error saving leave: ' + err.message, 'error');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.classList.remove('opacity-70', 'pointer-events-none');
        }
      }
    }

    async function handleCancelDoctorLeave() {
      const doctorName = document.getElementById('blkDoctorSelect')?.value || STATE.currentDoctor;
      const confirmed = await showConfirmActionModal({
        title: 'Cancel Leave / Return to Active Duty',
        subtitle: 'Duty Status Reset',
        message: `Cancel all scheduled leave for ${doctorName} and mark doctor active on regular duty?`,
        warningNote: 'This will re-open schedule slots for patient bookings.',
        confirmLabel: 'Yes, Set Active',
        tone: 'warning'
      });
      if (!confirmed) return;

      try {
        const res = await fetch('/api/blocked-slots', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            doctorName,
            action: 'clear_doctor_leave'
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to cancel leave');

        showToast(data.message || `Leave cancelled for ${doctorName}. Doctor is now active on regular duty!`, 'success');
        await loadDashboardFromBackend();
        updateLeaveModalLiveStatus(doctorName);
        renderSlotsGrid();
      } catch (err) {
        showToast('Error: ' + err.message, 'error');
      }
    }

    async function unblockSlotById(id) {
      try {
        const res = await fetch(`/api/blocked-slots/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          credentials: 'same-origin'
        });
        if (!res.ok) throw new Error('Failed to remove block');
        STATE.blockedSlots = (STATE.blockedSlots || []).filter(b => b.id !== id);
        showToast('Leave date removed', 'info');
        const docName = document.getElementById('blkDoctorSelect')?.value || STATE.currentDoctor;
        updateLeaveModalLiveStatus(docName);
        renderSlotsGrid();
      } catch (err) {
        showToast('Error removing block: ' + err.message, 'error');
      }
    }

    /* Live WhatsApp Chats Inbox & Per-Chat Human Handoff */
    async function loadWhatsAppChats() {
      const listEl = document.getElementById('chatsThreadList');
      if (!listEl) return;
      listEl.innerHTML = '<p class="p-6 text-xs text-center text-slate-400">Loading conversations...</p>';
      try {
        const res = await fetch('/api/chats');
        if (!res.ok) throw new Error('Could not load chats');
        const data = await res.json();
        STATE.chats = data.chats || [];

        if (!STATE.chats.length) {
          listEl.innerHTML = '<p class="p-6 text-xs text-center text-slate-400">No WhatsApp messages recorded yet.</p>';
          return;
        }

        listEl.innerHTML = STATE.chats.map(c => `
          <button data-onclick="selectChatThread('${encodeURIComponent(c.jid)}')" class="w-full text-left p-3.5 hover:bg-slate-50 transition flex items-start justify-between gap-2 ${STATE.activeChatJid === c.jid ? 'bg-blue-50/70' : ''}">
            <div class="min-w-0">
              <p class="text-xs font-bold text-slate-900 truncate">${escapeHtml(c.patientName)}</p>
              <p class="text-[11px] text-slate-500">${escapeHtml(c.displayPhone)}</p>
              <p class="text-[11px] text-slate-600 truncate mt-1">${escapeHtml(c.lastMessage || '')}</p>
            </div>
            <span class="px-2 py-0.5 rounded-full text-[9px] font-bold shrink-0 ${c.isAiPaused ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'}">
              ${c.isAiPaused ? 'AI Paused' : 'AI Active'}
            </span>
          </button>
        `).join('');

        if (STATE.activeChatJid) {
          const active = STATE.chats.find(c => c.jid === STATE.activeChatJid);
          if (active) selectChatThread(encodeURIComponent(active.jid));
        }
      } catch (err) {
        listEl.innerHTML = `<p class="p-6 text-xs text-center text-rose-500">${err.message}</p>`;
      }
    }

    function selectChatThread(encodedJid) {
      const jid = decodeURIComponent(encodedJid);
      const thread = (STATE.chats || []).find(c => c.jid === jid);
      if (!thread) return;
      STATE.activeChatJid = jid;

      document.getElementById('chatDetailName').textContent = thread.patientName;
      document.getElementById('chatDetailPhone').textContent = `${thread.displayPhone} · ${thread.messages.length} recent messages`;
      document.getElementById('chatDetailControls').classList.remove('hidden');

      const toggleBtn = document.getElementById('chatToggleAiBtn');
      if (thread.isAiPaused) {
        toggleBtn.textContent = ' Resume AI for Chat';
        toggleBtn.className = 'px-3 py-1.5 rounded-xl text-xs font-bold border bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 transition';
      } else {
        toggleBtn.textContent = 'Pause AI (Human Takeover)';
        toggleBtn.className = 'px-3 py-1.5 rounded-xl text-xs font-bold border bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100 transition';
      }

      const cleanDigits = (thread.displayPhone || '').replace(/\D/g, '');
      const waLink = document.getElementById('chatOpenWaLink');
      if (waLink) waLink.href = cleanDigits ? `https://wa.me/${cleanDigits.startsWith('92') ? cleanDigits : '92' + cleanDigits.replace(/^0/, '')}` : '#';

      const msgBox = document.getElementById('chatMessagesBox');
      msgBox.innerHTML = thread.messages.map(m => {
        const isUser = m.role === 'user';
        return `
          <div class="flex ${isUser ? 'justify-start' : 'justify-end'}">
            <div class="max-w-[80%] px-3.5 py-2 rounded-2xl ${isUser ? 'bg-white border border-slate-200 text-slate-800' : 'bg-blue-600 text-white'} shadow-2xs">
              <p class="whitespace-pre-wrap leading-relaxed">${escapeHtml(m.content || '')}</p>
              <p class="text-[9px] opacity-70 mt-1 text-right">${m.created_at ? new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</p>
            </div>
          </div>
        `;
      }).join('');
      msgBox.scrollTop = msgBox.scrollHeight;
    }

    async function toggleChatAiPause() {
      if (!STATE.activeChatJid) return;
      const thread = (STATE.chats || []).find(c => c.jid === STATE.activeChatJid);
      if (!thread) return;
      try {
        const res = await fetch(`/api/chats/${encodeURIComponent(thread.jid)}/toggle-ai`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paused: !thread.isAiPaused, patientName: thread.patientName })
        });
        if (!res.ok) throw new Error('Toggle failed');
        await loadWhatsAppChats();
        showToast(!thread.isAiPaused ? `AI paused for ${thread.patientName} (Human Takeover)` : `AI resumed for ${thread.patientName}`, '');
      } catch (err) {
        showToast('Could not toggle chat AI state', '');
      }
    }

    /* ========================================================= */
    /* DOCTOR PERSONAL AI ASSISTANT (PA) CLIENT CONTROLLER       */
    /* ========================================================= */
    let CURRENT_PA_DATA = null;

    async function loadDoctorPAData(selectedDoctorKey = null) {
      try {
        const isSuperOrAdmin = STATE.role === 'superadmin' || STATE.role === 'admin';
        const query = selectedDoctorKey ? `?doctorKey=${encodeURIComponent(selectedDoctorKey)}` : '';
        const res = await fetch('/api/doctor-pa/status' + query, { credentials: 'same-origin' });
        if (!res.ok) {
          if (res.status === 401) { window.location.href = '/login'; return; }
          throw new Error('Failed to load PA status');
        }
        const data = await res.json();
        CURRENT_PA_DATA = data;

        const doc = data.doctor || {};
        const titleEl = document.getElementById('paSectionTitle');
        const subEl = document.getElementById('paSectionSubtitle');
        const activeBadge = document.getElementById('paActiveStatusBadge');
        const instLabel = document.getElementById('paInstanceNameLabel');
        const connBadge = document.getElementById('paConnectionBadge');
        const aiToggleBtn = document.getElementById('paAiToggleBtn');
        const specialtyBadge = document.getElementById('paDoctorSpecialtyBadge');
        const hoursBadge = document.getElementById('paDoctorHoursBadge');
        const instructionsInput = document.getElementById('paCustomInstructions');
        const chatCountBadge = document.getElementById('paChatCountBadge');
        const chatsList = document.getElementById('paChatsList');

        const paAdminBotControls = document.getElementById('paAdminBotControls');
        const paDoctorBotNotice = document.getElementById('paDoctorBotNotice');
        const paAdminQrControls = document.getElementById('paAdminQrControls');
        const paDoctorQrNotice = document.getElementById('paDoctorQrNotice');
        const paSaveGuidelinesWrapper = document.getElementById('paSaveGuidelinesWrapper');
        const promptPermissionBadge = document.getElementById('promptPermissionBadge');
        const promptReadOnlyNotice = document.getElementById('promptReadOnlyNotice');
        const adminGuardrailsBlock = document.getElementById('adminGuardrailsBlock');

        if (titleEl) {
          titleEl.textContent = isSuperOrAdmin
            ? 'Clinic AI Control Center'
            : `Clinic AI Assistant (${doc.name || 'Doctor'})`;
        }
        if (subEl) {
          subEl.textContent = isSuperOrAdmin
            ? 'Autonomous medical receptionist, prompt governance, injection guardrails, and WhatsApp gateway control.'
            : `Assigned clinical receptionist and appointment coordinator for ${doc.name} (${doc.specialty || 'Specialist'}).`;
        }
        if (instLabel) instLabel.textContent = `Instance: ${data.instanceName}`;

        if (activeBadge) {
          const isDisconnected = !data.isAiPaused && data.connectionState && data.connectionState !== 'open';
          if (data.isAiPaused) {
            activeBadge.textContent = 'AI Paused';
            activeBadge.className = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200';
          } else if (isDisconnected) {
            activeBadge.textContent = 'WhatsApp Disconnected';
            activeBadge.className = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200';
          } else {
            activeBadge.textContent = 'AI Active';
            activeBadge.className = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200';
          }
        }

        if (aiToggleBtn) {
          aiToggleBtn.textContent = data.isAiPaused ? 'Turn Bot ON' : 'Turn Bot OFF';
          aiToggleBtn.className = data.isAiPaused
            ? 'px-3 py-1.5 rounded-xl text-xs font-bold border transition bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
            : 'px-3 py-1.5 rounded-xl text-xs font-bold border transition bg-rose-50 text-rose-700 border-rose-300 hover:bg-rose-100';
        }

        // Role-based visibility for AI Power, QR code, and Prompt editing
        if (paAdminBotControls) paAdminBotControls.classList.toggle('hidden', !isSuperOrAdmin);
        if (paDoctorBotNotice) paDoctorBotNotice.classList.toggle('hidden', isSuperOrAdmin);
        if (paAdminQrControls) paAdminQrControls.classList.toggle('hidden', !isSuperOrAdmin);
        if (paDoctorQrNotice) paDoctorQrNotice.classList.toggle('hidden', isSuperOrAdmin);
        if (paSaveGuidelinesWrapper) paSaveGuidelinesWrapper.classList.toggle('hidden', !isSuperOrAdmin);
        if (adminGuardrailsBlock) adminGuardrailsBlock.classList.toggle('hidden', !isSuperOrAdmin);

        if (specialtyBadge) specialtyBadge.textContent = doc.specialty || 'Clinical Specialist';
        if (hoursBadge) hoursBadge.textContent = 'Consulting: Monday - Saturday (7:00 PM - 9:00 PM)';

        if (instructionsInput) {
          instructionsInput.value = data.settings?.instructions || '';
          instructionsInput.disabled = !isSuperOrAdmin;
          instructionsInput.classList.toggle('bg-slate-100', !isSuperOrAdmin);
          instructionsInput.classList.toggle('text-slate-500', !isSuperOrAdmin);
        }
        if (promptPermissionBadge) {
          promptPermissionBadge.textContent = isSuperOrAdmin ? 'ADMIN EDITABLE' : 'LOCKED (ADMIN ONLY)';
          promptPermissionBadge.className = isSuperOrAdmin
            ? 'text-[10px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200'
            : 'text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200';
        }
        if (promptReadOnlyNotice) promptReadOnlyNotice.classList.toggle('hidden', isSuperOrAdmin);

        // Render Doctor Selector for Super Admin & Admin
        const switcherWrapper = document.getElementById('paDoctorSwitcherWrapper');
        const docSelect = document.getElementById('paDoctorSelect');
        if (switcherWrapper && docSelect) {
          if (isSuperOrAdmin && Array.isArray(data.allDoctors) && data.allDoctors.length > 0) {
            switcherWrapper.classList.remove('hidden');
            docSelect.innerHTML = data.allDoctors.map(d =>
              `<option value="${d.key}" ${d.key === doc.key ? 'selected' : ''}>${d.name} (${d.specialty})</option>`
            ).join('');
          } else {
            switcherWrapper.classList.add('hidden');
          }
        }

        // Render chats
        const chats = data.chats || [];
        if (chatCountBadge) chatCountBadge.textContent = `${chats.length} Recent Messages`;
        if (chatsList) {
          if (!chats.length) {
            chatsList.innerHTML = `<p class="text-center text-xs text-slate-400 py-8">No WhatsApp messages yet on ${doc.name}'s schedule.</p>`;
          } else {
            chatsList.innerHTML = chats.map(c => `
              <div class="py-3 flex items-start justify-between gap-3">
                <div class="space-y-0.5 min-w-0">
                  <div class="flex items-center gap-2">
                    <span class="font-bold text-xs text-slate-800">${(c.patient_phone || '').replace('@s.whatsapp.net', '')}</span>
                    <span class="text-[10px] px-1.5 py-0.2 rounded font-semibold ${c.role === 'assistant' ? 'bg-purple-50 text-purple-700' : 'bg-slate-100 text-slate-600'}">${c.role === 'assistant' ? 'AI Reply' : 'Patient'}</span>
                  </div>
                  <p class="text-xs text-slate-600 line-clamp-2">${escapeHtml(c.content || '')}</p>
                </div>
                <span class="text-[10px] text-slate-400 whitespace-nowrap shrink-0">${c.created_at ? new Date(c.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</span>
              </div>
            `).join('');
          }
        }
      } catch (err) {
        console.error('Doctor PA load error:', err);
      }
    }

    function switchPADoctor(docKey) {
      loadDoctorPAData(docKey);
    }

    async function fetchDoctorPAQr(force = false) {
      const img = document.getElementById('paQrImage');
      const box = document.getElementById('paQrDisplayBox');
      showToast(force ? 'Re-creating fresh WhatsApp QR code...' : 'Requesting QR code from Evolution API...', '');
      try {
        const targetDocKey = CURRENT_PA_DATA?.doctor?.key || '';
        const params = new URLSearchParams();
        if (targetDocKey) params.set('doctorKey', targetDocKey);
        if (force) params.set('force', 'true');
        const query = params.toString() ? `?${params.toString()}` : '';
        const res = await fetch('/api/doctor-pa/qr' + query, { credentials: 'same-origin' });
        const data = await res.json();
        if (data.base64) {
          if (img) img.src = data.base64.startsWith('data:') ? data.base64 : `data:image/png;base64,${data.base64}`;
          if (box) box.classList.remove('hidden');
          showToast(force ? 'Fresh QR generated! Scan with WhatsApp' : 'Scan QR code with WhatsApp', 'success');
        } else if (data.code) {
          if (img && data.base64) img.src = data.base64.startsWith('data:') ? data.base64 : `data:image/png;base64,${data.base64}`;
          if (box) box.classList.remove('hidden');
          showToast('Scan QR code with WhatsApp', '');
        } else if (data.state === 'open' && !force) {
          showToast('WhatsApp is already connected and active! Click "Re-create QR Code" to pair again.', 'success');
          await loadDoctorPAData(targetDocKey);
        } else {
          showToast('Could not fetch QR: ' + (data.error || 'Retry in a moment'), '');
        }
      } catch (e) {
        showToast('QR code network error', '');
      }
    }

    async function handlePAAction(action) {
      const targetDocKey = CURRENT_PA_DATA?.doctor?.key || '';
      const ok = await showConfirmActionModal({
        title: action === 'restart' ? 'Restart Connection Socket' : 'Disconnect WhatsApp',
        subtitle: `Action on ${CURRENT_PA_DATA?.instanceName || 'Doctor PA'}`,
        message: action === 'restart'
          ? 'Restart the Baileys connection socket for this doctor?'
          : 'Are you sure you want to log out and disconnect this WhatsApp instance? An admin must scan QR code again to reconnect.',
        warningNote: action === 'logout' ? 'WhatsApp bot will stop responding until reconnected!' : '',
        confirmLabel: action === 'restart' ? 'Restart Socket' : 'Disconnect WhatsApp',
        tone: action === 'logout' ? 'danger' : 'primary'
      });
      if (!ok) return;

      try {
        showToast('Processing action...', '');
        const res = await fetch('/api/doctor-pa/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, doctorKey: targetDocKey })
        });
        const json = await res.json();
        if (json.success) {
          showToast(`Action ${action} successful`, 'success');
          await loadDoctorPAData(targetDocKey);
        } else {
          showToast('Action failed: ' + (json.error || 'Unknown error'), '');
        }
      } catch (e) {
        showToast('Network error during action', '');
      }
    }

    async function toggleDoctorAiPA() {
      const targetDocKey = CURRENT_PA_DATA?.doctor?.key || '';
      try {
        const res = await fetch('/api/doctor-pa/toggle-ai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ doctorKey: targetDocKey })
        });
        const json = await res.json();
        if (json.success) {
          showToast(json.isAiPaused ? 'Clinic AI Bot Paused' : 'Clinic AI Bot Resumed & Active', 'success');
          await loadDoctorPAData(targetDocKey);
        } else {
          showToast(json.error || 'Permission denied', '');
        }
      } catch (e) {
        showToast('Could not toggle AI state', '');
      }
    }

    async function saveDoctorPASettings() {
      const targetDocKey = CURRENT_PA_DATA?.doctor?.key || 'clinic';
      const text = document.getElementById('paCustomInstructions')?.value || '';
      try {
        const res = await fetch('/api/doctor-pa/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            doctorKey: targetDocKey,
            instructions: text
          })
        });
        const json = await res.json();
        if (json.success) {
          showToast('Saved', '✓');
        } else {
          showToast('Failed to save settings: ' + (json.error || 'Denied'), '');
        }
      } catch (e) {
        showToast('Network error saving settings', '');
      }
    }

    /* AI Safety & Guardrails Management */
    let CURRENT_GUARDRAILS = { blocklist: [] };

    async function loadGuardrails() {
      const isSuperOrAdmin = STATE.role === 'superadmin' || STATE.role === 'admin';
      if (!isSuperOrAdmin) return;
      try {
        const res = await fetch('/api/admin/guardrails');
        if (!res.ok) return;
        const data = await res.json();
        const blocklist = (data.guardrails && (data.guardrails.customBlocklist || data.guardrails.blocklist)) || data.blocklist || data.customBlocklist || [];
        CURRENT_GUARDRAILS = { ...data, blocklist };
        renderGuardrailsList();
      } catch (err) {
        console.warn('Failed to load guardrails', err);
      }
    }

    function renderGuardrailsList() {
      const listEl = document.getElementById('guardrailKeywordsList');
      if (!listEl) return;
      const blocklist = CURRENT_GUARDRAILS.blocklist || [];
      if (!blocklist.length) {
        listEl.innerHTML = '<span class="text-slate-400 text-xs italic">No custom blocked keywords yet. Standard anti-injection patterns active.</span>';
        return;
      }
      listEl.innerHTML = blocklist.map(kw => `
        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
          <span>${escapeHtml(kw)}</span>
          <button type="button" data-onclick="removeGuardrailKeyword('${escapeHtml(kw)}')" class="hover:text-rose-900 text-rose-400 text-sm font-bold leading-none cursor-pointer">&times;</button>
        </span>
      `).join('');
    }

    async function addGuardrailKeyword() {
      const input = document.getElementById('newGuardrailInput');
      if (!input) return;
      const kw = input.value.trim().toLowerCase();
      if (!kw) return;
      const currentList = CURRENT_GUARDRAILS.blocklist || [];
      if (currentList.includes(kw)) {
        showToast('Keyword already in guardrail blocklist', '');
        return;
      }
      const updated = [...currentList, kw];
      try {
        const res = await fetch('/api/admin/guardrails', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ blocklist: updated, customBlocklist: updated })
        });
        const data = await res.json();
        if (data.success) {
          input.value = '';
          const returnedList = (data.guardrails && (data.guardrails.customBlocklist || data.guardrails.blocklist)) || data.blocklist || data.customBlocklist || updated;
          CURRENT_GUARDRAILS.blocklist = returnedList;
          renderGuardrailsList();
          showToast('Guardrail rule added', 'success');
        } else {
          showToast('Failed to save guardrail: ' + (data.error || 'Error'), '');
        }
      } catch (err) {
        showToast('Network error saving guardrail', '');
      }
    }

    async function removeGuardrailKeyword(kw) {
      const currentList = CURRENT_GUARDRAILS.blocklist || [];
      const updated = currentList.filter(k => k.toLowerCase() !== kw.toLowerCase());
      try {
        const res = await fetch('/api/admin/guardrails', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ blocklist: updated, customBlocklist: updated })
        });
        const data = await res.json();
        if (data.success) {
          const returnedList = (data.guardrails && (data.guardrails.customBlocklist || data.guardrails.blocklist)) || data.blocklist || data.customBlocklist || updated;
          CURRENT_GUARDRAILS.blocklist = returnedList;
          renderGuardrailsList();
          showToast('Guardrail rule removed', 'success');
        }
      } catch (err) {
        showToast('Network error updating guardrails', '');
      }
    }

    /* ================================================= */
    /* CLINIC INCIDENT & ERROR LOG ENGINE                */
    /* ================================================= */
    let SYSTEM_ERROR_LOGS_CACHE = [];
    let SYSTEM_ERROR_FILTER = 'all';

    async function loadErrorLogs() {
      const isSuperOrAdmin = STATE.role === 'superadmin' || STATE.role === 'admin';
      if (!isSuperOrAdmin) return;
      const tbody = document.getElementById('errorLogsTableBody');
      if (tbody) tbody.innerHTML = '<tr><td colspan="5" class="py-8 text-center text-slate-400">Loading incident and error logs...</td></tr>';
      try {
        const res = await fetch('/api/admin/error-logs');
        if (!res.ok) throw new Error('Failed to load error logs');
        const data = await res.json();
        SYSTEM_ERROR_LOGS_CACHE = data.logs || [];
        renderErrorLogsSection();
      } catch (err) {
        if (tbody) tbody.innerHTML = `<tr><td colspan="5" class="py-8 text-center text-rose-500">Error loading incident logs: ${escapeHtml(err.message)}</td></tr>`;
      }
    }

    function renderErrorLogsSection() {
      const tbody = document.getElementById('errorLogsTableBody');
      const totalCountBadge = document.getElementById('errLogTotalCount');
      const aiCountBadge = document.getElementById('errLogAiCount');
      const waCountBadge = document.getElementById('errLogWaCount');
      const secCountBadge = document.getElementById('errLogSecCount');
      
      const logs = SYSTEM_ERROR_LOGS_CACHE || [];
      if (totalCountBadge) totalCountBadge.textContent = logs.length;
      if (aiCountBadge) aiCountBadge.textContent = logs.filter(l => l.category === 'AI_SERVICE').length;
      if (waCountBadge) waCountBadge.textContent = logs.filter(l => l.category === 'WHATSAPP_SOCKET').length;
      if (secCountBadge) secCountBadge.textContent = logs.filter(l => l.category === 'SECURITY').length;

      let filtered = logs;
      if (SYSTEM_ERROR_FILTER === 'critical') {
        filtered = logs.filter(l => l.severity === 'critical');
      } else if (SYSTEM_ERROR_FILTER === 'ai') {
        filtered = logs.filter(l => l.category === 'AI_SERVICE');
      } else if (SYSTEM_ERROR_FILTER === 'wa') {
        filtered = logs.filter(l => l.category === 'WHATSAPP_SOCKET');
      } else if (SYSTEM_ERROR_FILTER === 'security') {
        filtered = logs.filter(l => l.category === 'SECURITY');
      }

      if (!tbody) return;
      if (!filtered.length) {
        tbody.innerHTML = '<tr><td colspan="5" class="py-8 text-center text-slate-400">No incident logs found for this filter. All systems operational.</td></tr>';
        return;
      }

      tbody.innerHTML = filtered.map(log => {
        const d = new Date(log.timestamp);
        const dateStr = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
        const timeStr = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        
        const sevClass = log.severity === 'critical' ? 'bg-rose-100 text-rose-800 border-rose-300' : (log.severity === 'warning' ? 'bg-amber-100 text-amber-800 border-amber-300' : 'bg-blue-100 text-blue-800 border-blue-300');
        const catClass = log.category === 'SECURITY' ? 'bg-purple-100 text-purple-800 border-purple-300' : (log.category === 'AI_SERVICE' ? 'bg-sky-100 text-sky-800 border-sky-300' : 'bg-slate-100 text-slate-700 border-slate-300');

        return `
          <tr class="hover:bg-slate-50/70 transition">
            <td class="py-3 px-3 whitespace-nowrap text-slate-500 font-mono text-[11px]">
              <div>${dateStr}</div>
              <div class="text-[10px] text-slate-400">${timeStr}</div>
            </td>
            <td class="py-3 px-3 whitespace-nowrap">
              <span class="px-2 py-0.5 rounded text-[10px] font-extrabold uppercase border ${sevClass}">${escapeHtml(log.severity || 'warning')}</span>
            </td>
            <td class="py-3 px-3 whitespace-nowrap">
              <span class="px-2 py-0.5 rounded text-[10px] font-bold border ${catClass}">${escapeHtml(log.category || 'SYSTEM')}</span>
            </td>
            <td class="py-3 px-3">
              <span class="font-bold text-slate-900">${escapeHtml(log.title || 'Incident')}</span>
            </td>
            <td class="py-3 px-3 text-slate-600 max-w-md break-words font-mono text-[11px]">
              ${escapeHtml(log.details || '--')}
            </td>
          </tr>
        `;
      }).join('');
    }

    function filterErrorLogs(filterType) {
      SYSTEM_ERROR_FILTER = filterType;
      document.querySelectorAll('.err-filter-btn').forEach(btn => {
        btn.classList.toggle('bg-blue-600', btn.dataset.filter === filterType);
        btn.classList.toggle('text-white', btn.dataset.filter === filterType);
        btn.classList.toggle('bg-slate-100', btn.dataset.filter !== filterType);
        btn.classList.toggle('text-slate-600', btn.dataset.filter !== filterType);
      });
      renderErrorLogsSection();
    }

    async function clearErrorLogs() {
      const ok = await showConfirmActionModal({
        title: 'Clear Incident & Error Logs',
        message: 'Are you sure you want to clear all logged system errors and security incidents?',
        tone: 'danger',
        confirmLabel: 'Clear Logs'
      });
      if (!ok) return;
      try {
        const res = await fetch('/api/admin/error-logs/clear', { method: 'POST' });
        const data = await res.json();
        if (data.success) {
          showToast('Incident logs cleared', 'success');
          await loadErrorLogs();
        } else {
          showToast('Failed to clear logs', '');
        }
      } catch (e) {
        showToast('Network error clearing logs', '');
      }
    }

    STATE.activeAuditTab = STATE.activeAuditTab || (STATE.role === 'doctor' ? 'doctor' : 'admin');

    function isCriticalAuditLog(l) {
      if (l.critical === true || l.is_critical === true || l.isCritical === true || l.isBig === true || l.logType === 'big') return true;
      const text = `${l.action || ''} ${l.details || ''} ${l.actor || ''}`.toUpperCase();
      return /DELETE|REMOVE|APPROV|REJECT|PASSWORD|CONFIG|CREDENTIAL|DEACTIVATE|ACTIVATE|LEAVE|ROLE|INCIDENT|ERROR|FAIL|BREACH|SECURITY|SECRET|BOT|POWER/i.test(text);
    }

    async function refreshAuditLogs() {
      try {
        const res = await fetch('/api/admin/audit-logs', { credentials: 'same-origin' });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.logs)) {
            STATE.auditLogs = data.logs;
            renderAuditLogSection();
            showToast('Audit logs refreshed', 'success');
            return;
          }
        }
      } catch (e) {}
      await loadDashboardFromBackend();
      renderAuditLogSection();
    }

    async function loadLoginHistory() {
      if (STATE.role !== 'superadmin') return;
      const body = document.getElementById('auditLogTableBody');
      if (body) body.innerHTML = '<tr><td colspan="5" class="py-8 text-center text-slate-400">Loading sign-in history…</td></tr>';
      try {
        const res = await fetch('/api/admin/login-history', { credentials: 'same-origin', cache: 'no-store' });
        const data = await res.json();
        if (!res.ok || !Array.isArray(data.logins)) throw new Error(data.error || 'Could not load login history');
        STATE.loginHistory = data.logins;
        renderAuditLogSection();
      } catch (e) {
        if (body) body.innerHTML = '<tr><td colspan="5" class="py-8 text-center text-rose-600">Could not load sign-in history.</td></tr>';
      }
    }

    function switchAuditTab(tab) {
      const isAdmin = ['superadmin', 'admin'].includes(STATE.role);
      const isDoctor = STATE.role === 'doctor';
      if ((tab === 'admin' && !isAdmin) || (tab === 'doctor' && !isAdmin && !isDoctor) || (tab === 'logins' && STATE.role !== 'superadmin')) {
        showToast('You do not have access to this activity view', '');
        return;
      }
      STATE.activeAuditTab = tab;
      const base = 'px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer';
      ['critical', 'admin', 'doctor', 'logins'].forEach(key => {
        const button = document.getElementById(`auditTabBtn-${key}`);
        if (!button) return;
        const active = tab === key;
        const color = key === 'critical' ? 'rose' : 'blue';
        button.className = `${base} ${active ? `bg-${color}-50 text-${color}-700 border border-${color}-300 shadow-xs` : 'bg-slate-100 hover:bg-slate-200 text-slate-700'}`;
      });
      if (tab === 'logins') {
        loadLoginHistory();
        return;
      }
      renderAuditLogSection();
    }

    /* Super Admin & Admin Audit Log Renderer */
    function renderAuditLogSection() {
      const tbody = document.getElementById('auditLogTableBody');
      if (!tbody) return;
      const isSuperOrAdmin = STATE.role === 'superadmin' || STATE.role === 'admin';
      const isDoctor = STATE.role === 'doctor';
      if (!isSuperOrAdmin && !isDoctor) {
        tbody.innerHTML = '<tr><td colspan="5" class="py-8 text-center text-rose-500 font-bold">Access denied.</td></tr>';
        return;
      }
      const allLogs = STATE.auditLogs || [];
      const adminLogs = isSuperOrAdmin ? allLogs.filter(l => ['admin', 'superadmin'].includes(String(l.role || '').toLowerCase()) && String(l.action || '').toLowerCase() !== 'user login') : [];
      const doctorLogs = isSuperOrAdmin ? allLogs.filter(l => String(l.role || '').toLowerCase() === 'doctor') : allLogs;
      const criticalLogs = (isSuperOrAdmin || isDoctor) ? allLogs.filter(isCriticalAuditLog) : [];
      const loginLogs = STATE.loginHistory || [];
      const counts = { critical: criticalLogs.length, admin: adminLogs.length, doctor: doctorLogs.length, logins: loginLogs.length };
      Object.entries({ critical: 'auditCriticalCountBadge', admin: 'auditAdminCountBadge', doctor: 'auditDoctorCountBadge', logins: 'auditLoginCountBadge' }).forEach(([key, id]) => {
        const badge = document.getElementById(id);
        if (badge) badge.textContent = String(counts[key]);
      });

      const visibleTabs = {
        critical: isSuperOrAdmin || isDoctor,
        admin: isSuperOrAdmin,
        doctor: isSuperOrAdmin || isDoctor,
        logins: STATE.role === 'superadmin'
      };
      Object.entries(visibleTabs).forEach(([key, visible]) => {
        const button = document.getElementById(`auditTabBtn-${key}`);
        if (button) button.classList.toggle('hidden', !visible);
      });

      const activeTab = STATE.activeAuditTab || (isDoctor ? 'doctor' : 'admin');
      const displayLogs = activeTab === 'critical' ? criticalLogs : activeTab === 'admin' ? adminLogs : activeTab === 'doctor' ? doctorLogs : loginLogs;

      if (!displayLogs.length) {
        const emptyMessage = activeTab === 'logins' ? 'No sign-ins recorded.' : `No ${activeTab === 'critical' ? 'critical ' : activeTab === 'doctor' ? 'doctor ' : 'admin '}changes recorded.`;
        tbody.innerHTML = `<tr><td colspan="5" class="py-8 text-center text-slate-400">${emptyMessage}</td></tr>`;
        return;
      }
      const rows = activeTab === 'logins' ? loginLogs.map(l => ({ ...l, action: 'Successful sign-in', details: l.username ? `Username: ${l.username}` : 'Successful sign-in' })) : displayLogs;
      tbody.innerHTML = rows.map(l => {
        const isCrit = isCriticalAuditLog(l);
        const timeStr = l.timestamp ? (formatDateDMY(l.timestamp) + ' ' + new Date(l.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) : '-';
        return `
        <tr class="hover:bg-slate-50 transition-colors">
          <td class="py-2.5 px-3 text-slate-500 whitespace-nowrap font-mono text-[11px]">${timeStr}</td>
          <td class="py-2.5 px-3 font-semibold text-slate-800">${escapeHtml(l.actor || 'System')} <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 uppercase font-mono">${escapeHtml(l.role || '')}</span></td>
          <td class="py-2.5 px-3 font-mono text-[11px] text-slate-600">${escapeHtml(l.ip || '127.0.0.1')}</td>
          <td class="py-2.5 px-3 font-bold ${isCrit ? 'text-rose-700' : 'text-blue-700'}">${escapeHtml(l.action || '')}</td>
          <td class="py-2.5 px-3 text-slate-600">${escapeHtml(l.details || '')}</td>
        </tr>
      `;}).join('');
    }

    /* ================================================= */
    /* SUPER ADMIN WHATSAPP DIAGNOSTICS & LIVE LOG ENGINE */
    /* ================================================= */
    let WA_DIAGNOSTICS_DATA = null;
    let WA_DIAGNOSTICS_TIMER = null;

    async function loadWhatsAppDiagnostics(silent = false) {
      if (STATE.role !== 'superadmin' && STATE.role !== 'admin') return;
      if (!silent) {
        const tbody = document.getElementById('waDiagnosticLogTableBody');
        if (tbody && (!WA_DIAGNOSTICS_DATA || !WA_DIAGNOSTICS_DATA.logs)) {
          tbody.innerHTML = '<tr><td colspan="6" class="py-8 text-center text-slate-400">Fetching live diagnostics and socket states...</td></tr>';
        }
      }

      try {
        const res = await fetch('/api/admin/whatsapp-diagnostics');
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Failed to load diagnostics');
        }

        WA_DIAGNOSTICS_DATA = data;
        STATE.whatsappLogs = data.logs || [];

        // 1. Render Instance Cards
        const instances = data.instances || [];
        instances.forEach(inst => {
          const badge = document.getElementById(`instBadge-${inst.instance}`);
          const ownerEl = document.getElementById(`instOwner-${inst.instance}`);
          const whUrlEl = document.getElementById(`instWhUrl-${inst.instance}`);
          const whAuthEl = document.getElementById(`instWhAuth-${inst.instance}`);

          if (badge) {
            if (inst.state === 'open') {
              badge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300';
              badge.textContent = 'CONNECTED (OPEN)';
            } else if (inst.state === 'connecting') {
              badge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300';
              badge.textContent = 'CONNECTING...';
            } else {
              badge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300';
              badge.textContent = `DISCONNECTED (${inst.state.toUpperCase()})`;
            }
          }

          if (ownerEl) {
            if (inst.owner) {
              const clean = String(inst.owner).replace(/\D/g, '');
              ownerEl.textContent = clean ? `Phone: +${clean}` : `Phone: ${inst.owner}`;
            } else if (inst.state === 'open') {
              ownerEl.textContent = 'Phone: Connected (Active)';
            } else {
              ownerEl.textContent = 'Phone: Not Connected';
            }
          }

          if (whUrlEl) {
            const whUrl = inst.webhook?.url || 'No Webhook';
            const isMatch = inst.webhook?.isTargetUrl;
            whUrlEl.textContent = whUrl.replace('https://', '');
            whUrlEl.title = whUrl;
            whUrlEl.className = isMatch ? 'font-mono text-emerald-700 font-bold truncate max-w-[150px]' : 'font-mono text-amber-600 font-bold truncate max-w-[150px]';
          }

          if (whAuthEl) {
            const hasAuth = inst.webhook?.hasHeaders;
            whAuthEl.textContent = hasAuth ? '✓ Verified' : '⚠️ Missing Headers';
            whAuthEl.className = hasAuth ? 'font-bold text-emerald-700' : 'font-bold text-rose-600';
          }
        });

        // 2. Render Log Table
        renderWhatsAppLogsTable();

      } catch (err) {
        console.error('Failed to load WhatsApp diagnostics:', err);
        const tbody = document.getElementById('waDiagnosticLogTableBody');
        if (tbody) {
          tbody.innerHTML = `<tr><td colspan="6" class="py-6 text-center text-rose-500 font-semibold">⚠️ ${escapeHtml(err.message)}</td></tr>`;
        }
      }

      // Schedule background live polling if section is still active
      if (STATE.activeSection === 'whatsapp-logs') {
        clearTimeout(WA_DIAGNOSTICS_TIMER);
        WA_DIAGNOSTICS_TIMER = setTimeout(() => {
          if (STATE.activeSection === 'whatsapp-logs') {
            loadWhatsAppDiagnostics(true);
          }
        }, 12000);
      }
    }

    function renderWhatsAppLogsTable() {
      const tbody = document.getElementById('waDiagnosticLogTableBody');
      const countBadge = document.getElementById('waLogCountBadge');
      if (!tbody) return;

      const logs = STATE.whatsappLogs || [];
      const search = (document.getElementById('waLogSearchInput')?.value || '').toLowerCase().trim();
      const levelFilter = document.getElementById('waLogLevelFilter')?.value || 'ALL';

      let filtered = logs.filter(item => {
        if (levelFilter !== 'ALL' && item.level !== levelFilter) {
          return false;
        }
        if (search) {
          const hay = `${item.instance || ''} ${item.sender || ''} ${item.event || ''} ${item.message || ''} ${item.response || ''} ${item.error || ''} ${item.details || ''}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      });

      if (countBadge) {
        countBadge.textContent = `${filtered.length} of ${logs.length} events`;
      }

      if (!filtered.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="py-8 text-center text-slate-400 font-medium">No WhatsApp diagnostic logs matching criteria.</td></tr>';
        return;
      }

      tbody.innerHTML = filtered.map(item => {
        let statusBadge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">INFO</span>';
        if (item.level === 'SUCCESS') {
          statusBadge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">SUCCESS</span>';
        } else if (item.level === 'ERROR') {
          statusBadge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">ERROR</span>';
        } else if (item.level === 'WARN') {
          statusBadge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">WARN</span>';
        }

        const dateStr = item.timestamp ? new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-';

        return `
          <tr class="hover:bg-slate-50 transition border-b border-slate-100">
            <td class="py-2.5 px-3 text-slate-500 font-mono whitespace-nowrap text-[11px]">${dateStr}</td>
            <td class="py-2.5 px-3 font-mono font-bold text-slate-800 text-[11px]">${escapeHtml(item.instance || '')}</td>
            <td class="py-2.5 px-3 whitespace-nowrap">${statusBadge}</td>
            <td class="py-2.5 px-3 font-semibold text-slate-900 text-xs">${escapeHtml(item.sender || 'System')}</td>
            <td class="py-2.5 px-3 text-slate-700 text-xs max-w-xs break-words">${escapeHtml(item.message || '-')}</td>
            <td class="py-2.5 px-3 text-xs max-w-md break-words">
              ${item.error ? `<span class="text-rose-600 font-semibold block">${escapeHtml(item.error)}</span>` : ''}
              ${item.response ? `<span class="text-emerald-900 font-medium block bg-emerald-50/70 p-1.5 rounded border border-emerald-100 text-[11px]">${escapeHtml(item.response)}</span>` : ''}
              ${item.details ? `<span class="text-slate-500 text-[10px] block mt-0.5">${escapeHtml(item.details)}</span>` : ''}
              ${item.latencyMs ? `<span class="text-[9.5px] font-mono text-slate-400 block">Latency: ${item.latencyMs}ms</span>` : ''}
            </td>
          </tr>
        `;
      }).join('');
    }

    async function repairWhatsAppWebhooks() {
      const btn = document.getElementById('repairWebhooksBtn');
      if (btn) {
        btn.disabled = true;
        btn.classList.add('opacity-70');
        btn.innerHTML = '<span>Repairing Webhooks...</span>';
      }

      try {
        const res = await fetch('/api/admin/whatsapp-repair-webhooks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' }
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Webhook repair failed');
        }

        showToast('All WhatsApp webhooks repaired & synced successfully!', '');
        await loadWhatsAppDiagnostics(false);
      } catch (err) {
        showToast('Error repairing webhooks: ' + err.message, '');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.classList.remove('opacity-70');
          btn.innerHTML = `
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/></svg>
            <span>Auto-Repair &amp; Sync Webhooks</span>
          `;
        }
      }
    }


    /* ================================================= */
    /* ================================================= */
    /* DOCTORS, ADMINS & ROLE GENERATOR ENGINE           */
    /* ================================================= */
    function getClinicAdmins() {
      return STATE.admins || [];
    }

    function getClinicDoctors() {
      return STATE.doctors || [];
    }

    function getClinicRoles() {
      return STATE.roles || [];
    }

    function switchTeamTab(tab) {
      STATE.activeTeamTab = tab;
      ['doctors', 'admins', 'roles'].forEach(t => {
        const panel = document.getElementById('teamPanel-' + t);
        const btn = document.getElementById('teamTabBtn-' + t);
        if (panel) panel.classList.toggle('hidden', t !== tab);
        if (btn) {
          if (t === tab) {
            btn.className = "px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 text-white shadow-xs transition flex items-center gap-2";
          } else {
            btn.className = "px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition flex items-center gap-2";
          }
        }
      });
      renderTeamSection();
    }

    function toggleMemberPassword(cardKey) {
      STATE.revealedPasswords = STATE.revealedPasswords || {};
      STATE.revealedPasswords[cardKey] = !STATE.revealedPasswords[cardKey];
      renderTeamSection();
    }

    function copyToClipboard(text, label = 'Text') {
      if (!text) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => {
          showToast(`${label} copied to clipboard!`, '');
        }).catch(() => {
          fallbackCopyText(text, label);
        });
      } else {
        fallbackCopyText(text, label);
      }
    }

    function fallbackCopyText(text, label) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        showToast(`${label} copied to clipboard!`, '');
      } catch (e) {
        showToast(`Could not copy: ${text}`, '');
      }
      document.body.removeChild(ta);
    }

    async function loadClinicPAs() {
      try {
        const res = await fetch('/api/doctor/pas?doctor=ALL', { credentials: 'same-origin' });
        if (res.ok) {
          const data = await res.json();
          STATE.pas = data.pas || [];
        }
      } catch (e) {
        console.error('Failed to load PAs:', e);
      }
    }

    function closeDepartmentModal() {
      document.getElementById('departmentModal')?.classList.add('hidden');
    }

    function openDepartmentModal(deptId) {
      const idEl = document.getElementById('departmentModalId');
      const nameEl = document.getElementById('departmentModalName');
      const descEl = document.getElementById('departmentModalDesc');
      const titleEl = document.getElementById('departmentModalTitle');
      if (deptId) {
        const dept = (STATE.departments || []).find(d => d.id === deptId);
        if (idEl) idEl.value = deptId;
        if (nameEl) nameEl.value = dept ? dept.name : '';
        if (descEl) descEl.value = dept ? (dept.description || '') : '';
        if (titleEl) titleEl.textContent = 'Edit Department';
      } else {
        if (idEl) idEl.value = '';
        if (nameEl) nameEl.value = '';
        if (descEl) descEl.value = '';
        if (titleEl) titleEl.textContent = 'Add Department';
      }
      document.getElementById('departmentModal')?.classList.remove('hidden');
    }

    async function handleSaveDepartmentSubmit(e) {
      e.preventDefault();
      const id = (document.getElementById('departmentModalId')?.value || '').trim();
      const name = (document.getElementById('departmentModalName')?.value || '').trim();
      const description = (document.getElementById('departmentModalDesc')?.value || '').trim();
      if (!name) return;
      try {
        const url = id ? `/api/departments/${encodeURIComponent(id)}` : '/api/departments';
        const method = id ? 'PUT' : 'POST';
        const res = await fetch(url, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, description }),
          credentials: 'same-origin'
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to save department');
        if (Array.isArray(data.departments)) STATE.departments = data.departments;
        closeDepartmentModal();
        renderDepartmentsSection(true);
        populateDoctorDepartmentSelect();
        showToast('Saved', '✓');
      } catch (err) {
        showToast(err.message || 'Failed to save department', 'error');
      }
    }

    async function toggleDepartmentActive(deptId) {
      try {
        const res = await fetch(`/api/departments/${encodeURIComponent(deptId)}/toggle`, {
          method: 'PATCH',
          credentials: 'same-origin'
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to toggle department');
        if (Array.isArray(data.departments)) STATE.departments = data.departments;
        renderDepartmentsSection(true);
        populateDoctorDepartmentSelect();
        showToast(data.department?.is_active ? 'Department Activated' : 'Department Deactivated', '✓');
      } catch (err) {
        showToast(err.message || 'Failed to toggle department', 'error');
      }
    }

    async function deleteDepartment(deptId, deptName) {
      if (!confirm(`Delete department "${deptName}"?`)) return;
      try {
        const res = await fetch(`/api/departments/${encodeURIComponent(deptId)}`, {
          method: 'DELETE',
          credentials: 'same-origin'
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to delete department');
        if (Array.isArray(data.departments)) STATE.departments = data.departments;
        renderDepartmentsSection(true);
        populateDoctorDepartmentSelect();
        showToast('Deleted', '✓');
      } catch (err) {
        showToast(err.message || 'Failed to delete department', 'error');
      }
    }

    function setDepartmentFilter(filter) {
      STATE.departmentFilter = filter === 'deactive' ? 'deactive' : 'active';
      const activeBtn = document.getElementById('deptFilterActiveBtn');
      const deactiveBtn = document.getElementById('deptFilterDeactiveBtn');
      if (activeBtn) {
        activeBtn.style.backgroundColor = STATE.departmentFilter === 'active' ? '#0d9488' : '#f1f5f9';
        activeBtn.style.color = STATE.departmentFilter === 'active' ? '#ffffff' : '#475569';
      }
      if (deactiveBtn) {
        deactiveBtn.style.backgroundColor = STATE.departmentFilter === 'deactive' ? '#0d9488' : '#f1f5f9';
        deactiveBtn.style.color = STATE.departmentFilter === 'deactive' ? '#ffffff' : '#475569';
      }
      renderDepartmentsSection();
    }

    async function renderDepartmentsSection(skipFetch = false) {
      const container = document.getElementById('departmentsListContainer');
      if (!container) return;
      if (!skipFetch) {
        await loadClinicDepartments();
      }
      const allDepts = STATE.departments || [];
      const currentFilter = STATE.departmentFilter || 'active';
      const depts = allDepts.filter(d => currentFilter === 'deactive' ? d.is_active === false : d.is_active !== false);
      const countBadge = document.getElementById('departmentsCountBadge');
      if (countBadge) countBadge.textContent = String(depts.length);
      if (!depts.length) {
        container.innerHTML = `<div class="col-span-full py-10 text-center text-slate-400 text-xs bg-white rounded-2xl border border-slate-200">No ${currentFilter} departments found.</div>`;
        return;
      }
      container.innerHTML = depts.map(d => {
        const safeId = escapeHtml(d.id);
        const safeName = escapeHtml(d.name);
        const safeDesc = escapeHtml(d.description || 'Specialized clinical care.');
        const initial = escapeHtml((d.name || 'D').charAt(0).toUpperCase());
        const isActive = d.is_active !== false;
        const toggleLabel = isActive ? 'Active' : 'Deactive';
        const toggleStyle = isActive
          ? 'background-color:#dcfce7;color:#166534;border:1px solid #86efac;'
          : 'background-color:#f1f5f9;color:#475569;border:1px solid #cbd5e1;';
        return `
          <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between gap-4">
            <div class="flex items-start gap-3">
              <div class="w-10 h-10 rounded-full bg-teal-50 text-teal-700 font-bold text-sm flex items-center justify-center shrink-0">${initial}</div>
              <div class="min-w-0 flex-1">
                <div class="flex items-center justify-between gap-2">
                  <h3 class="font-bold text-slate-900 text-sm truncate">${safeName}</h3>
                  <span class="px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200 text-[10px] font-bold shrink-0">Dept</span>
                </div>
                <p class="text-xs text-slate-500 mt-1.5 leading-relaxed line-clamp-3">${safeDesc}</p>
              </div>
            </div>
            <div class="flex items-center gap-2 pt-3 border-t border-slate-100">
              <button type="button" data-onclick="toggleDepartmentActive('${safeId}')" style="${toggleStyle}" class="px-3 py-1.5 rounded-xl font-semibold text-xs transition inline-flex items-center gap-1">${toggleLabel}</button>
              <button type="button" data-onclick="openDepartmentModal('${safeId}')" class="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-semibold text-xs transition inline-flex items-center gap-1">Edit</button>
              <button type="button" data-onclick="deleteDepartment('${safeId}', '${safeName.replace(/'/g, "\\'")}')" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold text-xs transition inline-flex items-center gap-1">Delete</button>
            </div>
          </div>
        `;
      }).join('');
    }

    function openAddAdminModal() {
      document.getElementById('newAdminName').value = '';
      document.getElementById('newAdminPhone').value = '';
      document.getElementById('addAdminModal')?.classList.remove('hidden');
    }
    function closeAddAdminModal() {
      document.getElementById('addAdminModal')?.classList.add('hidden');
    }

    async function loadClinicDepartments() {
      try {
        const res = await fetch(`/api/departments?_=${Date.now()}`, { credentials: 'same-origin', cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.departments)) {
            STATE.departments = data.departments;
          }
        }
      } catch (e) {}
      return STATE.departments || [];
    }

    function populateDoctorDepartmentSelect() {
      const sel = document.getElementById('newDoctorDepartment');
      if (!sel) return;
      const depts = STATE.departments || [];
      sel.innerHTML = '<option value="">-- Select Department --</option>' +
        depts.map(d => `<option value="${escapeHtml(d.name)}" data-dept-id="${escapeHtml(d.id)}">${escapeHtml(d.name)}</option>`).join('');
    }

    async function openAddDoctorModal(doctorId) {
      if (!STATE.departments || !STATE.departments.length) {
        await loadClinicDepartments();
      }
      populateDoctorDepartmentSelect();
      const idEl = document.getElementById('newDoctorId');
      const titleEl = document.getElementById('addDoctorModalTitle');
      const btnEl = document.getElementById('addDoctorSubmitBtn');
      const doc = doctorId ? (getClinicDoctors().find(d => String(d.id || d.name) === String(doctorId)) || null) : null;
      if (doc) {
        if (idEl) idEl.value = doc.id || doc.name || '';
        if (titleEl) titleEl.textContent = 'Edit Consultant Doctor';
        if (btnEl) btnEl.textContent = 'Save Changes';
        document.getElementById('newDoctorName').value = doc.name || '';
        document.getElementById('newDoctorPhone').value = doc.phone || doc.whatsappPhone || '';
        const deptEl = document.getElementById('newDoctorDepartment');
        if (deptEl) deptEl.value = doc.department || doc.specialty || '';
        if (document.getElementById('newDoctorQualifications')) document.getElementById('newDoctorQualifications').value = doc.qualifications || '';
        if (document.getElementById('newDoctorHospital')) document.getElementById('newDoctorHospital').value = doc.hospital || '';
        if (document.getElementById('newDoctorTimings') && doc.timings) document.getElementById('newDoctorTimings').value = doc.timings;
        if (document.getElementById('newDoctorFee')) document.getElementById('newDoctorFee').value = doc.fee || 3000;
        if (document.getElementById('newDoctorUsername')) document.getElementById('newDoctorUsername').value = doc.username || '';
        if (document.getElementById('newDoctorPassword')) document.getElementById('newDoctorPassword').value = '';
        if (document.getElementById('newDoctorAbout')) document.getElementById('newDoctorAbout').value = doc.about || '';
      } else {
        if (idEl) idEl.value = '';
        if (titleEl) titleEl.textContent = 'Add Consultant Doctor';
        if (btnEl) btnEl.textContent = 'Add Doctor';
        document.getElementById('newDoctorName').value = '';
        document.getElementById('newDoctorPhone').value = '';
        if (document.getElementById('newDoctorUsername')) document.getElementById('newDoctorUsername').value = '';
        if (document.getElementById('newDoctorPassword')) document.getElementById('newDoctorPassword').value = '';
        if (document.getElementById('newDoctorAbout')) document.getElementById('newDoctorAbout').value = '';
      }
      document.getElementById('addDoctorModal')?.classList.remove('hidden');
    }
    function closeAddDoctorModal() {
      document.getElementById('addDoctorModal')?.classList.add('hidden');
    }

    function openAddPAModal() {
      document.getElementById('paModalTitle').textContent = 'Add Personal Assistant';
      document.getElementById('paModalId').value = '';
      document.getElementById('paModalName').value = '';
      document.getElementById('paModalUsername').value = '';
      document.getElementById('paModalUsername').disabled = false;
      document.getElementById('paModalPhone').value = '';
      document.getElementById('paModalPassword').value = '';
      document.getElementById('paModalPassword').required = true;
      document.getElementById('paModalPasswordWrap')?.classList.remove('hidden');
      document.getElementById('paModalPasswordLabel').textContent = 'Login Password *';

      // Set default delegated permissions
      if (document.getElementById('paPermOverview')) document.getElementById('paPermOverview').checked = true;
      if (document.getElementById('paPermAppointments')) document.getElementById('paPermAppointments').checked = true;
      if (document.getElementById('paPermPatients')) document.getElementById('paPermPatients').checked = true;
      if (document.getElementById('paPermBook')) document.getElementById('paPermBook').checked = true;
      if (document.getElementById('paPermReschedule')) document.getElementById('paPermReschedule').checked = true;
      if (document.getElementById('paPermBlock')) document.getElementById('paPermBlock').checked = false;
      
      const docSel = document.getElementById('paModalDoctor');
      if (docSel) {
        const docs = getClinicDoctors();
        const curDoc = STATE.role === 'doctor' ? (STATE.currentUser?.name || STATE.userName || 'Prof. Dr. Saqib Bajwa') : (docs[0]?.name || '');
        docSel.innerHTML = docs.map(d => `<option value="${escapeHtml(d.name)}" ${d.name === curDoc ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('');
        if (STATE.role === 'doctor') {
          docSel.disabled = true;
          docSel.value = curDoc;
        } else {
          docSel.disabled = false;
        }
      }
      document.getElementById('paModal')?.classList.remove('hidden');
    }

    function openEditPAModal(paId) {
      const pa = (STATE.pas || []).find(p => p.id === paId || p.accountKey === paId || p.username === paId);
      if (!pa) return;

      document.getElementById('paModalTitle').textContent = 'Edit Personal Assistant';
      document.getElementById('paModalId').value = pa.id || paId;
      document.getElementById('paModalName').value = pa.name || '';
      document.getElementById('paModalUsername').value = pa.username || '';
      document.getElementById('paModalUsername').disabled = true;
      document.getElementById('paModalPhone').value = pa.phone || '';
      document.getElementById('paModalPassword').value = '';
      document.getElementById('paModalPassword').required = false;
      document.getElementById('paModalPasswordLabel').textContent = 'Change Password (Optional)';

      // Permissions checkboxes
      const perms = pa.permissions || { overview: true, appointments: true, patients: true, canBook: true, canReschedule: true, canBlock: false };
      if (document.getElementById('paPermOverview')) document.getElementById('paPermOverview').checked = perms.overview !== false;
      if (document.getElementById('paPermAppointments')) document.getElementById('paPermAppointments').checked = perms.appointments !== false;
      if (document.getElementById('paPermPatients')) document.getElementById('paPermPatients').checked = perms.patients !== false;
      if (document.getElementById('paPermBook')) document.getElementById('paPermBook').checked = perms.canBook !== false;
      if (document.getElementById('paPermReschedule')) document.getElementById('paPermReschedule').checked = perms.canReschedule !== false;
      if (document.getElementById('paPermBlock')) document.getElementById('paPermBlock').checked = Boolean(perms.canBlock);
      
      const docSel = document.getElementById('paModalDoctor');
      if (docSel) {
        const docs = getClinicDoctors();
        docSel.innerHTML = docs.map(d => `<option value="${escapeHtml(d.name)}" ${d.name === (pa.doctorName || pa.assignedDoctor) ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('');
        if (STATE.role === 'doctor') {
          docSel.disabled = true;
        } else {
          docSel.disabled = false;
        }
      }
      document.getElementById('paModal')?.classList.remove('hidden');
    }

    function closePAModal() {
      document.getElementById('paModal')?.classList.add('hidden');
    }
    window.closeEditPAModal = closePAModal;

    async function handleSavePASubmit(e) {
      e.preventDefault();
      const id = document.getElementById('paModalId').value;
      const name = document.getElementById('paModalName').value.trim();
      const username = document.getElementById('paModalUsername').value.trim();
      const phone = document.getElementById('paModalPhone').value.trim();
      const password = document.getElementById('paModalPassword').value.trim();
      const pwdErrEl = document.getElementById('paModalPasswordError');
      const pwdInputEl = document.getElementById('paModalPassword');
      if (password && password.length < 8) {
        if (pwdErrEl) pwdErrEl.classList.remove('hidden');
        if (pwdInputEl) pwdInputEl.classList.add('border-rose-500', 'ring-2', 'ring-rose-500/30');
        showToast('Password must be at least 8 characters long', 'error');
        return;
      }
      if (pwdErrEl) pwdErrEl.classList.add('hidden');
      if (pwdInputEl) pwdInputEl.classList.remove('border-rose-500', 'ring-2', 'ring-rose-500/30');
      const doctorName = STATE.role === 'doctor'
        ? (STATE.currentUser?.name || STATE.userName || 'Prof. Dr. Saqib Bajwa')
        : (document.getElementById('paModalDoctor')?.value || STATE.currentUser?.name || '');

      const permissions = {
        overview: document.getElementById('paPermOverview')?.checked ?? true,
        appointments: document.getElementById('paPermAppointments')?.checked ?? true,
        patients: document.getElementById('paPermPatients')?.checked ?? true,
        canBook: document.getElementById('paPermBook')?.checked ?? true,
        canReschedule: document.getElementById('paPermReschedule')?.checked ?? true,
        canBlock: document.getElementById('paPermBlock')?.checked ?? false
      };

      try {
        if (id) {
          const payload = { name, phone, doctorName, permissions };
          if (password) payload.password = password;
          const res = await fetch(`/api/doctor/pas/${encodeURIComponent(id)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            credentials: 'same-origin'
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to update PA');
          closePAModal();
          showToast('Saved', '✓');
        } else {
          if (!password) {
            showToast('Password is required for new account', 'error');
            return;
          }
          const res = await fetch('/api/doctor/pas', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, username, phone, password, doctorName, permissions }),
            credentials: 'same-origin'
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to create PA');
          closePAModal();
          showToast('Saved', '✓');
        }
        await loadClinicPAs();
        renderTeamSection();
        renderDoctorPaSettings();
        if (['superadmin', 'admin'].includes(STATE.role)) {
          refreshAuditLogs();
        }
      } catch (err) {
        showToast(err.message, 'error');
      }
    }

    function renderDoctorPaSettings() {
      const container = document.getElementById('doctorPaListContainer');
      const badge = document.getElementById('docPaCountBadge');
      if (!container) return;

      const isDoctor = STATE.role === 'doctor';
      const targetDoctor = isDoctor ? (STATE.currentUser?.name || STATE.userName) : null;

      if (!STATE.pas) {
        loadClinicPAs().then(() => renderDoctorPaSettings());
      }
      const pas = (STATE.pas || []).filter(p => !targetDoctor || doctorMatches(p.doctorName || p.assignedDoctor, targetDoctor));

      const activeCount = pas.filter(p => p.active !== false && p.status !== 'inactive').length;
      if (badge) {
        badge.textContent = `${activeCount} Active`;
      }
      const teamSectionHeaderBadge = document.getElementById('teamSectionHeaderBadge');
      if (isDoctor && teamSectionHeaderBadge) {
        teamSectionHeaderBadge.textContent = `${activeCount} Active`;
      }

      if (!pas.length) {
        container.innerHTML = `
          <div class="p-6 rounded-2xl border border-dashed border-slate-300 text-center bg-slate-50/60 space-y-2">
            <div class="w-10 h-10 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto text-base font-bold">PA</div>
            <p class="text-xs font-semibold text-slate-700">No Personal Assistants assigned yet</p>
            <p class="text-[11px] text-slate-500 max-w-sm mx-auto">Create a Personal Assistant account to delegate your Schedule, Appointments, and Patients tabs with custom permissions.</p>
            <button type="button" data-onclick="openAddPAModal()" class="mt-1 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-1.5">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
              <span>Add Your First PA</span>
            </button>
          </div>
        `;
        return;
      }

      container.innerHTML = pas.map(pa => {
        const paId = pa.id || pa.accountKey || pa.username;
        const isActive = pa.active !== false && pa.status !== 'inactive';
        const perms = pa.permissions || { overview: true, appointments: true, patients: true, canBook: true, canReschedule: true, canBlock: false };

        return `
          <div class="p-4 rounded-2xl border border-slate-200/90 bg-white hover:border-emerald-300 transition shadow-2xs space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2.5">
              <div class="flex items-center gap-3">
                <div class="w-10 h-10 rounded-xl ${isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'} flex items-center justify-center font-bold text-xs uppercase shadow-2xs">
                  ${escapeHtml((pa.name || 'PA').substring(0, 2))}
                </div>
                <div>
                  <div class="flex items-center gap-2">
                    <h5 class="text-sm font-bold text-slate-900">${escapeHtml(pa.name)}</h5>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${isActive ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-slate-100 text-slate-600 border border-slate-200'}">
                      ${isActive ? 'Active' : 'Inactive'}
                    </span>
                  </div>
                  <div class="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mt-0.5 font-medium">
                    <span class="font-mono text-slate-700">@${escapeHtml(pa.username || paId)}</span>
                    ${pa.phone ? `<span>&bull;</span> <span>${escapeHtml(pa.phone)}</span>` : ''}
                    <span>&bull;</span>
                    <span class="text-slate-600">Assigned: ${escapeHtml(pa.doctorName || targetDoctor || 'Doctor')}</span>
                  </div>
                </div>
              </div>

              <!-- Actions for PA -->
              <div class="flex flex-wrap items-center gap-1.5">
                <button type="button" data-onclick="openEditPAModal('${escapeHtml(paId)}')" class="min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-semibold transition cursor-pointer flex items-center gap-1" title="Edit Name, Phone & Permissions">
                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
                  <span>Edit &amp; Access</span>
                </button>
                <button type="button" data-onclick="openChangePAPasswordModal('${escapeHtml(paId)}', '${escapeHtml(pa.name)}')" class="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition cursor-pointer flex items-center gap-1" title="Change Password">
                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/></svg>
                  <span>Password</span>
                </button>
                <button type="button" data-onclick="togglePAStatus('${escapeHtml(paId)}')" class="min-h-[38px] px-3 py-1.5 rounded-lg ${isActive ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200' : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200'} text-xs font-semibold transition cursor-pointer" title="Toggle Active / Inactive">
                  ${isActive ? 'Deactivate' : 'Activate'}
                </button>
                <button type="button" data-onclick="deletePA('${escapeHtml(paId)}', '${escapeHtml(pa.name)}')" class="min-h-[38px] px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold transition cursor-pointer" title="Delete PA">
                  Delete
                </button>
              </div>
            </div>

            <!-- Privileges chips -->
            <div class="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5 text-[10px]">
              <span class="text-slate-400 font-semibold mr-1">Granted Privileges:</span>
              <span class="px-2 py-0.5 rounded ${perms.overview !== false ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold' : 'bg-slate-100 text-slate-400 line-through'}">Overview</span>
              <span class="px-2 py-0.5 rounded ${perms.appointments !== false ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold' : 'bg-slate-100 text-slate-400 line-through'}">Appointments</span>
              <span class="px-2 py-0.5 rounded ${perms.patients !== false ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold' : 'bg-slate-100 text-slate-400 line-through'}">Patients</span>
              <span class="px-2 py-0.5 rounded ${perms.canBook !== false ? 'bg-blue-50 text-blue-700 border border-blue-200 font-bold' : 'bg-slate-100 text-slate-400 line-through'}">Book</span>
              <span class="px-2 py-0.5 rounded ${perms.canReschedule !== false ? 'bg-blue-50 text-blue-700 border border-blue-200 font-bold' : 'bg-slate-100 text-slate-400 line-through'}">Reschedule</span>
              <span class="px-2 py-0.5 rounded ${perms.canBlock ? 'bg-amber-50 text-amber-700 border border-amber-200 font-bold' : 'bg-slate-100 text-slate-400 line-through'}">Leave / Off-Days</span>
            </div>
          </div>
        `;
      }).join('');
    }

    function openChangePAPasswordModal(paId, paName) {
      document.getElementById('paPasswordModalId').value = paId;
      document.getElementById('paPasswordModalName').textContent = paName || 'Personal Assistant';
      document.getElementById('paNewPasswordInput').value = '';
      document.getElementById('paPasswordModal')?.classList.remove('hidden');
    }

    function closeChangePAPasswordModal() {
      document.getElementById('paPasswordModal')?.classList.add('hidden');
    }

    async function handleSavePAPassword(e) {
      e.preventDefault();
      const id = document.getElementById('paPasswordModalId').value;
      const password = document.getElementById('paNewPasswordInput').value.trim();
      if (!password || password.length < 4) {
        showToast('Password must be at least 4 characters', 'error');
        return;
      }

      try {
        const res = await fetch(`/api/doctor/pas/${encodeURIComponent(id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password }),
          credentials: 'same-origin'
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to update password');
        closeChangePAPasswordModal();
        showToast('Saved', '✓');
        await loadClinicPAs();
        renderTeamSection();
        renderDoctorPaSettings();
        if (['superadmin', 'admin'].includes(STATE.role)) refreshAuditLogs();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }

    async function togglePAActiveStatus(paId) {
      try {
        const res = await fetch(`/api/doctor/pas/${encodeURIComponent(paId)}/toggle`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin'
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to toggle PA status');
        showToast(data.active ? 'Personal Assistant activated' : 'Personal Assistant deactivated', 'success');
        await loadClinicPAs();
        renderTeamSection();
        renderDoctorPaSettings();
        if (['superadmin', 'admin'].includes(STATE.role)) refreshAuditLogs();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
    window.togglePAStatus = togglePAActiveStatus;

    async function deletePAMember(paId, paName) {
      const confirmed = await showConfirmActionModal({
        title: 'Delete Personal Assistant Account',
        subtitle: 'Account deletion',
        message: `Are you sure you want to permanently delete Personal Assistant account ${paName || paId}?`,
        warningNote: 'Deleted account cannot be recovered!',
        confirmLabel: 'Yes, Delete PA',
        tone: 'danger'
      });
      if (!confirmed) return;

      try {
        const res = await fetch(`/api/doctor/pas/${encodeURIComponent(paId)}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin'
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to delete PA');
        showToast(`Personal Assistant ${paName || ''} deleted`, 'success');
        await loadClinicPAs();
        renderTeamSection();
        renderDoctorPaSettings();
        if (['superadmin', 'admin'].includes(STATE.role)) refreshAuditLogs();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
    window.deletePA = deletePAMember;

    function renderTeamSection() {
      const isSuperAdmin = ['superadmin', 'admin'].includes(STATE.role);
      const isDoctorRole = STATE.role === 'doctor';

      if (!isSuperAdmin && !isDoctorRole) return;

      const doctorTeamPaView = document.getElementById('doctorTeamPaView');
      const adminTeamGrid = document.getElementById('adminTeamGrid');
      const teamSectionHeaderTitle = document.getElementById('teamSectionHeaderTitle');
      const teamSectionHeaderBadge = document.getElementById('teamSectionHeaderBadge');
      const teamSectionHeaderDesc = document.getElementById('teamSectionHeaderDesc');

      if (isDoctorRole) {
        if (doctorTeamPaView) doctorTeamPaView.classList.remove('hidden');
        if (adminTeamGrid) adminTeamGrid.classList.add('hidden');
        const docPaBtnTop = document.getElementById('doctorAddPaBtnTop');
        if (docPaBtnTop) docPaBtnTop.classList.remove('hidden');
        if (teamSectionHeaderTitle) teamSectionHeaderTitle.textContent = 'My Personal Assistant (PA)';
        if (teamSectionHeaderBadge) {
          teamSectionHeaderBadge.className = 'px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200';
          teamSectionHeaderBadge.textContent = 'Team & Assistant';
        }
        if (teamSectionHeaderDesc) teamSectionHeaderDesc.textContent = "Manage your Personal Assistant accounts and control their access to Today's Schedule, Appointments, and Patients.";
        renderDoctorPaSettings();
        return;
      }

      const docPaBtnTop = document.getElementById('doctorAddPaBtnTop');
      if (docPaBtnTop) docPaBtnTop.classList.add('hidden');

      if (doctorTeamPaView) doctorTeamPaView.classList.add('hidden');
      if (adminTeamGrid) adminTeamGrid.classList.remove('hidden');
      if (teamSectionHeaderTitle) teamSectionHeaderTitle.textContent = 'Team Directory';
      if (teamSectionHeaderBadge) {
        teamSectionHeaderBadge.className = 'px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-800';
        teamSectionHeaderBadge.textContent = 'Clinic Staff';
      }
      if (teamSectionHeaderDesc) teamSectionHeaderDesc.textContent = 'Manage Clinic Administrators, Consultant Specialists, and Personal Assistants (PAs).';

      const adminsContainer = document.getElementById('adminsListContainer');
      const doctorsContainer = document.getElementById('doctorsTeamContainer');
      const pasContainer = document.getElementById('pasListContainer');

      const docs = getClinicDoctors();
      const admins = getClinicAdmins();
      const pas = STATE.pas || [];

      // Update counters
      const docBadge = document.getElementById('teamDoctorsCountBadge');
      const admBadge = document.getElementById('teamAdminsCountBadge');
      const pasBadge = document.getElementById('teamPasCountBadge');
      if (docBadge) docBadge.textContent = docs.length;
      if (admBadge) admBadge.textContent = admins.length;
      if (pasBadge) pasBadge.textContent = pas.length;

      // Ensure PAs are fetched if empty
      if (!STATE.pas) {
        loadClinicPAs().then(() => renderTeamSection());
      }

      // 1. RENDER ADMINS CARDS (Column 1)
      if (adminsContainer) {
        if (!admins.length) {
          adminsContainer.innerHTML = '<div class="py-8 text-center text-slate-400 text-xs bg-white rounded-2xl border border-slate-200">No administrators configured.</div>';
        } else {
          adminsContainer.innerHTML = admins.map(adm => {
            const admId = adm.id || adm.name;
            const admSafeName = (adm.name || '').replace(/'/g, "\\'");
            const username = adm.username || ((adm.name || 'admin').toLowerCase().replace(/[^a-z0-9]/g, '_'));

            return `
              <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3 flex flex-col justify-between hover:shadow-md transition">
                <div class="space-y-2">
                  <div class="flex items-start justify-between gap-2">
                    <div class="flex items-center gap-2.5">
                      <div class="w-9 h-9 rounded-full bg-indigo-100 text-indigo-700 font-bold flex items-center justify-center text-xs shrink-0">
                        ${(adm.name || 'A').charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <h4 class="font-bold text-slate-900 text-sm">${escapeHtml(adm.name)}</h4>
                        <p class="text-xs text-indigo-600 font-semibold">${escapeHtml(adm.roleTitle || 'Administrator')}</p>
                      </div>
                    </div>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">Admin</span>
                  </div>

                  <div class="text-xs text-slate-500 space-y-1 pt-1">
                    <p class="flex items-center gap-1.5"><span class="text-slate-400">Username:</span> <span class="font-mono font-semibold text-slate-700">@${escapeHtml(username)}</span></p>
                    <p class="flex items-center gap-1.5"><span class="text-slate-400">Phone:</span> <span class="font-semibold text-slate-700">${escapeHtml(adm.phone || 'N/A')}</span></p>
                  </div>
                </div>

                ${isSuperAdmin ? `
                  <div class="pt-2 border-t border-slate-100 flex items-center justify-end gap-1.5 text-xs">
                    <button type="button" data-onclick="openEditMemberModal('admin', '${admId}')" class="max-w-fit shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold border border-blue-200 transition cursor-pointer" title="Edit Admin Profile">
                      <svg style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;" class="w-3.5 h-3.5 text-blue-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
                      <span>Edit</span>
                    </button>
                    <button type="button" data-onclick="duplicateMember('admin', '${admId}', '${admSafeName}')" class="max-w-fit shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-semibold border border-indigo-200 transition cursor-pointer" title="Duplicate Account">
                      <svg style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;" class="w-3.5 h-3.5 text-indigo-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2"/></svg>
                      <span>Duplicate</span>
                    </button>
                    <button type="button" data-onclick="removeTeamMember('admin', '${admId}', '${admSafeName}')" class="max-w-fit shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold border border-rose-200 transition cursor-pointer" title="Delete Administrator">
                      <svg style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;" class="w-3.5 h-3.5 text-rose-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                      <span>Delete</span>
                    </button>
                  </div>
                ` : ''}
              </div>
            `;
          }).join('');
        }
      }

      // 2. RENDER DOCTORS CARDS (Column 2)
      if (doctorsContainer) {
        if (!docs.length) {
          doctorsContainer.innerHTML = '<div class="py-8 text-center text-slate-400 text-xs bg-white rounded-2xl border border-slate-200">No doctors currently configured on roster.</div>';
        } else {
          doctorsContainer.innerHTML = docs.map(doc => {
            const safeDocNameStr = String(doc?.name || 'Doctor');
            const docId = doc?.id || safeDocNameStr;
            const docSafeName = safeDocNameStr.replace(/'/g, "\\'");
            const username = doc?.username || ('dr_' + safeDocNameStr.toLowerCase().replace(/[^a-z0-9]/g, ''));

            return `
              <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3 flex flex-col justify-between hover:shadow-md transition">
                <div class="space-y-2">
                  <div class="flex items-start justify-between gap-2">
                    <div class="flex items-center gap-2.5">
                      <div class="w-9 h-9 rounded-full bg-blue-100 text-blue-700 font-bold flex items-center justify-center text-xs shrink-0">
                        ${escapeHtml(safeDocNameStr.charAt(safeDocNameStr.indexOf(' ') + 1) || 'D')}
                      </div>
                      <div>
                        <h4 class="font-bold text-slate-900 text-sm">${escapeHtml(safeDocNameStr)}</h4>
                        <p class="text-xs text-blue-600 font-semibold">${escapeHtml(doc.specialty || 'Medical Specialist')}</p>
                      </div>
                    </div>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">Doctor</span>
                  </div>

                  <div class="text-xs text-slate-500 space-y-1 pt-1">
                    <p class="flex items-center gap-1.5"><span class="text-slate-400">Username:</span> <span class="font-mono font-semibold text-slate-700">@${escapeHtml(username)}</span></p>
                    <p class="flex items-center gap-1.5"><span class="text-slate-400">Phone:</span> <span class="font-semibold text-slate-700">${escapeHtml(doc.phone || '0321 042 0707')}</span></p>
                  </div>
                </div>

                ${isSuperAdmin ? `
                  <div class="pt-2 border-t border-slate-100 flex items-center justify-end gap-1.5 text-xs">
                    <button type="button" data-onclick="openAddDoctorModal('${docId}')" class="max-w-fit shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold border border-blue-200 transition cursor-pointer" title="Edit Doctor Profile">
                      <svg style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;" class="w-3.5 h-3.5 text-blue-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
                      <span>Edit</span>
                    </button>
                    <button type="button" data-onclick="duplicateMember('doctor', '${docId}', '${docSafeName}')" class="max-w-fit shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-semibold border border-indigo-200 transition cursor-pointer" title="Duplicate Account">
                      <svg style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;" class="w-3.5 h-3.5 text-indigo-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2"/></svg>
                      <span>Duplicate</span>
                    </button>
                    <button type="button" data-onclick="removeTeamMember('doctor', '${docId}', '${docSafeName}')" class="max-w-fit shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold border border-rose-200 transition cursor-pointer" title="Delete Doctor">
                      <svg style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;" class="w-3.5 h-3.5 text-rose-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                      <span>Delete</span>
                    </button>
                  </div>
                ` : ''}
              </div>
            `;
          }).join('');
        }
      }

      // 3. RENDER PERSONAL ASSISTANTS CARDS (Column 3)
      if (pasContainer) {
        if (!pas.length) {
          pasContainer.innerHTML = '<div class="py-8 text-center text-slate-400 text-xs bg-white rounded-2xl border border-slate-200">No personal assistants registered. Click "+ Add PA" to create an assistant account.</div>';
        } else {
          pasContainer.innerHTML = pas.map(pa => {
            const paId = pa.id || pa.accountKey;
            const paSafeName = (pa.name || '').replace(/'/g, "\\'");
            const isActive = pa.active !== false && pa.status !== 'inactive';
            const doctorAssigned = pa.doctorName || pa.assignedDoctor || 'All Doctors';

            return `
              <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3 flex flex-col justify-between hover:shadow-md transition">
                <div class="space-y-2">
                  <div class="flex items-start justify-between gap-2">
                    <div class="flex items-center gap-2.5">
                      <div class="w-9 h-9 rounded-full bg-emerald-100 text-emerald-700 font-bold flex items-center justify-center text-xs shrink-0">
                        ${(pa.name || 'P').charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <h4 class="font-bold text-slate-900 text-sm">${escapeHtml(pa.name)}</h4>
                        <p class="text-xs text-emerald-700 font-semibold flex items-center gap-1">
                          <span>PA to:</span>
                          <span class="font-bold underline underline-offset-1">${escapeHtml(doctorAssigned)}</span>
                        </p>
                      </div>
                    </div>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${isActive ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-slate-100 text-slate-600 border border-slate-300'}">
                      ${isActive ? 'Active' : 'Deactivated'}
                    </span>
                  </div>

                  <div class="text-xs text-slate-500 space-y-1 pt-1">
                    <p class="flex items-center gap-1.5"><span class="text-slate-400">Username:</span> <span class="font-mono font-semibold text-slate-700">@${escapeHtml(pa.username)}</span></p>
                    <p class="flex items-center gap-1.5"><span class="text-slate-400">Phone:</span> <span class="font-semibold text-slate-700">${escapeHtml(pa.phone || 'N/A')}</span></p>
                  </div>
                </div>

                <div class="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-end gap-1.5 text-xs">
                  <button type="button" data-onclick="togglePAActiveStatus('${paId}')" class="max-w-fit shrink-0 px-2.5 py-1 rounded-lg ${isActive ? 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200' : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200'} font-semibold transition cursor-pointer">
                    ${isActive ? 'Deactivate' : 'Activate'}
                  </button>
                  <button type="button" data-onclick="openChangePAPasswordModal('${paId}', '${paSafeName}')" class="max-w-fit shrink-0 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold border border-slate-200 transition cursor-pointer">
                    Password
                  </button>
                  <button type="button" data-onclick="openEditPAModal('${paId}')" class="max-w-fit shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold border border-blue-200 transition cursor-pointer" title="Edit PA Details">
                    <svg style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;" class="w-3.5 h-3.5 text-blue-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
                    <span>Edit</span>
                  </button>
                  <button type="button" data-onclick="deletePAMember('${paId}', '${paSafeName}')" class="max-w-fit shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold border border-rose-200 transition cursor-pointer" title="Delete PA">
                    <svg style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;" class="w-3.5 h-3.5 text-rose-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            `;
          }).join('');
        }
      }
    }

    async function handleAddTeamMember(e, type) {
      e.preventDefault();
      if (STATE.role !== 'superadmin' && STATE.role !== 'admin') {
        showToast('Only Administrators can add members', '');
        return;
      }

      try {
        if (type === 'admin') {
          const name = document.getElementById('newAdminName').value.trim();
          const phone = document.getElementById('newAdminPhone').value.trim();
          const res = await fetch('/api/team/admins', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, phone })
          });
          if (!res.ok) throw new Error('Failed to add admin');
          document.getElementById('addAdminForm').reset();
          closeAddAdminModal();
          await loadDashboardFromBackend();
          renderTeamSection();
          showToast('Saved', '✓');
        } else {
          const rawName = document.getElementById('newDoctorName').value.trim();
          const name = /^(prof\.?\s*)?dr\.?\s+/i.test(rawName) ? rawName : 'Dr. ' + rawName;
          const deptSel = document.getElementById('newDoctorDepartment');
          const department = (deptSel?.value || '').trim();
          const departmentId = deptSel?.selectedOptions?.[0]?.getAttribute('data-dept-id') || '';
          const specialty = department || 'Specialist Consultant';
          const phone = document.getElementById('newDoctorPhone').value.trim();
          const qualifications = (document.getElementById('newDoctorQualifications')?.value || '').trim();
          const hospital = (document.getElementById('newDoctorHospital')?.value || '').trim();
          const timings = (document.getElementById('newDoctorTimings')?.value || 'Mon–Sat 7:00 PM – 9:00 PM').trim();
          const fee = Number(document.getElementById('newDoctorFee')?.value || 3000) || 3000;
          const imgFileInput = document.getElementById('newDoctorImageFile');
          let cardImage = '';
          if (imgFileInput && imgFileInput.files && imgFileInput.files[0]) {
            const file = imgFileInput.files[0];
            const validTypes = ['image/png', 'image/jpeg'];
            const validExt = /\.(png|jpe?g)$/i.test(file.name || '');
            if (!validTypes.includes(file.type) && !validExt) {
              showToast('Only .png and .jpeg images are accepted', 'error');
              return;
            }
            cardImage = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result || ''));
              reader.onerror = () => reject(new Error('Failed to read image file'));
              reader.readAsDataURL(file);
            });
          }
          const brochureFileInput = document.getElementById('newDoctorBrochureFile');
          let posterImage = '';
          if (brochureFileInput && brochureFileInput.files && brochureFileInput.files[0]) {
            const bFile = brochureFileInput.files[0];
            const validTypes = ['image/png', 'image/jpeg'];
            const validExt = /\.(png|jpe?g)$/i.test(bFile.name || '');
            if (!validTypes.includes(bFile.type) && !validExt) {
              showToast('Only .png and .jpeg images are accepted for brochure', 'error');
              return;
            }
            posterImage = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result || ''));
              reader.onerror = () => reject(new Error('Failed to read brochure file'));
              reader.readAsDataURL(bFile);
            });
          }
          const about = (document.getElementById('newDoctorAbout')?.value || '').trim();
          const username = (document.getElementById('newDoctorUsername')?.value || '').trim();
          const password = (document.getElementById('newDoctorPassword')?.value || '').trim();
          if (password && password.length < 8) {
            showToast('Password must be at least 8 characters long', 'error');
            return;
          }
          const editDocId = (document.getElementById('newDoctorId')?.value || '').trim();
          const url = editDocId ? `/api/team/doctors/${encodeURIComponent(editDocId)}` : '/api/team/doctors';
          const method = editDocId ? 'PUT' : 'POST';
          const payload = { name, specialty, department, departmentId, phone, qualifications, hospital, timings, fee, about };
          if (cardImage) payload.cardImage = cardImage;
          if (posterImage) payload.posterImage = posterImage;
          if (username) payload.username = username;
          if (password) payload.password = password;
          const res = await fetch(url, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          if (!res.ok) throw new Error(editDocId ? 'Failed to update doctor' : 'Failed to add doctor');
          document.getElementById('addDoctorForm').reset();
          closeAddDoctorModal();
          await loadDashboardFromBackend();
          renderTeamSection();
          showToast('Saved', '✓');
        }
      } catch (err) {
        showToast('Database error: ' + err.message, '');
      }
    }

    async function removeTeamMember(type, id, memberName) {
      if (STATE.role !== 'superadmin' && STATE.role !== 'admin') {
        showToast('Only Administrators can remove members', '');
        return;
      }
      const label = type === 'admin' ? 'Admin' : 'Doctor';
      const targetName = memberName || label;
      const confirmed = await showConfirmActionModal({
        title: `Delete ${label} Account`,
        subtitle: `${label} account deletion`,
        message: `Are you sure you want to permanently delete and remove ${targetName}?`,
        warningNote: 'Deleted account cannot be recovered again! This will permanently revoke clinical dashboard credentials and remove their roster listing.',
        confirmLabel: `Yes, Delete ${label}`,
        tone: 'danger'
      });
      if (!confirmed) return;

      try {
        const endpoint = type === 'admin'
          ? `/api/team/admins/${encodeURIComponent(id)}?name=${encodeURIComponent(targetName)}`
          : `/api/team/doctors/${encodeURIComponent(id)}?name=${encodeURIComponent(targetName)}`;
        const res = await fetch(endpoint, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: targetName })
        });
        if (!res.ok) throw new Error('Delete failed');
        await loadDashboardFromBackend();
        renderTeamSection();
        renderApplicationsTable();
        showToast(`${targetName} permanently removed & synced`, '');
      } catch (err) {
        showToast('Error removing member: ' + (err.message || 'Unknown'), '');
      }
    }

    async function duplicateMember(type, memberId, memberName) {
      if (!['superadmin', 'admin', 'doctor'].includes(STATE.role)) return;
      try {
        const endpoint = type === 'admin'
          ? `/api/team/admins/${encodeURIComponent(memberId)}/duplicate`
          : `/api/team/doctors/${encodeURIComponent(memberId)}/duplicate`;
        const res = await fetch(endpoint, { method: 'POST' });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Duplication failed');
        await loadDashboardFromBackend();
        renderTeamSection();
        showToast(`Duplicated ${memberName || 'member'} account successfully!`, '');
      } catch (err) {
        showToast('Error duplicating member: ' + err.message, '');
      }
    }

    /* ================================================= */
    /* ROLE & SERVICES GENERATOR MODAL LOGIC             */
    /* ================================================= */
    const DEFAULT_CATALOG_FALLBACK = [
      {
        id: 'clinical_consultations',
        name: 'Clinical Consultations & Diagnostics',
        description: 'Outpatient consultations, clinical triage, and medical documentation.',
        subservices: [
          { id: 'service_general_consult', name: 'General Consultation (20 min)', description: 'Standard clinical consultation and triage' },
          { id: 'service_specialist_consult', name: 'Specialist Consultation & Assessment', description: 'Advanced consultant diagnostic reviews' },
          { id: 'service_followup', name: 'Follow-up Reviews (15 min)', description: 'Post-treatment evaluation and follow-up checks' },
          { id: 'service_prescriptions', name: 'Prescriptions & Clinical Notes', description: 'Write and issue patient EMR diagnoses and prescriptions' },
          { id: 'service_doctor_slots', name: 'Doctor Schedule & Slot Management', description: 'Configure working hours and consultation capacity' }
        ]
      },
      {
        id: 'aesthetic_procedures',
        name: 'Aesthetic & Dermatological Procedures',
        description: 'Specialized clinical dermatology, aesthetic therapies, and minor procedures.',
        subservices: [
          { id: 'service_skin_derm', name: 'Skin & Dermatology Assessment', description: 'Skin exams, acne, eczema, and derm clinical care' },
          { id: 'service_prp_therapy', name: 'PRP Therapy & Sessions (40 min)', description: 'Platelet-rich plasma facial and hair restoration sessions' },
          { id: 'service_laser_aesthetic', name: 'Laser & Aesthetic Procedures', description: 'Skin resurfacing, pigmentation, and aesthetic treatments' },
          { id: 'service_minor_procedures', name: 'Minor Surgical Procedures & Biopsies', description: 'Minor skin excisions, mole removals, and biopsies' }
        ]
      },
      {
        id: 'front_desk_scheduling',
        name: 'Front-Desk & Patient Scheduling',
        description: 'Patient booking, rescheduling, registration, and queue flow management.',
        subservices: [
          { id: 'service_booking', name: 'Appointment Booking (Standard & Custom Time)', description: 'Book consultations on schedule slots or custom hours' },
          { id: 'service_reschedule', name: 'Rescheduling & Cancellations', description: 'Modify dates, cancel slots, and process patient change requests' },
          { id: 'service_patient_emr', name: 'Patient Directory & EMR Registration', description: 'Create and update patient profiles and medical records' },
          { id: 'service_queue_token', name: 'Daily Queue Tokens & Check-In', description: 'Issue token numbers and mark patient arrival status' }
        ]
      },
      {
        id: 'communications_whatsapp',
        name: 'Communications & WhatsApp AI Desk',
        description: 'Direct patient messaging, WhatsApp live inbox, AI handoff, and notifications.',
        subservices: [
          { id: 'service_chat_inbox', name: 'Live WhatsApp Chats Inbox', description: 'Read and manually reply to patient WhatsApp conversations' },
          { id: 'service_chat_takeover', name: 'Human Takeover & AI Pause per Chat', description: 'Pause automated AI receptionist on specific patient chats' },
          { id: 'service_whatsapp_reminders', name: 'Direct WhatsApp Reminders & Receipts', description: 'Send one-click appointment reminders and digital receipts' },
          { id: 'service_bot_power', name: 'WhatsApp Bot Power Switch', description: 'Global toggle to turn AI Receptionist ON or OFF' },
          { id: 'service_qr_gateway', name: 'Evolution WhatsApp Gateway & QR Monitor', description: 'View connection state and pair WhatsApp numbers via QR code' }
        ]
      },
      {
        id: 'clinic_governance',
        name: 'Clinical Administration & Governance',
        description: 'Credential management, role generation, security logs, and clinic operational policy.',
        subservices: [
          { id: 'service_doc_applications', name: 'Doctor Onboarding Applications', description: 'Review, approve, or reject new doctor registration submissions' },
          { id: 'service_team_credentials', name: 'Team Credentials & Password Management', description: 'View, edit, and set passwords for doctors and admins' },
          { id: 'service_roles_generator', name: 'Role & Permissions Generator', description: 'Create, duplicate, edit, or delete service-based roles' },
          { id: 'service_blocked_days', name: 'Clinic Leave Days & Blocked Slots', description: 'Block off-days and emergency holiday closures' },
          { id: 'service_audit_logs', name: 'System Security Audit Trail', description: 'Review timestamped administrative action and security logs' }
        ]
      }
    ];

    function openRoleGeneratorModal(roleId = null) {
      if (!['superadmin', 'doctor'].includes(STATE.role)) return;
      const modal = document.getElementById('roleGeneratorModal');
      const titleEl = document.getElementById('roleModalTitle');
      const editIdEl = document.getElementById('roleEditId');
      const nameEl = document.getElementById('roleNameInput');
      const baseTypeEl = document.getElementById('roleBaseTypeInput');
      const descEl = document.getElementById('roleDescInput');

      let selectedServices = [];
      if (roleId) {
        const role = (STATE.roles || []).find(r => r.id === roleId);
        if (role) {
          titleEl.textContent = 'Edit Dynamic Role: ' + role.name;
          editIdEl.value = role.id;
          nameEl.value = role.name;
          baseTypeEl.value = role.baseType || 'doctor';
          descEl.value = role.description || '';
          selectedServices = Array.isArray(role.services) ? role.services : [];
        }
      } else {
        titleEl.textContent = 'Generate Dynamic Role';
        editIdEl.value = '';
        nameEl.value = '';
        baseTypeEl.value = 'doctor';
        descEl.value = '';
        selectedServices = ['service_general_consult', 'service_specialist_consult', 'service_followup', 'service_prescriptions'];
      }

      renderRoleServicesCheckboxes(selectedServices);
      modal.classList.remove('hidden');
    }

    function closeRoleGeneratorModal() {
      document.getElementById('roleGeneratorModal')?.classList.add('hidden');
      document.getElementById('roleGeneratorForm')?.reset();
    }

    function renderRoleServicesCheckboxes(selectedServiceIds = []) {
      const container = document.getElementById('roleServicesContainer');
      if (!container) return;
      const catalog = (Array.isArray(STATE.catalogServices) && STATE.catalogServices.length) ? STATE.catalogServices : DEFAULT_CATALOG_FALLBACK;
      const selectedSet = new Set(selectedServiceIds);

      container.innerHTML = catalog.map(cat => {
        const allChecked = cat.subservices.every(s => selectedSet.has(s.id));
        return `
          <div class="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
            <div class="flex items-center justify-between pb-2 border-b border-slate-100">
              <label class="flex items-center gap-2 cursor-pointer select-none">
                <input type="checkbox" id="mainCat_${cat.id}" data-onchange="toggleMainCategoryCheckbox('${cat.id}', this.checked)" ${allChecked ? 'checked' : ''} class="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300" />
                <span class="font-bold text-slate-900 text-xs">${cat.name}</span>
              </label>
              <span class="text-[10px] text-slate-400 font-medium">${cat.subservices.length} sub-services</span>
            </div>
            <p class="text-[11px] text-slate-500">${cat.description}</p>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 pl-4">
              ${cat.subservices.map(sub => `
                <label class="flex items-start gap-2 cursor-pointer select-none p-1.5 rounded-lg hover:bg-slate-50 transition">
                  <input type="checkbox" name="roleSubservice" data-cat="${cat.id}" value="${sub.id}" data-onchange="onSubserviceToggle('${cat.id}')" ${selectedSet.has(sub.id) ? 'checked' : ''} class="w-3.5 h-3.5 mt-0.5 rounded text-blue-600 focus:ring-blue-500 border-slate-300" />
                  <div>
                    <span class="font-semibold text-slate-800 text-[11px] block">${sub.name}</span>
                    <span class="text-[10px] text-slate-400 block">${sub.description}</span>
                  </div>
                </label>
              `).join('')}
            </div>
          </div>
        `;
      }).join('');

      updateRoleSelectedCountBadge();
    }

    function toggleMainCategoryCheckbox(catId, isChecked) {
      const subs = document.querySelectorAll(`input[name="roleSubservice"][data-cat="${catId}"]`);
      subs.forEach(s => { s.checked = isChecked; });
      updateRoleSelectedCountBadge();
    }

    function onSubserviceToggle(catId) {
      const subs = Array.from(document.querySelectorAll(`input[name="roleSubservice"][data-cat="${catId}"]`));
      const mainCat = document.getElementById('mainCat_' + catId);
      if (mainCat) {
        mainCat.checked = subs.length > 0 && subs.every(s => s.checked);
      }
      updateRoleSelectedCountBadge();
    }

    function selectAllRoleServices(select) {
      document.querySelectorAll('input[name="roleSubservice"]').forEach(cb => { cb.checked = select; });
      document.querySelectorAll('[id^="mainCat_"]').forEach(cb => { cb.checked = select; });
      updateRoleSelectedCountBadge();
    }

    function updateRoleSelectedCountBadge() {
      const checkedCount = document.querySelectorAll('input[name="roleSubservice"]:checked').length;
      const badge = document.getElementById('roleSelectedCountBadge');
      if (badge) badge.textContent = `${checkedCount} clinical services selected`;
    }

    async function handleSaveRoleSubmit(e) {
      e.preventDefault();
      if (!['superadmin', 'doctor'].includes(STATE.role)) return;

      const roleId = document.getElementById('roleEditId').value.trim();
      const name = document.getElementById('roleNameInput').value.trim();
      const baseType = document.getElementById('roleBaseTypeInput').value;
      const description = document.getElementById('roleDescInput').value.trim();
      const services = Array.from(document.querySelectorAll('input[name="roleSubservice"]:checked')).map(cb => cb.value);

      if (!name) {
        showToast('Role title is required', '');
        return;
      }

      try {
        const method = roleId ? 'PUT' : 'POST';
        const url = roleId ? `/api/admin/roles/${encodeURIComponent(roleId)}` : '/api/admin/roles';
        const res = await fetch(url, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, baseType, description, services })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save role');

        closeRoleGeneratorModal();
        await loadDashboardFromBackend();
        renderTeamSection();
        showToast(`Role "${name}" successfully saved with ${services.length} services!`, '');
      } catch (err) {
        showToast('Error saving role: ' + err.message, '');
      }
    }

    async function duplicateRole(roleId) {
      if (!['superadmin', 'doctor'].includes(STATE.role)) return;
      try {
        const res = await fetch(`/api/admin/roles/${encodeURIComponent(roleId)}/duplicate`, { method: 'POST' });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Duplication failed');
        await loadDashboardFromBackend();
        renderTeamSection();
        showToast('Role duplicated successfully!', '');
      } catch (err) {
        showToast('Error duplicating role: ' + err.message, '');
      }
    }

    async function deleteRole(roleId, roleName) {
      if (!['superadmin', 'doctor'].includes(STATE.role)) return;
      const confirmed = await showConfirmActionModal({
        title: 'Delete Dynamic Role',
        subtitle: 'Role removal confirmation',
        message: `Are you sure you want to permanently delete the role "${roleName}"?`,
        warningNote: 'Deleted role cannot be recovered again! Doctors or staff assigned to this role will revert to default permissions.',
        confirmLabel: 'Yes, Delete Role',
        tone: 'danger'
      });
      if (!confirmed) return;

      try {
        const res = await fetch(`/api/admin/roles/${encodeURIComponent(roleId)}`, { method: 'DELETE' });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Delete failed');
        await loadDashboardFromBackend();
        renderTeamSection();
        showToast(`Role "${roleName}" deleted`, '');
      } catch (err) {
        showToast('Error deleting role: ' + err.message, '');
      }
    }

    /* ================================================= */
    /* MEMBER CREDENTIALS & PROFILE EDIT MODAL           */
    /* ================================================= */
    function openEditMemberModal(type, memberId) {
      if (type === 'doctor') {
        return openAddDoctorModal(memberId);
      }
      if (!['superadmin', 'admin', 'doctor'].includes(STATE.role)) return;
      const modal = document.getElementById('editMemberModal');
      const typeEl = document.getElementById('editMemberType');
      const idEl = document.getElementById('editMemberId');
      const nameEl = document.getElementById('editMemberName');
      const specLabel = document.getElementById('editMemberSpecialtyLabel');
      const specEl = document.getElementById('editMemberSpecialty');
      const phoneEl = document.getElementById('editMemberPhone');
      const userEl = document.getElementById('editMemberUsername');
      const passEl = document.getElementById('editMemberPassword');
      const roleSel = document.getElementById('editMemberRoleSelect');

      typeEl.value = type;
      idEl.value = memberId;

      const roles = STATE.roles || [];
      roleSel.innerHTML = roles.map(r => `
        <option value="${r.id}">${r.name} (${r.baseType || 'all'} · ${r.services?.length || 0} services)</option>
      `).join('') + `<option value="">Custom Service Profile</option>`;

      if (type === 'doctor') {
        const doc = (STATE.doctors || []).find(d => String(d.id) === String(memberId) || d.name === memberId) || {};
        nameEl.value = doc.name || '';
        specLabel.textContent = 'Medical Specialty *';
        specEl.value = doc.specialty || 'General Specialist';
        phoneEl.value = doc.phone || doc.whatsappPhone || '';
        userEl.value = doc.username || ('dr_' + (doc.name || '').toLowerCase().replace(/[^a-z0-9]/g, ''));
        passEl.value = ''; passEl.placeholder = 'Leave blank to keep current password';
        if (doc.customRoleId) roleSel.value = doc.customRoleId;
      } else {
        const adm = (STATE.admins || []).find(a => String(a.id) === String(memberId) || a.name === memberId) || {};
        nameEl.value = adm.name || '';
        specLabel.textContent = 'Admin Title / Role *';
        specEl.value = adm.roleTitle || 'Clinical Operations Coordinator';
        phoneEl.value = adm.phone || '';
        userEl.value = adm.username || ((adm.name || 'admin').toLowerCase().replace(/[^a-z0-9]/g, '_'));
        passEl.value = ''; passEl.placeholder = 'Leave blank to keep current password';
        if (adm.customRoleId) roleSel.value = adm.customRoleId;
      }

      passEl.type = 'password';
      const eye = document.getElementById('editMemberPasswordEye');
      if (eye) eye.textContent = '';

      modal.classList.remove('hidden');
    }

    function closeEditMemberModal() {
      document.getElementById('editMemberModal')?.classList.add('hidden');
      document.getElementById('editMemberForm')?.reset();
    }

    function toggleEditMemberPasswordVisibility() {
      const passEl = document.getElementById('editMemberPassword');
      const eye = document.getElementById('editMemberPasswordEye');
      if (!passEl) return;
      if (passEl.type === 'password') {
        passEl.type = 'text';
        if (eye) eye.textContent = '';
      } else {
        passEl.type = 'password';
        if (eye) eye.textContent = '';
      }
    }

    function generateRandomPasswordForMember() {
      const passEl = document.getElementById('editMemberPassword');
      if (!passEl) return;
      const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789!#%*_@';
      const bytes = new Uint32Array(14);
      window.crypto.getRandomValues(bytes);
      let pwd = '';
      for (let i = 0; i < bytes.length; i++) {
        pwd += chars.charAt(bytes[i] % chars.length);
      }
      passEl.value = pwd;
      passEl.type = 'text';
      const eye = document.getElementById('editMemberPasswordEye');
      if (eye) eye.textContent = '';
      showToast('Generated strong 14-character password into field.', '');
    }

    async function handleSaveMemberSubmit(e) {
      e.preventDefault();
      if (!['superadmin', 'admin', 'doctor'].includes(STATE.role)) return;

      const type = document.getElementById('editMemberType').value;
      const memberId = document.getElementById('editMemberId').value;
      const name = document.getElementById('editMemberName').value.trim();
      const spec = document.getElementById('editMemberSpecialty').value.trim();
      const phone = document.getElementById('editMemberPhone').value.trim();
      const username = document.getElementById('editMemberUsername').value.trim();
      const password = document.getElementById('editMemberPassword').value.trim();
      const customRoleId = document.getElementById('editMemberRoleSelect').value;

      try {
        const endpoint = type === 'doctor'
          ? `/api/team/doctors/${encodeURIComponent(memberId)}`
          : `/api/team/admins/${encodeURIComponent(memberId)}`;
        const payload = {
          name,
          phone,
          username,
          password,
          customRoleId
        };
        if (type === 'doctor') {
          payload.specialty = spec;
        } else {
          payload.roleTitle = spec;
        }

        const res = await fetch(endpoint, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update member');

        closeEditMemberModal();
        await loadDashboardFromBackend();
        renderTeamSection();
        showToast('Saved', '✓');
      } catch (err) {
        showToast('Error saving member: ' + err.message, '');
      }
    }

    async function removeApplicationDoctor(appId, doctorName) {
      if (!['superadmin', 'admin', 'doctor'].includes(STATE.role)) return;
      const confirmed = await showConfirmActionModal({
        title: 'Remove Doctor from Roster',
        subtitle: 'Doctor roster deactivation',
        message: `Are you sure you want to remove ${doctorName} from active clinical roster?`,
        warningNote: 'Deleted account cannot be recovered again! This will revoke their dashboard login and update their application status to Removed.',
        confirmLabel: 'Yes, Remove Doctor',
        tone: 'danger'
      });
      if (!confirmed) return;
      try {
        const doc = (STATE.doctors || []).find(d => doctorMatches(d.name, doctorName));
        const targetId = (doc && doc.id) ? doc.id : doctorName;
        await fetch(`/api/team/doctors/${encodeURIComponent(targetId)}?name=${encodeURIComponent(doctorName)}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: doctorName })
        });
        await loadDashboardFromBackend();
        renderApplicationsTable();
        renderTeamSection();
        showToast(`${doctorName} removed from roster`, '');
      } catch (err) {
        showToast('Error removing doctor: ' + err.message, '');
      }
    }

    /* ================================================= */
    /* SUPER ADMIN CONTROLS (BOT POWER, QR, API KEYS)    */
    /* ================================================= */
    async function loadSuperAdminConfig() {
      if (!['superadmin', 'admin', 'doctor'].includes(STATE.role)) return;
      try {
        const res = await fetch('/api/admin/config');
        if (!res.ok) return;
        const data = await res.json();

        updateBotPowerBadge(Boolean(data.isAiPaused));

      } catch (e) {
        console.warn('Could not load config:', e);
      }
    }

    function updateBotPowerBadge(isPaused) {
      const badge = document.getElementById('saBotStatusBadge');
      if (!badge) return;
      if (isPaused) {
        badge.textContent = 'AI Receptionist OFF (Paused)';
        badge.className = 'px-3 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200';
      } else {
        badge.textContent = ' AI Receptionist ON (Active)';
        badge.className = 'px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200';
      }
    }

    async function setBotPower(paused) {
      if (!['superadmin', 'admin'].includes(STATE.role)) {
        showToast('Only Administrators can turn the AI bot on or off', '');
        return;
      }
      if (paused) {
        const confirmed = await showConfirmActionModal({
          title: 'Pause AI Receptionist?',
          subtitle: 'WhatsApp Bot Power Switch',
          message: 'Incoming WhatsApp messages will NOT receive automatic AI replies while paused.',
          warningNote: 'Patients will need to wait for manual human replies until you turn the bot back ON.',
          confirmLabel: 'Yes, Turn Bot OFF',
          tone: 'warning'
        });
        if (!confirmed) return;
      }
      try {
        const res = await fetch('/api/admin/bot-status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paused: Boolean(paused) })
        });
        const data = await res.json();
        if (res.ok && data.success) {
          updateBotPowerBadge(data.isAiPaused);
          showToast(data.isAiPaused ? 'WhatsApp AI Receptionist turned OFF' : 'WhatsApp AI Receptionist turned ON', data.isAiPaused ? '' : '');
        } else {
          showToast('Error updating bot status: ' + (data.error || 'Unknown'), '');
        }
      } catch (err) {
        showToast('Network error toggling bot status', '');
      }
    }

    async function refreshWaStatus() {
      if (!['superadmin', 'admin', 'doctor'].includes(STATE.role)) return;
      const badge = document.getElementById('saWaStateBadge');
      if (badge) badge.textContent = 'Checking...';
      try {
        const res = await fetch('/api/admin/whatsapp-status');
        const data = await res.json();
        if (!badge) return;
        if (data.state === 'open' || data.gateway?.includes('Evolution')) {
          badge.textContent = `Connected • ${data.instanceName || data.instance || 'consultants_clinic_ai'}`;
          badge.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200';
        } else if (data.state === 'connecting') {
          badge.textContent = `Waiting for Link`;
          badge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200';
        } else {
          badge.textContent = `Disconnected (${data.state || 'offline'})`;
          badge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200';
        }
      } catch (e) {
        if (badge) badge.textContent = 'Offline';
      }
    }

    async function testEvolutionWhatsApp() {
      const phone = prompt('Enter a phone number to receive a live Evolution API test ping (e.g. 03215058505):', '03215058505');
      if (!phone) return;
      showToast('Dispatching test ping through Evolution API (consultants_clinic_ai)...', '');
      try {
        const res = await fetch('/api/admin/test-whatsapp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone })
        });
        const data = await res.json();
        if (data.success) {
          showToast('✅ Test WhatsApp message delivered successfully via Evolution API!', '');
          refreshWaStatus();
        } else {
          showToast('❌ Test failed: ' + (data.error || 'Check Evolution API session'), '');
        }
      } catch (err) {
        showToast('Network error triggering Evolution WhatsApp test ping', '');
      }
    }

    async function generateWhatsAppQr(switchNumber = false, skipConfirm = false) {
      if (!['superadmin', 'admin'].includes(STATE.role)) {
        showToast('Only Administrators can change or generate the WhatsApp QR code', '');
        return;
      }
      if (switchNumber && !skipConfirm) {
        const confirmed = await showConfirmActionModal({
          title: 'Disconnect & Reset WhatsApp Number?',
          subtitle: 'WhatsApp session disconnect',
          message: 'This will log out the currently connected WhatsApp number and generate a fresh QR code.',
          warningNote: 'The AI will not reply to messages until a new number scans the QR code.',
          confirmLabel: 'Yes, Disconnect & Show QR',
          tone: 'warning'
        });
        if (!confirmed) return;
      }

      const box = document.getElementById('saQrDisplayBox');
      const imgWrap = document.getElementById('saQrImageWrapper');
      const img = document.getElementById('saQrImage');
      const title = document.getElementById('saQrTitle');
      const instructions = document.getElementById('saQrInstructions');
      const note = document.getElementById('saQrStatusNote');
      const forceBtn = document.getElementById('saForceNewQrBtn');

      if (box && title && note) {
        box.classList.remove('hidden');
        if (imgWrap) imgWrap.classList.add('hidden');
        if (forceBtn) forceBtn.classList.add('hidden');
        title.textContent = switchNumber ? 'Resetting WhatsApp Session...' : 'Fetching WhatsApp QR Code...';
        note.textContent = 'Please wait 3–6 seconds while Evolution API prepares a fresh QR code.';
      }
      showToast(switchNumber ? 'Disconnecting old number & generating new QR...' : 'Generating WhatsApp QR Code...', '');

      try {
        const res = await fetch('/api/admin/whatsapp-qr', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ switchNumber })
        });
        const data = await res.json();

        let qrSrc = '';
        if (data.base64) {
          qrSrc = data.base64.startsWith('data:') ? data.base64 : `data:image/png;base64,${data.base64}`;
        } else if (data.code) {
          qrSrc = (data.base64 ? (data.base64.startsWith('data:') ? data.base64 : `data:image/png;base64,${data.base64}`) : '');
        }

        if (res.ok && qrSrc) {
          img.src = qrSrc;
          if (imgWrap) imgWrap.classList.remove('hidden');
          if (title) title.textContent = 'Scan to Connect WhatsApp';
          if (instructions) instructions.classList.remove('hidden');
          if (forceBtn) forceBtn.classList.add('hidden');
          box.classList.remove('hidden');
          note.textContent = `Instance "${data.instance}" is ready to scan.`;
          refreshWaStatus();
          showToast('Live WhatsApp QR Code generated!', '');
        } else if (res.ok && data.state === 'open') {
          if (imgWrap) imgWrap.classList.add('hidden');
          if (title) title.textContent = `WhatsApp is Already Connected (${data.instance})`;
          if (instructions) instructions.classList.add('hidden');
          if (forceBtn) forceBtn.classList.remove('hidden');
          note.textContent = 'A WhatsApp number is currently linked and active. To switch numbers and show a new QR code, click the button below.';
          box.classList.remove('hidden');
          refreshWaStatus();
        } else {
          if (title) title.textContent = 'QR Code Unavailable';
          if (note) note.textContent = data.error || 'Check Evolution API connection.';
          showToast('Could not generate QR: ' + (data.error || 'Check Evolution API key/URL'), '');
        }
      } catch (err) {
        if (title) title.textContent = 'QR Request Failed';
        if (note) note.textContent = err.message || 'Network error fetching QR code.';
        showToast('Network error fetching QR code', '');
      }
    }

    /* Doctor Self-Profile Helpers */
    function populateDoctorOwnProfileForm() {
      const targetName = STATE.currentDoctor || (STATE.doctors[0] && STATE.doctors[0].name) || 'Consultant';
      const doc = (STATE.doctors || []).find(d => d.name && d.name.toLowerCase() === targetName.toLowerCase()) || {};
      if (document.getElementById('docProfileName')) document.getElementById('docProfileName').value = doc.name || targetName;
      if (document.getElementById('docProfileSpecialty')) document.getElementById('docProfileSpecialty').value = doc.specialty || '';
      if (document.getElementById('docProfileQualifications')) document.getElementById('docProfileQualifications').value = doc.qualifications || '';
      if (document.getElementById('docProfileTimings')) document.getElementById('docProfileTimings').value = doc.timings || '7:00 PM – 9:00 PM Daily';
      if (document.getElementById('docProfilePhone')) document.getElementById('docProfilePhone').value = doc.phone || '';
      if (document.getElementById('docProfileWhatsapp')) document.getElementById('docProfileWhatsapp').value = doc.whatsappPhone || doc.phone || '';
      if (document.getElementById('docProfileBio')) document.getElementById('docProfileBio').value = doc.about || '';
    }

    async function saveDoctorOwnProfile(e) {
      e.preventDefault();
      const payload = {
        currentName: STATE.currentDoctor,
        name: document.getElementById('docProfileName')?.value.trim() || '',
        specialty: document.getElementById('docProfileSpecialty')?.value.trim() || '',
        qualifications: document.getElementById('docProfileQualifications')?.value.trim() || '',
        timings: document.getElementById('docProfileTimings')?.value?.trim() || '',
        phone: document.getElementById('docProfilePhone')?.value.trim() || '',
        whatsappPhone: document.getElementById('docProfileWhatsapp')?.value.trim() || '',
        about: document.getElementById('docProfileBio')?.value.trim() || ''
      };
      try {
        const res = await fetch('/api/doctor/profile', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!res.ok) throw new Error('Profile save failed');
        const data = await res.json();
        if (data.doctor?.name) STATE.currentDoctor = data.doctor.name;
        await loadDashboardFromBackend();
        populateDoctorOwnProfileForm();
        markSettingsClean();
        showToast('Doctor profile, bio & timings updated on Website & AI!', '');
      } catch (err) {
        showToast('Error saving profile: ' + err.message, '');
      }
    }

    /* Settings Helpers */
    async function addAssistantFromSettings(e) {
      e.preventDefault();
      if (!['superadmin', 'doctor'].includes(STATE.role)) return;
      const name = document.getElementById('settingsNewAssistantName').value.trim();
      const phone = document.getElementById('settingsNewAssistantPhone').value.trim();
      if (!name) return;
      try {
        await fetch('/api/team/admins', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, phone, roleTitle: 'Personal Assistant' })
        });
        document.getElementById('assistantName').value = name;
        document.getElementById('assistantPhone').value = phone;
        document.getElementById('settingsAddAssistantForm').reset();
        document.getElementById('settingsAddAssistantForm').classList.add('hidden');
        await loadDashboardFromBackend();
        showToast(`Assistant ${name} added to Supabase!`, '');
      } catch (err) {
        showToast('Error adding assistant', '');
      }
    }

    async function addAppointmentType() {
      if (!['superadmin', 'doctor'].includes(STATE.role)) return;
      const name = document.getElementById('newAppointmentTypeName').value.trim();
      const dur = parseInt(document.getElementById('newAppointmentTypeDuration').value, 10) || 20;
      if (!name) return;

      const list = document.getElementById('appointmentTypesList');
      const span = document.createElement('span');
      span.className = "px-3 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 flex items-center gap-1.5";
      span.textContent = `${name} (${dur}m)`;
      list.appendChild(span);

      const modalSel = document.getElementById('modalAppointmentType');
      if (modalSel) {
        const opt = document.createElement('option');
        opt.value = name;
        opt.textContent = `${name} (${dur} min)`;
        modalSel.appendChild(opt);
      }

      document.getElementById('newAppointmentTypeName').value = '';
      const types = Array.from(list.querySelectorAll('span')).map(s => s.textContent.trim());
      STATE.clinicSettings = STATE.clinicSettings || {};
      STATE.clinicSettings.appointmentTypes = types;
      try {
        await fetch('/api/settings/preferences', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ appointmentTypes: types })
        });
      } catch (e) {}
      showToast(`Added & synced appointment type: ${name} (${dur}m)`, '');
    }

    function updateDefaultSlotLength(len) {
      STATE.slotLength = parseInt(len, 10);
      renderSlotsGrid();
      showToast(`Slot length set to ${len} minutes`, '');
    }

    /* Render 7-Day Interactive Clinic Hours in Settings with Manual Afternoon & Evening Controls */
    function renderSettingsClinicHours() {
      const container = document.getElementById('settingsClinicHoursContainer');
      if (!container) return;

      const targetHoursDoc = STATE.currentDoctor === 'ALL'
        ? ((STATE.doctors && STATE.doctors[0] && STATE.doctors[0].name) || 'Consultant')
        : STATE.currentDoctor;
      const docHours = getDoctorClinicHours(targetHoursDoc);
      const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

      container.innerHTML = days.map(day => {
        const config = docHours[day] || { isOpen: true, start: '07:00 PM', end: '09:00 PM', hasEvening: false, eveStart: '02:00 PM', eveEnd: '05:00 PM' };
        const [startH, startM, startAP] = splitTimeParts(config.start || '07:00 PM');
        const [endH, endM, endAP] = splitTimeParts(config.end || '09:00 PM');
        const [eveH1, eveM1, eveAP1] = splitTimeParts(config.eveStart || '02:00 PM');
        const [eveH2, eveM2, eveAP2] = splitTimeParts(config.eveEnd || '05:00 PM');

        return `
          <div class="p-3.5 rounded-xl border ${config.isOpen ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-60'} settings-day-row transition-all space-y-2.5" data-day="${day}">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <label class="flex items-center gap-2 cursor-pointer text-sm font-bold text-slate-800">
                <input type="checkbox" ${config.isOpen ? 'checked' : ''} data-onchange="toggleSettingsDayActive(this, '${day}')" class="w-4 h-4 text-blue-600 rounded settings-day-toggle" />
                <span>${day}</span>
                <span class="settings-day-pill text-[10px] font-bold px-2 py-0.5 rounded-full ${config.isOpen ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}">${config.isOpen ? 'Open' : 'Closed'}</span>
              </label>

              <div class="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700 settings-time-controls ${config.isOpen ? '' : 'hidden'}">
                <span class="text-[11px] text-slate-400 font-bold uppercase">Session 1:</span>
                <div class="flex items-center gap-1 bg-white px-2 py-1.5 rounded-lg border border-slate-200 shadow-2xs">
                  <select class="settings-hour-start bg-transparent outline-none font-bold">
                    ${renderHourOptions(startH)}
                  </select>
                  <span>:</span>
                  <select class="settings-min-start bg-transparent outline-none">
                    ${renderMinOptions(startM)}
                  </select>
                  <select class="settings-ampm-start bg-transparent outline-none font-semibold text-slate-500">
                    <option value="PM" ${startAP === 'PM' ? 'selected' : ''}>PM</option>
                    <option value="AM" ${startAP === 'AM' ? 'selected' : ''}>AM</option>
                  </select>
                </div>
                <span class="text-slate-400">&ndash;</span>
                <div class="flex items-center gap-1 bg-white px-2 py-1.5 rounded-lg border border-slate-200 shadow-2xs">
                  <select class="settings-hour-end bg-transparent outline-none font-bold">
                    ${renderHourOptions(endH)}
                  </select>
                  <span>:</span>
                  <select class="settings-min-end bg-transparent outline-none">
                    ${renderMinOptions(endM)}
                  </select>
                  <select class="settings-ampm-end bg-transparent outline-none font-semibold text-slate-500">
                    <option value="PM" ${endAP === 'PM' ? 'selected' : ''}>PM</option>
                    <option value="AM" ${endAP === 'AM' ? 'selected' : ''}>AM</option>
                  </select>
                </div>

                <button type="button" data-onclick="toggleSettingsSecondSession(this, '${day}')" class="eve-btn px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${config.hasEvening ? 'bg-indigo-100 text-indigo-700 border border-indigo-300' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">
                  ${config.hasEvening ? '✓ Afternoon/Session 2 Active' : '+ Add Afternoon Timing'}
                </button>
                <button type="button" data-onclick="copySettingsHoursToAll('${day}')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition">
                  Use for all days
                </button>
              </div>
            </div>

            <!-- Second Consultation Window (Manual Afternoon or Evening Timing) -->
            <div class="settings-second-session-row ${config.hasEvening && config.isOpen ? '' : 'hidden'} pl-6 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700">
              <span class="text-[11px] text-indigo-600 font-bold uppercase">Session 2 (Afternoon / Evening):</span>
              <div class="flex items-center gap-1 bg-indigo-50/50 px-2 py-1.5 rounded-lg border border-indigo-200 shadow-2xs">
                <select class="settings-eve-hour-start bg-transparent outline-none font-bold text-indigo-900">
                  ${renderHourOptions(eveH1)}
                </select>
                <span>:</span>
                <select class="settings-eve-min-start bg-transparent outline-none text-indigo-900">
                  ${renderMinOptions(eveM1)}
                </select>
                <select class="settings-eve-ampm-start bg-transparent outline-none font-semibold text-indigo-700">
                  <option value="PM" ${eveAP1 === 'PM' ? 'selected' : ''}>PM</option>
                  <option value="AM" ${eveAP1 === 'AM' ? 'selected' : ''}>AM</option>
                </select>
              </div>
              <span class="text-slate-400">&ndash;</span>
              <div class="flex items-center gap-1 bg-indigo-50/50 px-2 py-1.5 rounded-lg border border-indigo-200 shadow-2xs">
                <select class="settings-eve-hour-end bg-transparent outline-none font-bold text-indigo-900">
                  ${renderHourOptions(eveH2)}
                </select>
                <span>:</span>
                <select class="settings-eve-min-end bg-transparent outline-none text-indigo-900">
                  ${renderMinOptions(eveM2)}
                </select>
                <select class="settings-eve-ampm-end bg-transparent outline-none font-semibold text-indigo-700">
                  <option value="PM" ${eveAP2 === 'PM' ? 'selected' : ''}>PM</option>
                  <option value="AM" ${eveAP2 === 'AM' ? 'selected' : ''}>AM</option>
                </select>
              </div>
              <button type="button" data-onclick="removeSecondSession('${day}')" class="px-2 py-1 rounded bg-rose-50 text-rose-700 hover:bg-rose-100 text-[11px] font-bold border border-rose-200 transition">
                ✕ Remove
              </button>
            </div>
          </div>
        `;
      }).join('');
    }

    function toggleSettingsDayActive(checkbox, day) {
      const row = checkbox.closest('.settings-day-row');
      const controls = row.querySelector('.settings-time-controls');
      const secondRow = row.querySelector('.settings-second-session-row');
      const eveBtn = row.querySelector('.eve-btn');
      const hasEve = eveBtn ? eveBtn.textContent.includes('✓') : false;
      const pill = row.querySelector('.settings-day-pill');

      if (checkbox.checked) {
        row.classList.remove('opacity-60', 'bg-slate-50');
        row.classList.add('bg-white');
        if (controls) controls.classList.remove('hidden');
        if (secondRow && hasEve) secondRow.classList.remove('hidden');
        if (pill) {
          pill.className = "settings-day-pill text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800";
          pill.textContent = "Open";
        }
      } else {
        row.classList.add('opacity-60', 'bg-slate-50');
        row.classList.remove('bg-white');
        if (controls) controls.classList.add('hidden');
        if (secondRow) secondRow.classList.add('hidden');
        if (pill) {
          pill.className = "settings-day-pill text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700";
          pill.textContent = "Closed";
        }
      }
    }

    function toggleSettingsSecondSession(btn, day) {
      const row = btn.closest('.settings-day-row');
      const secondRow = row.querySelector('.settings-second-session-row');
      const isActive = btn.textContent.includes('✓');

      if (isActive) {
        btn.className = "eve-btn px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200";
        btn.textContent = "+ Add Afternoon Timing";
        if (secondRow) secondRow.classList.add('hidden');
      } else {
        btn.className = "eve-btn px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-100 text-indigo-700 border border-indigo-300";
        btn.textContent = "✓ Afternoon/Session 2 Active";
        if (secondRow) secondRow.classList.remove('hidden');
      }
    }

    function removeSecondSession(day) {
      const row = document.querySelector(`.settings-day-row[data-day="${day}"]`);
      if (!row) return;
      const btn = row.querySelector('.eve-btn');
      const secondRow = row.querySelector('.settings-second-session-row');
      if (btn) {
        btn.className = "eve-btn px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200";
        btn.textContent = "+ Add Afternoon Timing";
      }
      if (secondRow) secondRow.classList.add('hidden');
    }

    function copySettingsHoursToAll(sourceDay) {
      const sourceRow = document.querySelector(`.settings-day-row[data-day="${sourceDay}"]`);
      if (!sourceRow) return;

      const hStart = sourceRow.querySelector('.settings-hour-start')?.value || '07';
      const mStart = sourceRow.querySelector('.settings-min-start')?.value || '00';
      const apStart = sourceRow.querySelector('.settings-ampm-start')?.value || 'PM';
      const hEnd = sourceRow.querySelector('.settings-hour-end')?.value || '09';
      const mEnd = sourceRow.querySelector('.settings-min-end')?.value || '15';
      const apEnd = sourceRow.querySelector('.settings-ampm-end')?.value || 'PM';

      const eveBtn = sourceRow.querySelector('.eve-btn');
      const hasEve = eveBtn ? eveBtn.textContent.includes('✓') : false;

      const eveHStart = sourceRow.querySelector('.settings-eve-hour-start')?.value || '02';
      const eveMStart = sourceRow.querySelector('.settings-eve-min-start')?.value || '00';
      const eveAPStart = sourceRow.querySelector('.settings-eve-ampm-start')?.value || 'PM';
      const eveHEnd = sourceRow.querySelector('.settings-eve-hour-end')?.value || '05';
      const eveMEnd = sourceRow.querySelector('.settings-eve-min-end')?.value || '00';
      const eveAPEnd = sourceRow.querySelector('.settings-eve-ampm-end')?.value || 'PM';

      document.querySelectorAll('#settingsClinicHoursContainer .settings-day-row').forEach(row => {
        if (row.getAttribute('data-day') !== sourceDay) {
          const toggle = row.querySelector('.settings-day-toggle');
          if (toggle) {
            toggle.checked = true;
            toggleSettingsDayActive(toggle, row.getAttribute('data-day'));
          }
          if (row.querySelector('.settings-hour-start')) row.querySelector('.settings-hour-start').value = hStart;
          if (row.querySelector('.settings-min-start')) row.querySelector('.settings-min-start').value = mStart;
          if (row.querySelector('.settings-ampm-start')) row.querySelector('.settings-ampm-start').value = apStart;
          if (row.querySelector('.settings-hour-end')) row.querySelector('.settings-hour-end').value = hEnd;
          if (row.querySelector('.settings-min-end')) row.querySelector('.settings-min-end').value = mEnd;
          if (row.querySelector('.settings-ampm-end')) row.querySelector('.settings-ampm-end').value = apEnd;

          const targetEveBtn = row.querySelector('.eve-btn');
          const targetSecondRow = row.querySelector('.settings-second-session-row');
          if (targetEveBtn) {
            if (hasEve) {
              targetEveBtn.className = "eve-btn px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-100 text-indigo-700 border border-indigo-300";
              targetEveBtn.textContent = "✓ Afternoon/Session 2 Active";
              if (targetSecondRow) targetSecondRow.classList.remove('hidden');
            } else {
              targetEveBtn.className = "eve-btn px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200";
              targetEveBtn.textContent = "+ Add Afternoon Timing";
              if (targetSecondRow) targetSecondRow.classList.add('hidden');
            }
          }

          if (row.querySelector('.settings-eve-hour-start')) row.querySelector('.settings-eve-hour-start').value = eveHStart;
          if (row.querySelector('.settings-eve-min-start')) row.querySelector('.settings-eve-min-start').value = eveMStart;
          if (row.querySelector('.settings-eve-ampm-start')) row.querySelector('.settings-eve-ampm-start').value = eveAPStart;
          if (row.querySelector('.settings-eve-hour-end')) row.querySelector('.settings-eve-hour-end').value = eveHEnd;
          if (row.querySelector('.settings-eve-min-end')) row.querySelector('.settings-eve-min-end').value = eveMEnd;
          if (row.querySelector('.settings-eve-ampm-end')) row.querySelector('.settings-eve-ampm-end').value = eveAPEnd;
        }
      });
      showToast(`Copied ${sourceDay} consultation timings across all days. Click 'Save Hours' to apply.`, '');
    }

    async function saveSettingsClinicHours() {
      const container = document.getElementById('settingsClinicHoursContainer');
      if (!container) return;

      const hoursObj = {};
      container.querySelectorAll('.settings-day-row').forEach(row => {
        const day = row.getAttribute('data-day');
        const isOpen = row.querySelector('.settings-day-toggle').checked;
        const hStart = row.querySelector('.settings-hour-start')?.value || '07';
        const mStart = row.querySelector('.settings-min-start')?.value || '00';
        const apStart = row.querySelector('.settings-ampm-start')?.value || 'PM';
        const hEnd = row.querySelector('.settings-hour-end')?.value || '09';
        const mEnd = row.querySelector('.settings-min-end')?.value || '15';
        const apEnd = row.querySelector('.settings-ampm-end')?.value || 'PM';

        const eveBtn = row.querySelector('.eve-btn');
        const hasEvening = eveBtn ? eveBtn.textContent.includes('✓') : false;

        const eveHStart = row.querySelector('.settings-eve-hour-start')?.value || '02';
        const eveMStart = row.querySelector('.settings-eve-min-start')?.value || '00';
        const eveAPStart = row.querySelector('.settings-eve-ampm-start')?.value || 'PM';
        const eveHEnd = row.querySelector('.settings-eve-hour-end')?.value || '05';
        const eveMEnd = row.querySelector('.settings-eve-min-end')?.value || '00';
        const eveAPEnd = row.querySelector('.settings-eve-ampm-end')?.value || 'PM';

        hoursObj[day] = {
          isOpen: isOpen,
          start: `${hStart.padStart(2, '0')}:${mStart} ${apStart}`,
          end: `${hEnd.padStart(2, '0')}:${mEnd} ${apEnd}`,
          hasEvening: hasEvening,
          eveStart: `${eveHStart.padStart(2, '0')}:${eveMStart} ${eveAPStart}`,
          eveEnd: `${eveHEnd.padStart(2, '0')}:${eveMEnd} ${eveAPEnd}`
        };
      });

      saveDoctorClinicHours(STATE.currentDoctor, hoursObj);
      try {
        await fetch('/api/settings/hours', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ doctorName: STATE.currentDoctor, hours: hoursObj })
        });
      } catch (e) {}
      renderSlotsGrid();
      markSettingsClean();
      showToast(`Available hours synced for ${STATE.currentDoctor}!`, '');
    }

    async function saveGenericSetting(msg) {
      try {
        const res = await fetch('/api/settings/preferences', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            slotLength: STATE.slotLength,
            staffDiscountLimit: document.getElementById('staffDiscountLimit')?.value || '',
            paymentOption: document.querySelector('input[name="paymentOption"]:checked')?.value || 'part',
            appointmentApprovalOption: document.querySelector('input[name="appointmentApprovalOption"]:checked')?.value || 'review',
            patientApprovalOption: document.querySelector('input[name="patientApprovalOption"]:checked')?.value || 'review',
            assistantName: document.getElementById('assistantName')?.value || '',
            assistantPhone: document.getElementById('assistantPhone')?.value || '',
            clinicGps: document.getElementById('clinicGpsInput')?.value || ''
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Failed to save preferences');
        showToast(msg || 'Settings saved to database', '');
      } catch (err) {
        showToast(err.message || 'Could not save settings', '');
      }
    }

    function detectLocation() {
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          pos => {
            const coords = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
            document.getElementById('clinicGpsInput').value = coords;
            showToast('GPS coordinates locked: ' + coords, '');
          },
          err => {
            document.getElementById('clinicGpsInput').value = '100% Online Practice · Video Consultation (Zoom / WhatsApp)';
            showToast('Using verified clinic location pin', '');
          }
        );
      }
    }

    function handleLogout() {
      localStorage.removeItem('cc_session');
      window.location.href = '/logout';
    }

    function showToast(msg, icon = '') {
      const toast = document.getElementById('toast');
      const toastMsg = document.getElementById('toastMsg');
      const toastIcon = document.getElementById('toastIcon');

      toastMsg.textContent = msg;
      toastIcon.textContent = icon;

      toast.classList.remove('opacity-0', 'pointer-events-none', 'translate-y-3');
      toast.classList.add('opacity-100', 'translate-y-0');

      setTimeout(() => {
        toast.classList.remove('opacity-100', 'translate-y-0');
        toast.classList.add('opacity-0', 'pointer-events-none', 'translate-y-3');
      }, 3500);
    }
  
    /* ================================================= */
    /* MYMEDIN REVERSE-ENGINEERED VIEW CONTROLLERS       */
    /* ================================================= */

    // 1. Share Section
    function renderShareSection() {
      const docNameEl = document.getElementById('shareDoctorName');
      const urlTextEl = document.getElementById('shareClinicUrlText') || document.getElementById('sharePracticeUrlText');
      const qrImg = document.getElementById('clinicQrImg') || document.getElementById('practiceQrImg');

      const portalUrl = window.location.origin.includes('dr-saqib') 
        ? window.location.origin 
        : 'https://dr-saqib.vercel.app';

      if (docNameEl) docNameEl.textContent = STATE.currentDoctor || 'Consultant Specialist';
      if (urlTextEl) urlTextEl.textContent = portalUrl;
      if (qrImg) qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(portalUrl)}`;
    }

    function copyClinicLink() {
      const portalUrl = window.location.origin.includes('dr-saqib') 
        ? window.location.origin 
        : 'https://dr-saqib.vercel.app';
      
      navigator.clipboard.writeText(portalUrl).then(() => {
        const btnText = document.getElementById('copyLinkBtnText');
        if (btnText) {
          const orig = btnText.textContent;
          btnText.textContent = '✓ Link Copied!';
          setTimeout(() => btnText.textContent = orig, 2500);
        }
        showToast('Portal link copied to clipboard', '');
      }).catch(() => {
        prompt('Copy your clinical portal link:', portalUrl);
      });
    }

    function shareClinicWhatsApp() {
      const portalUrl = window.location.origin.includes('dr-saqib') 
        ? window.location.origin 
        : 'https://dr-saqib.vercel.app';
      const text = encodeURIComponent(`Assalam-o-Alaikum, you can book an appointment with ${STATE.currentDoctor || 'our consultant specialists'} directly through our official clinical portal here: ${portalUrl}`);
      window.open(`https://wa.me/?text=${text}`, '_blank', 'noopener,noreferrer');
    }

    // Prompt-based invoice removed; using multi-option modal below


    /* Origin-Aware Animation: expands modal directly from clicked slot coordinate */
    function openSlotBookingWithOrigin(timeStr, event) {
      const modal = document.getElementById('bookingModal');
      if (modal && event) {
        const x = event.clientX;
        const y = event.clientY;
        const contentBox = modal.querySelector('div');
        if (contentBox) {
          contentBox.style.transformOrigin = `${x}px ${y}px`;
        }
      }
      openSlotBooking(timeStr);
    }

    /* Skeleton Screens: 5-column placeholder cards on date change */
    function renderSlotSkeletons() {
      const container = document.getElementById('slotsContainer');
      if (!container) return;
      container.innerHTML = Array(15).fill(0).map((_, i) => `
        <div class="h-20 rounded-2xl bg-slate-100/80 border border-slate-200/60 p-4 animate-pulse flex flex-col justify-between" style="animation-delay: ${i * 25}ms;">
          <div class="h-4 bg-slate-200 rounded w-16"></div>
          <div class="h-3 bg-slate-200/60 rounded w-14"></div>
        </div>
      `).join('');
    }


    // Sync floating widget with logged in user
    function updateFloatingWidgetUser() {
      // Clean clinical layout
    }



    /* ========================================================= */
    /* DATE FORMATTING IN DAY/MONTH/YEAR (DD/MM/YYYY) FORMAT     */
    /* ========================================================= */
    function formatDateDMY(dateInput) {
      if (!dateInput) return '';
      if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
        const parts = dateInput.trim().split('-');
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
      }
      const d = new Date(dateInput);
      if (isNaN(d.getTime())) return String(dateInput);
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const year = d.getFullYear();
      return `${day}/${month}/${year}`;
    }

    function formatDateTimeDMY(dateInput) {
      if (!dateInput) return '';
      const d = new Date(dateInput);
      if (isNaN(d.getTime())) {
        return formatDateDMY(dateInput);
      }
      const dmy = formatDateDMY(d);
      let hours = d.getHours();
      const minutes = String(d.getMinutes()).padStart(2, '0');
      const ampm = hours >= 12 ? 'PM' : 'AM';
      hours = hours % 12 || 12;
      return `${dmy}, ${hours}:${minutes} ${ampm}`;
    }

    /* ========================================================= */
    /* INVOICE SEARCH & FILTER CONTROLLER                        */
    /* ========================================================= */
    function renderInvoicesSection() {
      const tbody = document.getElementById('invoicesTableBody');
      if (!tbody) return;
      const rawInvoices = STATE.invoices || [];
      const searchVal = (document.getElementById('invoiceSearchInput')?.value || '').toLowerCase().trim();
      const statusFilter = (document.getElementById('invoiceStatusFilter')?.value || 'ALL');

      const invoices = rawInvoices.filter(inv => {
        if (statusFilter !== 'ALL') {
          if (statusFilter === 'Paid' && inv.status !== 'Paid') return false;
          if (statusFilter === 'Pending' && !['Pending', 'Unpaid'].includes(inv.status)) return false;
          if (statusFilter === 'Part Paid' && inv.status !== 'Part Paid') return false;
        }
        if (searchVal) {
          const matchId = String(inv.id || '').toLowerCase().includes(searchVal);
          const matchPatient = String(inv.patientName || '').toLowerCase().includes(searchVal);
          const matchPhone = String(inv.patientPhone || '').toLowerCase().includes(searchVal);
          const matchDoc = String(inv.doctorName || '').toLowerCase().includes(searchVal);
          const matchService = String(inv.service || '').toLowerCase().includes(searchVal);
          return matchId || matchPatient || matchPhone || matchDoc || matchService;
        }
        return true;
      });

      if (!invoices.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="py-8 text-center text-xs text-slate-400">No invoices match your search. Click "+ Create Invoice" to issue a receipt.</td></tr>';
        return;
      }

      tbody.innerHTML = invoices.map(inv => {
        const net = safeNum(inv.netAmount != null ? inv.netAmount : (inv.totalFee != null ? inv.totalFee : inv.grossAmount), 0);
        const paid = safeNum(inv.paidAmount, 0);
        let due = safeNum(inv.balanceDue != null ? inv.balanceDue : (inv.dueAmount != null ? inv.dueAmount : Math.max(0, net - paid)), 0);
        if (due < 0) due = 0;
        
        let displayStatus = inv.status || (due === 0 && net > 0 ? 'Paid' : (paid > 0 ? 'Part Paid' : 'Pending'));
        if (displayStatus === 'Unpaid') displayStatus = 'Pending';

        const badgeClass = displayStatus === 'Paid'
          ? 'bg-emerald-100 text-emerald-800'
          : (displayStatus === 'Part Paid' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800');

        const dmyDate = formatDateDMY(inv.date || inv.createdAt);

        return `
          <tr class="hover:bg-slate-50 transition-colors">
            <td class="py-3 px-3 font-bold text-slate-900">${escapeHtml(inv.id)}<br><span class="text-[11px] font-normal text-slate-400">${escapeHtml(dmyDate)}</span></td>
            <td class="py-3 px-3 font-semibold text-slate-800">${escapeHtml(inv.patientName || 'Patient')}<br><span class="text-xs font-normal text-slate-500">${escapeHtml(inv.patientPhone || '')}</span></td>
            <td class="py-3 px-3 text-xs"><span class="font-medium text-slate-800">${escapeHtml(inv.doctorName || 'Consultant Doctor')}</span><br><span class="text-slate-500">${escapeHtml(inv.service || 'Consultation')}</span></td>
            <td class="py-3 px-3 font-bold text-slate-900">Rs. ${net.toLocaleString()}</td>
            <td class="py-3 px-3 text-xs">
              <span class="text-emerald-700 font-bold">Paid: Rs. ${paid.toLocaleString()}</span><br>
              <span class="${due > 0 ? 'text-amber-700 font-bold' : 'text-slate-400'}">Due: Rs. ${due.toLocaleString()}</span>
            </td>
            <td class="py-3 px-3"><span class="px-2.5 py-1 rounded-full text-[11px] font-bold ${badgeClass}">${escapeHtml(displayStatus)}</span></td>
            <td class="py-3 px-3 text-right space-x-1 whitespace-nowrap">
              ${due > 0 ? `<button data-onclick="recordInvoicePayment('${escapeHtml(inv.id)}')" class="max-w-fit shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs font-bold border border-emerald-200 transition cursor-pointer">
                <svg style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;" class="w-3.5 h-3.5 text-emerald-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
                <span>Paid</span>
              </button>` : ''}
              <button data-onclick="openReceiptModal('${escapeHtml(inv.id)}')" class="max-w-fit shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-bold border border-blue-200 transition cursor-pointer">
                <svg style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;" class="w-3.5 h-3.5 text-blue-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
                <span>Receipt</span>
              </button>
              ${STATE.role === 'superadmin' ? `
              <button data-onclick="deleteInvoiceSuperadmin('${escapeHtml(inv.id)}')" class="max-w-fit shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-bold border border-rose-200 transition cursor-pointer" title="Delete Invoice">
                <svg style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;" class="w-3.5 h-3.5 text-rose-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                <span>Delete</span>
              </button>` : ''}
            </td>
          </tr>
        `;
      }).join('');
    }

    /* ========================================================= */
    /* TWO-OPTION CREATE INVOICE MODAL CONTROLLER                */
    /* ========================================================= */
    let currentInvoicePatientType = 'existing';

    function switchInvoicePatientType(type) {
      currentInvoicePatientType = type;
      const btnExisting = document.getElementById('btnInvTabExisting');
      const btnNew = document.getElementById('btnInvTabNew');
      const blockExisting = document.getElementById('invExistingPatientBlock');
      const blockNew = document.getElementById('invNewPatientBlock');

      if (type === 'existing') {
        btnExisting.className = 'py-2 text-xs font-bold rounded-lg transition bg-white text-blue-600 shadow-xs';
        btnNew.className = 'py-2 text-xs font-bold rounded-lg transition text-slate-600 hover:text-slate-900';
        blockExisting.classList.remove('hidden');
        blockNew.classList.add('hidden');
      } else {
        btnNew.className = 'py-2 text-xs font-bold rounded-lg transition bg-white text-blue-600 shadow-xs';
        btnExisting.className = 'py-2 text-xs font-bold rounded-lg transition text-slate-600 hover:text-slate-900';
        blockNew.classList.remove('hidden');
        blockExisting.classList.add('hidden');
      }
    }

    function onExistingPatientSelected(patientPhone) {
      calculateInvoiceModalMath();
    }

    function calculateInvoiceModalMath() {
      const totalFee = parseFloat(document.getElementById('invModalTotalFee')?.value) || 0;
      const discountVal = Math.max(0, parseFloat(document.getElementById('invModalDiscount')?.value) || 0);
      const netPayable = Math.max(0, totalFee - discountVal);
      const paidVal = parseFloat(document.getElementById('invModalPaidNow')?.value) || 0;
      const dueVal = Math.max(0, netPayable - paidVal);

      const previewDiscount = document.getElementById('invModalPreviewDiscount');
      const previewTotal = document.getElementById('invModalPreviewTotal');
      const previewPaid = document.getElementById('invModalPreviewPaid');
      const previewDue = document.getElementById('invModalPreviewDue');
      const previewBadge = document.getElementById('invModalPreviewStatusBadge');

      if (previewDiscount) previewDiscount.textContent = discountVal > 0 ? `-Rs. ${discountVal.toLocaleString()}` : 'Rs. 0';
      if (previewTotal) previewTotal.textContent = `Rs. ${netPayable.toLocaleString()}`;
      if (previewPaid) previewPaid.textContent = `Rs. ${paidVal.toLocaleString()}`;
      if (previewDue) previewDue.textContent = `Rs. ${dueVal.toLocaleString()}`;

      if (previewBadge) {
        if (paidVal >= netPayable && netPayable > 0) {
          previewBadge.className = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800';
          previewBadge.textContent = 'Paid in Full';
        } else if (paidVal > 0 && paidVal < netPayable) {
          previewBadge.className = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800';
          previewBadge.textContent = 'Part Paid';
        } else {
          previewBadge.className = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800';
          previewBadge.textContent = 'Pending / Unpaid';
        }
      }
    }

    function openCreateInvoiceModal() {
      const modal = document.getElementById('createInvoiceModal');
      if (!modal) return;

      const sel = document.getElementById('invSelectExistingPatient');
      if (sel) {
        const patients = STATE.patients || [];
        if (patients.length) {
          sel.innerHTML = patients.map(p => `<option value="${p.phone}">${p.name} (${p.phone})</option>`).join('');
          switchInvoicePatientType('existing');
        } else {
          sel.innerHTML = '<option value="">No patients registered yet</option>';
          switchInvoicePatientType('new');
        }
      }

      const dateEl = document.getElementById('invModalDateDisplay');
      if (dateEl) dateEl.value = formatDateDMY(new Date());

      document.getElementById('invModalTotalFee').value = '4000';
      document.getElementById('invModalPaidNow').value = '0';
      calculateInvoiceModalMath();

      modal.classList.remove('hidden');
    }

    function closeCreateInvoiceModal() {
      document.getElementById('createInvoiceModal')?.classList.add('hidden');
    }

    async function submitNewInvoiceModal(e) {
      e.preventDefault();
      const submitBtn = document.getElementById('btnSubmitInvoiceModal');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.classList.add('opacity-70', 'pointer-events-none');
      }

      let patientName = '';
      let patientPhone = '';

      if (currentInvoicePatientType === 'existing') {
        const sel = document.getElementById('invSelectExistingPatient');
        const phone = sel?.value || '';
        const found = (STATE.patients || []).find(p => p.phone === phone);
        patientName = found ? found.name : (sel?.selectedOptions[0]?.textContent || 'Patient');
        patientPhone = phone;
      } else {
        patientName = document.getElementById('invModalPatientName')?.value.trim() || 'Patient';
        patientPhone = document.getElementById('invModalPatientPhone')?.value.trim() || '';
      }

      const service = document.getElementById('invModalService')?.value.trim() || 'Psychiatric Consultation';
      const grossFee = parseFloat(document.getElementById('invModalTotalFee')?.value) || 0;
      const discountVal = Math.max(0, parseFloat(document.getElementById('invModalDiscount')?.value) || 0);
      const totalFee = Math.max(0, grossFee - discountVal);
      const paidNow = parseFloat(document.getElementById('invModalPaidNow')?.value) || 0;
      const dueAmount = Math.max(0, totalFee - paidNow);
      const paymentMethod = document.getElementById('invModalPaymentMethod')?.value || 'Cash';

      let status = 'Pending';
      if (paidNow >= totalFee && totalFee > 0) {
        status = 'Paid';
      } else if (paidNow > 0 && paidNow < totalFee) {
        status = 'Part Paid';
      }

      const newId = 'INV-' + (1000 + (STATE.invoices?.length || 0) + 1);
      const nowIso = new Date().toISOString();
      const docName = STATE.currentDoctor || (STATE.doctors[0] && STATE.doctors[0].name) || 'Consultant';
      const bookingCode = generateDoctorBookingCode(docName, nowIso);

      const newInv = {
        id: newId,
        bookingCode,
        date: nowIso.split('T')[0],
        createdAt: nowIso,
        patientName,
        patientPhone,
        doctorName: docName,
        service,
        grossAmount: totalFee,
        discountPercent: 0,
        netAmount: totalFee,
        paidAmount: paidNow,
        balanceDue: dueAmount,
        dueAmount: dueAmount,
        status,
        paymentMethod
      };

      STATE.invoices = [newInv, ...(STATE.invoices || [])];
      renderInvoicesSection();
      closeCreateInvoiceModal();

      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.classList.remove('opacity-70', 'pointer-events-none');
      }

      showToast(`Invoice ${newId} generated!`, '');

      // Automatically open the official receipt for verification & sharing
      openReceiptModal(newId);

      // Persist to backend in background
      try {
        fetch('/api/invoices', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newInv)
        }).catch(() => {});
      } catch (err) {}
    }

    /* ========================================================= */
    /* OFFICIAL CLINICAL RECEIPT MODAL CONTROLLER                */
    /* ========================================================= */
    let CURRENT_RECEIPT_INVOICE = null;

    // Doctor Booking Code Generator (Option C): SAQIB-003-18NOV
    const MONTHS_SHORT_UPPER = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

    function generateDoctorBookingCode(doctorName, appointmentDate, countOverride = null) {
      const docSlug = (doctorName || STATE.currentDoctor || (STATE.doctors[0] && STATE.doctors[0].name) || 'clinic')
        .toUpperCase()
        .replace(/^(PROF\.|DR\.|DOCTOR)\s+/i, '')
        .trim()
        .split(/[\s_]+/)[0] || 'SAQIB';

      let d = new Date();
      if (appointmentDate) {
        const parsed = new Date(appointmentDate);
        if (!isNaN(parsed.getTime())) d = parsed;
      }

      const day = String(d.getDate()).padStart(2, '0');
      const monthNum = String(d.getMonth() + 1).padStart(2, '0');
      const monthToken = MONTHS_SHORT_UPPER[d.getMonth()] || 'NOV';
      const year = d.getFullYear();
      const dateStr = `${day}${monthToken}`;

      let count = countOverride;
      if (!count) {
        const currentMonthPrefix = `${year}-${monthNum}`;
        const monthlyList = (STATE.appointments || []).filter(a => {
          const aDoc = (a.doctor_name || a.doctorName || '').toUpperCase();
          const aDate = a.appointment_date || a.appointmentDate || a.date || '';
          return aDoc.includes(docSlug) && aDate.startsWith(currentMonthPrefix);
        });
        count = Math.max(1, monthlyList.length + 1);
      }

      const paddedCount = String(count).padStart(3, '0');
      return `${docSlug}-${paddedCount}-${dateStr}`;
    }

    function openReceiptModal(invId) {
      const inv = (STATE.invoices || []).find(i => String(i.id) === String(invId)) || STATE.invoices?.[0];
      if (!inv) {
        showToast('Invoice details not found', '');
        return;
      }
      CURRENT_RECEIPT_INVOICE = inv;

      const modal = document.getElementById('officialReceiptModal');
      if (!modal) return;

      const net = safeNum(inv.netAmount != null ? inv.netAmount : (inv.totalFee != null ? inv.totalFee : inv.grossAmount), 0);
      const paid = safeNum(inv.paidAmount, 0);
      let due = safeNum(inv.balanceDue != null ? inv.balanceDue : (inv.dueAmount != null ? inv.dueAmount : Math.max(0, net - paid)), 0);
      if (due < 0) due = 0;

      const bookingRef = inv.bookingCode || generateDoctorBookingCode(inv.doctorName, inv.createdAt || inv.date, (safeNum(inv.id?.replace(/\D/g, ''), 1) % 100 || 1));

      document.getElementById('recNumber').textContent = inv.id.replace('INV-', 'REC-');
      document.getElementById('recTimestamp').textContent = formatDateTimeDMY(inv.createdAt || inv.date);
      document.getElementById('recPatientName').textContent = inv.patientName || 'Registered Patient';
      document.getElementById('recPatientPhone').textContent = inv.patientPhone || 'N/A';
      document.getElementById('recServiceName').textContent = inv.service || 'Psychiatric Consultation';
      document.getElementById('recGrossAmount').textContent = `Rs. ${net.toLocaleString()}`;
      if (document.getElementById('recNetAmount')) document.getElementById('recNetAmount').textContent = `Rs. ${net.toLocaleString()}`;
      if (document.getElementById('recNetPayableTotal')) document.getElementById('recNetPayableTotal').textContent = `Rs. ${net.toLocaleString()}`;
      if (document.getElementById('recSessionRef')) document.getElementById('recSessionRef').textContent = `#${bookingRef}`;
      if (document.getElementById('recDoctorName')) document.getElementById('recDoctorName').textContent = inv.doctorName || 'Consultant Doctor';
      document.getElementById('recTotalPayable').textContent = `Rs. ${net.toLocaleString()}`;
      document.getElementById('recAmountPaid').textContent = `Rs. ${paid.toLocaleString()}`;
      document.getElementById('recBalanceDue').textContent = `Rs. ${due.toLocaleString()}`;

      const stampEl = document.getElementById('recStatusStamp');
      if (stampEl) {
        if (inv.status === 'Paid') {
          stampEl.className = 'inline-block px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wide bg-emerald-100 text-emerald-800 border border-emerald-300';
          stampEl.textContent = 'PAID IN FULL';
        } else if (inv.status === 'Part Paid') {
          stampEl.className = 'inline-block px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wide bg-amber-100 text-amber-800 border border-amber-300';
          stampEl.textContent = `PARTIALLY PAID (DUE: Rs. ${due.toLocaleString()})`;
        } else {
          stampEl.className = 'inline-block px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wide bg-rose-100 text-rose-800 border border-rose-300';
          stampEl.textContent = `PENDING PAYMENT (DUE: Rs. ${due.toLocaleString()})`;
        }
      }

      document.getElementById('recSecurityCode').textContent = `#${bookingRef.toUpperCase()}-VERIFIED`;

      modal.classList.remove('hidden');
    }

    function closeReceiptModal() {
      document.getElementById('officialReceiptModal')?.classList.add('hidden');
    }

    function shareReceiptSlip() {
      if (!CURRENT_RECEIPT_INVOICE) return;
      const inv = CURRENT_RECEIPT_INVOICE;
      const net = Number(inv.netAmount || 0);
      const paid = Number(inv.paidAmount || 0);
      const due = Number(inv.balanceDue ?? Math.max(0, net - paid));
      const dmy = formatDateTimeDMY(inv.createdAt || inv.date);
      const bookingRef = inv.bookingCode || generateDoctorBookingCode(inv.doctorName, inv.createdAt || inv.date, (safeNum(inv.id?.replace(/\D/g, ''), 1) % 100 || 1));

      const slipText = [
        '🏥 *CONSULTANTS CLINIC - OFFICIAL MEDICAL RECEIPT*',
        'Specialized Medical Center & Diagnostics',
        'Main Canal Road, Union Living, Lahore',
        '---------------------------------------',
        `*Receipt No:* ${inv.id.replace('INV-', 'REC-')}`,
        `*Booking Code:* ${bookingRef}`,
        `*Date & Time:* ${dmy}`,
        `*Patient Name:* ${inv.patientName || 'Registered Patient'}`,
        `*Attending Consultant:* ${inv.doctorName || 'Consultant Specialist'}`,
        `*Service:* ${inv.service || 'Medical Consultation'}`,
        '---------------------------------------',
        `*Total Fee:* Rs. ${net.toLocaleString()}`,
        `*Amount Received:* Rs. ${paid.toLocaleString()}`,
        `*Balance Due:* Rs. ${due.toLocaleString()}`,
        `*Status:* ${inv.status === 'Paid' ? 'PAID IN FULL' : inv.status.toUpperCase()}`,
        '---------------------------------------',
        'Helpline / Reception: 0321 042 0707 · 0321-505-8-505',
        'Website: www.consultantsclinic.pk'
      ].join('\n');

      if (navigator.share) {
        navigator.share({
          title: `Receipt ${inv.id} - Consultants Clinic`,
          text: slipText
        }).catch(() => {
          copyReceiptToClipboard(slipText);
        });
      } else {
        copyReceiptToClipboard(slipText);
      }
    }

    function copyReceiptToClipboard(text) {
      navigator.clipboard.writeText(text).then(() => {
        showToast('Receipt details copied to clipboard!', '');
      }).catch(() => {
        showToast('Receipt ready to share', '');
      });
    }

    function printReceiptSlip() {
      window.print();
    }



function maybeShowDoctorFirstLoginPrompt(currentUser) {
  if (!currentUser || currentUser.role !== 'doctor' || currentUser.firstLoginPromptPending !== true) return;
  if (window.__firstLoginModalHandledInSession) return;
  const modal = document.getElementById('doctorFirstLoginModal');
  if (modal) modal.classList.remove('hidden');
}

async function submitFirstLoginPassword(event) {
  if (event) event.preventDefault();
  const pwd = (document.getElementById('firstLoginNewPassword')?.value || '').trim();
  const confirmPwd = (document.getElementById('firstLoginConfirmPassword')?.value || '').trim();
  const alertEl = document.getElementById('firstLoginAlert');
  const saveBtn = document.getElementById('firstLoginSaveBtn');
  const showErr = (msg) => {
    if (!alertEl) return;
    alertEl.textContent = msg;
    alertEl.classList.remove('hidden');
  };
  if (alertEl) alertEl.classList.add('hidden');
  if (pwd.length < 12) return showErr('Password must be at least 12 characters long.');
  if (pwd !== confirmPwd) return showErr('Passwords do not match.');

  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';
  }
  try {
    const res = await fetch('/api/doctor/first-login-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ password: pwd, confirmPassword: confirmPwd })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return showErr(data.error || 'Could not update password.');
    window.__firstLoginModalHandledInSession = true;
    if (STATE.currentUser) STATE.currentUser.firstLoginPromptPending = false;
    document.getElementById('doctorFirstLoginModal')?.classList.add('hidden');
    showToast('Password updated for your account', 'success');
  } catch (err) {
    showErr('Network error while updating password.');
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Update My Password';
    }
  }
}

async function requestFirstLoginPasswordReset() {
  try {
    const res = await fetch('/api/password-reset-requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        username: STATE.currentUser?.username || '',
        note: 'Requested during first-time doctor login',
        fromFirstLoginPrompt: true
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Failed to send reset notification', 'error');
      return;
    }
    window.__firstLoginModalHandledInSession = true;
    if (STATE.currentUser) STATE.currentUser.firstLoginPromptPending = false;
    document.getElementById('doctorFirstLoginModal')?.classList.add('hidden');
    showToast('Superadmin & Admin notified about your password reset request', 'success');
  } catch (err) {
    showToast('Unable to notify administrators right now', 'error');
  }
}

async function dismissFirstLoginPrompt() {
  window.__firstLoginModalHandledInSession = true;
  if (STATE.currentUser) STATE.currentUser.firstLoginPromptPending = false;
  document.getElementById('doctorFirstLoginModal')?.classList.add('hidden');
  try {
    await fetch('/api/doctor/dismiss-first-login-prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: '{}'
    });
  } catch (e) {}
}

async function requestDoctorPasswordReset() {
  if (STATE.role !== 'doctor') return;
  const ok = await showConfirmActionModal({
    title: 'Request Password Reset',
    subtitle: 'Superadmin & Admin Notification',
    message: 'This will notify the Superadmin and Clinic Admin that you requested a password reset. Your current password remains unchanged until an administrator resets it.',
    warningNote: 'Only Superadmin and Clinic Admin will receive this notification.',
    confirmLabel: 'Notify Superadmin & Admin',
    tone: 'warning'
  });
  if (!ok) return;
  try {
    const res = await fetch('/api/password-reset-requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ username: STATE.currentUser?.username || '', note: 'Requested from Doctor Dashboard' })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) showToast(data.message || 'Superadmin and Admin have been notified', 'success');
    else showToast(data.error || 'Unable to notify administrators', 'error');
  } catch (err) {
    showToast('Network error while notifying administrators', 'error');
  }
}

function renderPasswordResetNotifications() {
  const isPrivileged = ['superadmin', 'admin'].includes(STATE.role);
  const badge = document.getElementById('notifBellBadge');
  const countEl = document.getElementById('notifDropdownCount');
  const listEl = document.getElementById('notifDropdownList');
  const pending = isPrivileged
    ? (STATE.passwordResetRequests || []).filter(r => r && r.status === 'pending')
    : [];

  if (badge) {
    badge.textContent = String(pending.length);
    badge.classList.toggle('hidden', !isPrivileged || pending.length === 0);
  }
  if (countEl) {
    countEl.textContent = `${pending.length} pending`;
  }
  if (listEl) {
    if (!isPrivileged || pending.length === 0) {
      listEl.innerHTML = '<div class="p-3 text-center text-slate-400">No pending password reset notifications.</div>';
    } else {
      listEl.innerHTML = pending.map(r => `
        <div class="p-2.5 space-y-1.5 hover:bg-slate-50 rounded-xl">
          <div class="flex items-center justify-between gap-2">
            <span class="font-bold text-slate-900">${escapeHtml(r.doctorName || r.username)}</span>
            <span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">Reset Requested</span>
          </div>
          <p class="text-[11px] text-slate-500">@${escapeHtml(r.username)} &bull; ${escapeHtml(r.note || '')}</p>
          <div class="flex items-center gap-1.5 pt-1">
            <button type="button" data-onclick="openResetTargetCredentials('${escapeHtml(r.id)}', '${escapeHtml(r.accountKey || r.username)}')" class="px-2 py-1 rounded-lg bg-blue-600 text-white text-[10px] font-bold hover:bg-blue-700 cursor-pointer">Open Team Credentials</button>
            <button type="button" data-onclick="resolvePasswordResetRequest('${escapeHtml(r.id)}')" class="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-semibold hover:bg-slate-200 cursor-pointer">Mark Handled</button>
          </div>
        </div>
      `).join('');
    }
  }
}

function toggleNotificationsDropdown(event) {
  if (event) event.stopPropagation();
  const isPrivileged = ['superadmin', 'admin'].includes(STATE.role);
  if (!isPrivileged) {
    showToast('All notifications read', '');
    return;
  }
  const panel = document.getElementById('notifDropdownPanel');
  if (panel) {
    renderPasswordResetNotifications();
    panel.classList.toggle('hidden');
  }
}

async function resolvePasswordResetRequest(reqId) {
  if (!['superadmin', 'admin'].includes(STATE.role)) return;
  try {
    const res = await fetch(`/api/password-reset-requests/${encodeURIComponent(reqId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ status: 'resolved' })
    });
    if (res.ok) {
      STATE.passwordResetRequests = (STATE.passwordResetRequests || []).map(r => r.id === reqId ? { ...r, status: 'resolved' } : r);
      renderPasswordResetNotifications();
      document.getElementById('notifDropdownPanel')?.classList.add('hidden');
      showToast('Password reset notification marked handled', 'success');
    }
  } catch (e) {}
}

function openResetTargetCredentials(reqId, accountKeyOrUsername) {
  document.getElementById('notifDropdownPanel')?.classList.add('hidden');
  const navTeam = document.getElementById('nav-team');
  if (navTeam) navTeam.click();
  const targetDoc = (STATE.doctors || []).find(d =>
    String(d.username || '').toLowerCase() === String(accountKeyOrUsername || '').toLowerCase() ||
    String(d.id || '').toLowerCase() === String(accountKeyOrUsername || '').toLowerCase()
  );
  if (targetDoc && typeof openAddDoctorModal === 'function') {
    openAddDoctorModal(targetDoc.id || targetDoc.name);
  } else if (targetDoc && typeof openEditMemberModal === 'function') {
    openEditMemberModal('doctor', targetDoc.name || targetDoc.id);
  }
}


/* ==========================================================================
   Strict Allowlisted Delegated UI Dispatcher (CSP-Compliant, Zero eval)
   ========================================================================== */
(function attachStrictDashboardDispatcher() {
  const ALLOWED_FNS = {
    toggleMobileSidebar,
    showSection,
    showToast,
    handleLogout,
    refreshSchedule,
    changeScheduleDay,
    resetScheduleToday,
    onCustomDatePick,
    openScheduleDatePicker,
    onChangeScheduleDoctor,
    openAllModeSlotModal,
    closeAllModeSlotModal,
    openAppointmentFromAllModal,
    bookFromAllModeSlotModal,
    openAppointmentActionModal,
    openSlotBooking,
    openSlotBookingWithOrigin,
    openBlockSlotModal,
    renderAppointmentsTable,
    openNewBookingModal,
    filterPatients,
    openAddPatientModal,
    loadDashboardFromBackend,
    renderApplicationsTable,
    openAddPAModal,
    renderTeamSection,
    openAddAdminModal,
    openAddDoctorModal,
    switchPADoctor,
    handlePARefresh,
    switchControlCenterTab,
    toggleDoctorAiPA,
    saveDoctorPASettings,
    addGuardrailKeyword,
    fetchDoctorPAQr,
    handlePAAction,
    loadWhatsAppChats,
    toggleChatAiPause,
    refreshAuditLogs,
    switchAuditTab,
    repairWhatsAppWebhooks,
    loadWhatsAppDiagnostics,
    renderWhatsAppLogsTable,
    clearErrorLogs,
    loadErrorLogs,
    filterErrorLogs,
    saveDoctorOwnProfile,
    setBotPower,
    refreshWaStatus,
    testEvolutionWhatsApp,
    saveSettingsClinicHours,
    renderSettingsClinicHours,
    updateDefaultSlotLength,
    saveGenericSetting,
    openCreatePrescriptionModal,
    renderPrescriptionsSection,
    openCreateInvoiceModal,
    renderInvoicesSection,
    closeBookingModal,
    handleSlotBookingSubmit,
    refreshModalAvailableSlots,
    syncCustomTimeFromSlot,
    closeAddPatientModal,
    handleAddPatientSubmit,
    closeCreatePrescriptionModal,
    submitNewPrescription,
    switchRxPatientType,
    onRxExistingPatientSelected,
    clearRxMedicines,
    onRxQuickMedicineChange,
    setRxDosagePreset,
    addMedicineToPrescriptionList,
    closeCreateInvoiceModal,
    submitNewInvoiceModal,
    switchInvoicePatientType,
    onExistingPatientSelected,
    calculateInvoiceModalMath,
    closeReceiptModal,
    printReceiptSlip,
    saveReceiptSlip,
    closePrescriptionPrintModal,
    triggerPrintRx,
    closeAppointmentActionModal,
    confirmPatientReschedule,
    updateActiveAppointmentStatus,
    updateReschedDatePreview,
    submitAppointmentReschedule,
    closeBlockSlotModal,
    handleSaveDoctorLeave,
    onLeaveDoctorChanged,
    applyQuickLeavePreset,
    onLeaveDateRangeChanged,
    handleCancelDoctorLeave,
    resolveConfirmAction,
    closeRoleGeneratorModal,
    handleSaveRoleSubmit,
    selectAllRoleServices,
    closeAddAdminModal,
    handleAddTeamMember,
    openDepartmentModal,
    closeDepartmentModal,
    handleSaveDepartmentSubmit,
    setDepartmentFilter,
    toggleDepartmentActive,
    deleteDepartment,
    closeAddDoctorModal,
    closePAModal,
    handleSavePASubmit,
    closeChangePAPasswordModal,
    handleSavePAPassword,
    closeEditMemberModal,
    handleSaveMemberSubmit,
    generateRandomPasswordForMember,
    toggleEditMemberPasswordVisibility,
    unblockSlotById,
    goToNextOpenDay,
    enableEmergencyHoursToday,
    openAppointmentActionModal,
    openReviewModal,
    quickAcceptApp,
    quickRejectApp,
    removeApplicationDoctor,
    sendWhatsAppReminderManualById,
    deleteAppointmentSuperadmin,
    openEditPrescriptionModal,
    printPrescriptionSlip,
    deletePrescriptionSuperadmin,
    openCreateInvoiceWithPatient,
    deletePatientSuperadmin,
    selectChatThread,
    removeGuardrailKeyword,
    openEditPAModal,
    openChangePAPasswordModal,
    togglePAStatus: typeof togglePAStatus === 'function' ? togglePAStatus : togglePAActiveStatus,
    deletePA: typeof deletePA === 'function' ? deletePA : deletePAMember,
    duplicateMember,
    removeTeamMember,
    openEditMemberModal,
    togglePAActiveStatus,
    deletePAMember,
    toggleMainCategoryCheckbox,
    onSubserviceToggle,
    toggleSettingsDayActive,
    toggleSettingsSecondSession,
    copySettingsHoursToAll,
    removeSecondSession,
    recordInvoicePayment: typeof recordInvoicePayment === 'function' ? recordInvoicePayment : openReceiptModal,
    openReceiptModal,
    deleteInvoiceSuperadmin,
    scrollToAndHighlightSaveBtn,
    requestDoctorPasswordReset,
    toggleNotificationsDropdown,
    submitFirstLoginPassword,
    requestFirstLoginPasswordReset,
    dismissFirstLoginPrompt,
    resolvePasswordResetRequest,
    openResetTargetCredentials
  };

  function parseCallArgs(rawArgs, el, event) {
    if (!rawArgs.trim()) return [];
    const args = [];
    let cur = '';
    let quote = null;
    for (let i = 0; i < rawArgs.length; i++) {
      const ch = rawArgs[i];
      if (quote) {
        if (ch === '\\' && i + 1 < rawArgs.length) {
          cur += rawArgs[++i];
        } else if (ch === quote) {
          quote = null;
          cur += ch;
        } else {
          cur += ch;
        }
      } else if (ch === '\'' || ch === '"') {
        quote = ch;
        cur += ch;
      } else if (ch === ',') {
        args.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) args.push(cur.trim());

    return args.map(tok => {
      if ((tok.startsWith('\'') && tok.endsWith('\'')) || (tok.startsWith('"') && tok.endsWith('"'))) {
        return tok.slice(1, -1);
      }
      if (tok === 'true') return true;
      if (tok === 'false') return false;
      if (tok === 'null') return null;
      if (tok === 'this') return el;
      if (tok === 'this.value') return el.value;
      if (tok === 'this.checked') return el.checked;
      if (tok === 'this.dataset.patientName') return el.dataset.patientName;
      if (tok === 'this.dataset.patientPhone') return el.dataset.patientPhone;
      if (tok === 'event') return event;
      if (/^-?\d+(\.\d+)?$/.test(tok)) return Number(tok);
      return tok;
    });
  }

  function invokeStatement(expr, el, event) {
    if (!expr) return;
    // Handle modal backdrop clicks: "if (event.target === this) closeXxx()"
    const backdropMatch = expr.match(/^if\s*\(event\.target\s*===\s*this\)\s*(.+)$/);
    if (backdropMatch) {
      if (event.target !== el) return;
      expr = backdropMatch[1];
    }

    // Handle copy webhook helper safely without eval
    if (expr.includes('navigator.clipboard.writeText(')) {
      const urlMatch = expr.match(/writeText\('([^']+)'\)/);
      if (urlMatch && navigator.clipboard) {
        navigator.clipboard.writeText(urlMatch[1]).then(() => showToast('Webhook URL copied to clipboard!', ''));
      }
      return;
    }

    const statements = expr.split(/;(?=(?:[^'"]|'[^']*'|"[^"]*")*$)/).map(s => s.trim()).filter(Boolean);
    for (const stmt of statements) {
      const m = stmt.match(/^([A-Za-z0-9_]+)\(([\s\S]*)\)$/);
      if (!m) continue;
      const fn = ALLOWED_FNS[m[1]];
      if (typeof fn === 'function') {
        const lockEl = el && el.tagName === 'FORM' ? (el.querySelector('button[type="submit"]') || el) : el;
        if (lockEl && (lockEl.dataset.actionBusy === '1' || lockEl.disabled)) return;
        const parsedArgs = parseCallArgs(m[2], el, event);
        const result = fn.apply(el, parsedArgs);
        if (result && typeof result.then === 'function' && lockEl) {
          lockEl.dataset.actionBusy = '1';
          if ('disabled' in lockEl) lockEl.disabled = true;
          lockEl.classList.add('opacity-60', 'pointer-events-none');
          result.finally(() => {
            delete lockEl.dataset.actionBusy;
            if ('disabled' in lockEl) lockEl.disabled = false;
            lockEl.classList.remove('opacity-60', 'pointer-events-none');
          });
        } else if (lockEl && lockEl.tagName === 'BUTTON' && !lockEl.id?.startsWith('nav-') && lockEl.id !== 'notifBellBtn') {
          lockEl.dataset.actionBusy = '1';
          setTimeout(() => { delete lockEl.dataset.actionBusy; }, 350);
        }
      }
    }
  }

  ['click', 'change', 'input', 'submit'].forEach(evtName => {
    document.addEventListener(evtName, (event) => {
      if (evtName === 'click') {
        const notifPanel = document.getElementById('notifDropdownPanel');
        const notifBell = document.getElementById('notifBellBtn');
        if (notifPanel && !notifPanel.classList.contains('hidden')) {
          const clickedInsideNotif = (notifBell && notifBell.contains(event.target)) || notifPanel.contains(event.target);
          if (!clickedInsideNotif) {
            notifPanel.classList.add('hidden');
          }
        }
      }
      const attr = 'data-on' + evtName;
      const target = event.target && event.target.closest ? event.target.closest('[' + attr + ']') : null;
      if (!target) return;
      if (evtName === 'submit') event.preventDefault();
      invokeStatement(target.getAttribute(attr), target, event);
    });
  });

  // Keyboard Escape handler closes any visible modal cleanly
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    document.getElementById('notifDropdownPanel')?.classList.add('hidden');
    [
      ['bookingModal', closeBookingModal],
      ['addPatientModal', closeAddPatientModal],
      ['createPrescriptionModal', closeCreatePrescriptionModal],
      ['createInvoiceModal', closeCreateInvoiceModal],
      ['receiptModal', closeReceiptModal],
      ['prescriptionPrintModal', closePrescriptionPrintModal],
      ['appointmentActionModal', closeAppointmentActionModal],
      ['blockSlotModal', closeBlockSlotModal],
      ['roleGeneratorModal', closeRoleGeneratorModal],
      ['addAdminModal', closeAddAdminModal],
      ['addDoctorModal', closeAddDoctorModal],
      ['paModal', closePAModal],
      ['changePAPasswordModal', closeChangePAPasswordModal],
      ['editMemberModal', closeEditMemberModal]
    ].forEach(([id, closeFn]) => {
      const el = document.getElementById(id);
      if (el && !el.classList.contains('hidden') && el.style.display !== 'none' && typeof closeFn === 'function') {
        closeFn();
      }
    });
  });

  const confirmPassword = document.getElementById('paModalPassword');
  if (confirmPassword) {
    confirmPassword.addEventListener('input', () => {
      const val = confirmPassword.value.trim();
      const errEl = document.getElementById('paModalPasswordError');
      if (val.length > 0 && val.length < 8) {
        if (errEl) errEl.classList.remove('hidden');
        confirmPassword.classList.add('border-rose-500', 'ring-2', 'ring-rose-500/30');
      } else {
        if (errEl) errEl.classList.add('hidden');
        confirmPassword.classList.remove('border-rose-500', 'ring-2', 'ring-rose-500/30');
      }
    });
  }
})();
