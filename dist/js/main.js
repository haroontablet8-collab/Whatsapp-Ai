/**
 * Consultants Clinic - Main Interactive Scripts
 * www.consultantsclinic.pk
 */

(function initPublicErrorReporter() {
  if (typeof window === 'undefined') return;
  const origFetch = window.fetch ? window.fetch.bind(window) : null;
  let lastKey = '';
  let lastAt = 0;

  function reportPublicError(payload) {
    if (!origFetch) return;
    try {
      const msg = String(payload && payload.message || '').slice(0, 400);
      if (!msg) return;
      const key = `${payload.status || 0}:${msg}`;
      const now = Date.now();
      if (key === lastKey && now - lastAt < 5000) return;
      lastKey = key;
      lastAt = now;
      origFetch('/api/client-errors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: payload.source || 'public-site',
          message: msg,
          stack: String(payload.stack || '').slice(0, 800),
          url: String(window.location.pathname || '/').slice(0, 250),
          status: Number(payload.status) || 0
        }),
        keepalive: true
      }).catch(() => {});
    } catch (_) {}
  }

  window.addEventListener('error', (event) => {
    reportPublicError({
      source: 'public-js',
      message: event.message || 'Uncaught script error',
      stack: event.error && event.error.stack ? event.error.stack : `${event.filename || ''}:${event.lineno || 0}:${event.colno || 0}`
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    reportPublicError({
      source: 'public-promise',
      message: reason && reason.message ? reason.message : String(reason || 'Unhandled promise rejection'),
      stack: reason && reason.stack ? reason.stack : ''
    });
  });

  if (origFetch) {
    window.fetch = function(input, init) {
      const urlStr = typeof input === 'string' ? input : (input && input.url) || '';
      const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      return origFetch(input, init).then((res) => {
        if (res && res.status >= 500 && !urlStr.includes('/api/client-errors')) {
          reportPublicError({
            source: 'public-fetch',
            message: `HTTP ${res.status} on ${method} ${urlStr}`,
            status: res.status
          });
        }
        return res;
      });
    };
  }
})();

document.addEventListener('DOMContentLoaded', () => {
  // 1. Mobile Menu Toggle
  const menuToggle = document.querySelector('[data-menu-toggle]');
  const mobileMenu = document.getElementById('mobile-menu');
  const menuOpenIcon = document.querySelector('[data-menu-open]');
  const menuClosedIcon = document.querySelector('[data-menu-closed]');

  if (menuToggle && mobileMenu) {
    menuToggle.addEventListener('click', () => {
      const isHidden = mobileMenu.classList.contains('hidden');
      if (isHidden) {
        mobileMenu.classList.remove('hidden');
        menuOpenIcon?.classList.remove('hidden');
        menuClosedIcon?.classList.add('hidden');
        menuToggle.setAttribute('aria-expanded', 'true');
      } else {
        mobileMenu.classList.add('hidden');
        menuOpenIcon?.classList.add('hidden');
        menuClosedIcon?.classList.remove('hidden');
        menuToggle.setAttribute('aria-expanded', 'false');
      }
    });

    // Close on clicking outside
    document.addEventListener('click', (e) => {
      if (!menuToggle.contains(e.target) && !mobileMenu.contains(e.target)) {
        mobileMenu.classList.add('hidden');
        menuOpenIcon?.classList.add('hidden');
        menuClosedIcon?.classList.remove('hidden');
        menuToggle.setAttribute('aria-expanded', 'false');
      }
    });
  }

  // 2. Doctor Poster & Profile Modal Controller (Native <dialog>)
  const doctorModal = document.getElementById('doctor-modal');
  const modalImg = document.getElementById('modal-doctor-poster');
  const modalName = document.getElementById('modal-doctor-name');
  const modalTitle = document.getElementById('modal-doctor-title');
  const modalHospital = document.getElementById('modal-doctor-hospital');
  const modalDetails = document.getElementById('modal-doctor-details');
  const modalTimings = document.getElementById('modal-doctor-timings');
  const modalWhatsAppBtn = document.getElementById('modal-whatsapp-btn');
  const modalAppointmentBtn = document.getElementById('modal-appointment-btn');
  const modalCallBtn = document.getElementById('modal-call-btn');
  const closeModalBtn = document.getElementById('close-doctor-modal');

  let lastPosterTrigger = null;
  let lastScheduleTrigger = null;

  function openDoctorPosterModalFromButton(btn) {
    if (!btn || !doctorModal) return;
    lastPosterTrigger = btn;
    const posterSrc = btn.getAttribute('data-doctor-poster');
    const name = btn.getAttribute('data-doctor-name') || '';
    const title = btn.getAttribute('data-doctor-title') || '';
    const hospital = btn.getAttribute('data-doctor-hospital') || '';
    const details = btn.getAttribute('data-doctor-details') || '';
    const phone = btn.getAttribute('data-doctor-phone') || '03210420707';
    const timings = btn.getAttribute('data-doctor-timings') || '7:00 PM – 9:00 PM Daily';
    const doctorId = btn.getAttribute('data-doctor-id') || '';

    if (modalImg && posterSrc) modalImg.src = posterSrc;
    if (modalName) modalName.textContent = name;
    if (modalTitle) modalTitle.textContent = title;
    if (modalHospital) modalHospital.textContent = hospital;
    if (modalDetails) modalDetails.textContent = details;
    if (modalTimings) modalTimings.textContent = timings;

    if (modalWhatsAppBtn) {
      const text = encodeURIComponent(`Hello, I would like to get info regarding ${name} at Consultants Clinic. My query: `);
      modalWhatsAppBtn.href = `https://wa.me/92${phone.replace(/^0+/, '').replace(/\s+/g, '')}?text=${text}`;
      modalWhatsAppBtn.textContent = `Talk with ${name}`;
    }

    if (modalAppointmentBtn) {
      const qs = new URLSearchParams();
      if (doctorId) qs.set('doctorId', doctorId);
      if (name) qs.set('doctor', name);
      modalAppointmentBtn.href = `appointment.html?${qs.toString()}`;
    }

    if (modalCallBtn) {
      modalCallBtn.href = `tel:${phone.replace(/\s+/g, '')}`;
      modalCallBtn.textContent = `Call ${phone}`;
    }

    if (typeof doctorModal.showModal === 'function') {
      doctorModal.showModal();
    } else {
      doctorModal.setAttribute('open', '');
      doctorModal.style.display = 'block';
    }
  }
  window.openDoctorPosterModal = openDoctorPosterModalFromButton;

  doctorModal?.addEventListener('close', () => {
    if (lastPosterTrigger && typeof lastPosterTrigger.focus === 'function') {
      lastPosterTrigger.focus();
      lastPosterTrigger = null;
    }
  });

  // Trigger buttons & image fallbacks (CSP-safe: zero inline handlers)
  document.querySelectorAll('img[data-fallback-src]').forEach((imgEl) => {
    imgEl.addEventListener('error', () => {
      const fallback = imgEl.getAttribute('data-fallback-src');
      if (fallback && !imgEl.dataset.fallbackApplied) {
        imgEl.dataset.fallbackApplied = '1';
        imgEl.src = fallback;
      }
    });
  });

  document.addEventListener('click', (event) => {
    const posterBtn = event.target.closest('[data-doctor-poster], [data-action="open-poster"]');
    if (posterBtn && !posterBtn.closest('#doctor-modal')) {
      event.preventDefault();
      openDoctorPosterModalFromButton(posterBtn);
      return;
    }

    const timingBtn = event.target.closest('[data-action="toggle-timing-dropdown"]');
    if (timingBtn) {
      window.toggleDoctorTimingDropdown(event, timingBtn, timingBtn.getAttribute('data-doctor-name') || '');
      return;
    }

    const schedBtn = event.target.closest('[data-action="open-weekly-schedule"]');
    if (schedBtn) {
      event.stopPropagation();
      lastScheduleTrigger = schedBtn;
      window.openDoctorWeeklySchedule(schedBtn.getAttribute('data-doctor-name') || '');
      return;
    }

    const closeSchedBtn = event.target.closest('[data-action="close-weekly-schedule"]');
    if (closeSchedBtn) {
      window.closeDoctorWeeklySchedule(lastScheduleTrigger);
      return;
    }

    const schedOverlay = document.getElementById('doctorWeeklyScheduleModal');
    if (schedOverlay && event.target === schedOverlay) {
      window.closeDoctorWeeklySchedule(lastScheduleTrigger);
      return;
    }

    const printBtn = event.target.closest('[data-action="print-slip"]');
    if (printBtn) {
      window.print();
      return;
    }

    const shareBtn = event.target.closest('[data-action="share-slip"]');
    if (shareBtn) {
      const ref = document.getElementById('confirm-booking-ref')?.textContent?.trim() || '';
      const patient = document.getElementById('confirm-patient-name')?.textContent?.trim() || '';
      const doctor = document.getElementById('confirm-doctor-name')?.textContent?.trim() || '';
      const date = document.getElementById('confirm-date')?.textContent?.trim() || '';
      const time = document.getElementById('confirm-allocated-time')?.textContent?.trim() || '';

      const shareText = `*Consultants Clinic - Confirmed Appointment Slip*\n\n` +
        `*Booking Ref:* ${ref}\n` +
        `*Patient:* ${patient}\n` +
        `*Consultant:* ${doctor}\n` +
        `*Date:* ${date}\n` +
        `*Allocated Slot:* ${time}\n` +
        `*Status:* Confirmed & Logged in Database\n\n` +
        `Consultants Clinic (Main Canal Road, Union Living, Lahore)\n` +
        `UAN: 0321 042 0707 • 0321-505-8-505\nhttps://www.consultantsclinic.pk`;

      if (navigator.share) {
        navigator.share({
          title: `Appointment Slip ${ref}`,
          text: shareText,
          url: 'https://www.consultantsclinic.pk'
        }).catch(() => {
          window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, '_blank', 'noopener,noreferrer');
        });
      } else {
        window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, '_blank', 'noopener,noreferrer');
      }
      return;
    }

    const closeSlipBtn = event.target.closest('[data-action="close-slip"]');
    if (closeSlipBtn) {
      const confirmDialog = document.getElementById('appointment-success-modal');
      if (confirmDialog && typeof confirmDialog.close === 'function') {
        confirmDialog.close();
      }
      return;
    }

    const deptBtn = event.target.closest('[data-dept-tab]');
    if (deptBtn && typeof window.selectDept === 'function') {
      event.preventDefault();
      window.selectDept(deptBtn.getAttribute('data-dept-tab'));
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      const schedModal = document.getElementById('doctorWeeklyScheduleModal');
      if (schedModal && !schedModal.classList.contains('hidden')) {
        window.closeDoctorWeeklySchedule(lastScheduleTrigger);
      }
    }
  });

  // Close modal via close button
  closeModalBtn?.addEventListener('click', () => {
    doctorModal?.close();
  });

  // Light dismiss on backdrop click (native dialog requirement)
  doctorModal?.addEventListener('click', (event) => {
    const rect = doctorModal.getBoundingClientRect();
    const isInDialog = (
      rect.top <= event.clientY &&
      event.clientY <= rect.top + rect.height &&
      rect.left <= event.clientX &&
      event.clientX <= rect.left + rect.width
    );
    if (!isInDialog) {
      doctorModal.close();
    }
  });

  // 3. Category Filter on Doctors Page
  const filterBtns = document.querySelectorAll('[data-filter-btn]');
  const doctorCards = document.querySelectorAll('[data-doctor-category]');

  if (filterBtns.length > 0 && doctorCards.length > 0) {
    function activateDoctorFilter(category) {
      if (!category) category = 'all';

      // Update active button state
      filterBtns.forEach((b) => {
        const bCat = b.getAttribute('data-filter-btn');
        if (bCat === category) {
          b.classList.add('bg-primary', 'text-white', 'border-primary');
          b.classList.remove('bg-white', 'text-primary', 'border-secondary');
        } else {
          b.classList.remove('bg-primary', 'text-white', 'border-primary');
          b.classList.add('bg-white', 'text-primary', 'border-secondary');
        }
      });

      // Show/Hide cards
      doctorCards.forEach((card) => {
        const cardCategories = card.getAttribute('data-doctor-category') || '';
        if (category === 'all' || cardCategories.includes(category)) {
          card.style.display = 'flex';
        } else {
          card.style.display = 'none';
        }
      });
    }

    filterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const category = btn.getAttribute('data-filter-btn');
        if (category !== 'all') {
          history.replaceState(null, '', `#${category}`);
        } else {
          history.replaceState(null, '', window.location.pathname);
        }
        activateDoctorFilter(category);
      });
    });

    // Check initial hash/query for doctors page
    const checkInitialDoctorCategory = () => {
      const rawHash = window.location.hash ? window.location.hash.substring(1).toLowerCase().trim() : '';
      const urlParams = new URLSearchParams(window.location.search);
      const catParam = urlParams.get('dept') || urlParams.get('category') || rawHash;

      if (catParam) {
        const validCategories = ['surgery', 'gastro', 'radiology', 'gynae', 'psychiatry', 'cardiology'];
        const matched = validCategories.find(c => catParam.includes(c));
        if (matched) {
          activateDoctorFilter(matched);
          return;
        }
      }
      activateDoctorFilter('all');
    };
    checkInitialDoctorCategory();
  }

  // 3b. Department Filter & Hash Router on Services / Specialty Page
  const deptFilterBtns = document.querySelectorAll('[data-dept-filter]');
  const deptCards = document.querySelectorAll('[data-dept-card]');

  if (deptFilterBtns.length > 0 && deptCards.length > 0) {
    function activateDepartment(dept, scrollIntoView = false) {
      if (!dept) dept = 'all';

      // Update button styling
      deptFilterBtns.forEach((btn) => {
        const bDept = btn.getAttribute('data-dept-filter');
        if (bDept === dept) {
          btn.classList.add('bg-primary', 'text-white', 'border-primary', 'shadow-sm');
          btn.classList.remove('bg-white', 'text-primary', 'border-secondary');
        } else {
          btn.classList.remove('bg-primary', 'text-white', 'border-primary', 'shadow-sm');
          btn.classList.add('bg-white', 'text-primary', 'border-secondary');
        }
      });

      let matchedCard = null;
      deptCards.forEach((card) => {
        const cardDept = card.getAttribute('data-dept-card');
        if (dept === 'all' || cardDept === dept) {
          card.style.display = 'block';
          if (cardDept === dept) matchedCard = card;
        } else {
          card.style.display = 'none';
        }
      });

      if (scrollIntoView) {
        setTimeout(() => {
          const target = (dept !== 'all' && matchedCard) ? matchedCard : (document.getElementById('services-container') || document.getElementById('services'));
          if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }, 50);
      }
    }

    deptFilterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const dept = btn.getAttribute('data-dept-filter');
        if (dept !== 'all') {
          history.replaceState(null, '', `#${dept}`);
        } else {
          history.replaceState(null, '', window.location.pathname);
        }
        activateDepartment(dept, true);
      });
    });

    const checkInitialServicesDepartment = () => {
      const rawHash = window.location.hash ? window.location.hash.substring(1).toLowerCase().trim() : '';
      const urlParams = new URLSearchParams(window.location.search);
      const deptParam = urlParams.get('dept') || rawHash;

      if (deptParam) {
        const validDepts = ['surgery', 'gastro', 'radiology', 'gynae', 'psychiatry', 'cardiology'];
        const matched = validDepts.find(d => deptParam.includes(d));
        if (matched) {
          activateDepartment(matched, true);
          return;
        }
      }
      activateDepartment('all', false);
    };

    checkInitialServicesDepartment();

    // Listen for hashchange events (back/forward navigation or clicking anchor links)
    window.addEventListener('hashchange', () => {
      const rawHash = window.location.hash ? window.location.hash.substring(1).toLowerCase().trim() : '';
      if (rawHash) {
        const validDepts = ['surgery', 'gastro', 'radiology', 'gynae', 'psychiatry', 'cardiology'];
        const matched = validDepts.find(d => rawHash.includes(d));
        if (matched) {
          activateDepartment(matched, true);
          return;
        }
      }
      activateDepartment('all', false);
    });
  }

  // 4. Appointment Form - Direct Database Reservation + Automated Slot Allocation
  function formatDateDMY(dateVal) {
    if (!dateVal) return '';
    if (typeof dateVal === 'string') {
      const s = dateVal.trim();
      if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) return s;
      const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) return `${m[3]}/${m[2]}/${m[1]}`;
    }
    const dt = dateVal instanceof Date ? dateVal : new Date(dateVal);
    if (!isNaN(dt.getTime())) {
      const d = String(dt.getDate()).padStart(2, '0');
      const mo = String(dt.getMonth() + 1).padStart(2, '0');
      const y = dt.getFullYear();
      return `${d}/${mo}/${y}`;
    }
    return String(dateVal);
  }
  window.formatDateDMY = formatDateDMY;

  function formatDateTimeDMY(d = new Date()) {
    const dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt.getTime())) return '';
    const day = String(dt.getDate()).padStart(2, '0');
    const month = String(dt.getMonth() + 1).padStart(2, '0');
    const year = dt.getFullYear();
    let hours = dt.getHours();
    const mins = String(dt.getMinutes()).padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12;
    const hoursStr = String(hours).padStart(2, '0');
    return `${day}/${month}/${year}, ${hoursStr}:${mins} ${ampm}`;
  }

  function formatTime12h(timeStr, fallback = '07:00 PM') {
    if (!timeStr || /Evening OPD Slot/i.test(timeStr)) return fallback;
    const s = String(timeStr).trim();
    const m12 = s.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (m12) {
      const h = parseInt(m12[1], 10);
      const m = m12[2];
      const ap = m12[3].toUpperCase();
      return `${String(h).padStart(2, '0')}:${m} ${ap}`;
    }
    const m24 = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (m24) {
      let h = parseInt(m24[1], 10);
      const m = m24[2];
      const ap = h >= 12 ? 'PM' : 'AM';
      h = h % 12 || 12;
      return `${String(h).padStart(2, '0')}:${m} ${ap}`;
    }
    return fallback;
  }

  const appointmentForm = document.getElementById('appointment-form');
  if (appointmentForm) {
    const dateInput = document.getElementById('appointment_date_input') || appointmentForm.querySelector('input[name="appointment_date"]');
    const doctorSelect = appointmentForm.querySelector('select[name="selected_doctor"]');
    const submitBtn = document.getElementById('appointment-submit-btn') || appointmentForm.querySelector('button[type="submit"]');
    const btnTextSpan = document.getElementById('submit-btn-text') || (submitBtn ? submitBtn.querySelector('span') : null);
    const btnSpinner = document.getElementById('submit-btn-spinner');
    const btnIcon = document.getElementById('submit-btn-icon');
    const dateSpinner = document.getElementById('date-check-spinner');
    const dateStatusBox = document.getElementById('date-status-box');

    let latestAvailableSlots = [];

    // Set minimum date to today (Asia/Karachi timezone) and keep DD/MM/YYYY display
    const dateDisplay = document.getElementById('appointment_date_display');
    const syncDateDisplay = () => {
      if (!dateInput || !dateDisplay) return;
      const val = String(dateInput.value || '').trim();
      const m = val.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      dateDisplay.textContent = m ? `${m[3]}/${m[2]}/${m[1]}` : 'DD/MM/YYYY';
    };
    if (dateInput) {
      const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
      dateInput.min = todayStr;
      if (!dateInput.value) dateInput.value = todayStr;
      syncDateDisplay();
      dateInput.addEventListener('change', syncDateDisplay);
      dateInput.addEventListener('input', syncDateDisplay);
    }

    // Auto-select doctor from URL parameter
    const urlParams = new URLSearchParams(window.location.search);
    const doctorParam = urlParams.get('doctor');
    if (doctorParam && doctorSelect) {
      let matched = false;
      for (let option of doctorSelect.options) {
        if (option.value.toLowerCase().includes(doctorParam.toLowerCase()) || 
            option.text.toLowerCase().includes(doctorParam.toLowerCase())) {
          option.selected = true;
          matched = true;
          break;
        }
      }
      if (!matched && doctorParam.trim()) {
        const opt = document.createElement('option');
        opt.value = doctorParam;
        opt.textContent = `${doctorParam} – Consultant Specialist`;
        opt.selected = true;
        doctorSelect.appendChild(opt);
      }
      setTimeout(() => {
        try {
          appointmentForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (e) {}
      }, 250);
    }

    // Live Date & Full-Day Booking Verification
    let isFullyBookedDay = false;
    async function checkDateAvailability() {
      if (!dateInput || !dateInput.value) return;
      const dateVal = dateInput.value;
      const doctorVal = doctorSelect ? doctorSelect.value : '';

      // Check Sunday (Mon-Sat doctors closed on Sunday; Dr. Safia Ashraf operates 4-7 PM Daily)
      const parts = dateVal.split('-').map(Number);
      if (parts.length === 3 && !/safia/i.test(doctorVal)) {
        const dayOfWeek = new Date(parts[0], parts[1] - 1, parts[2]).getDay();
        if (dayOfWeek === 0) {
          isFullyBookedDay = true;
          latestAvailableSlots = [];
          dateInput.classList.remove('border-secondary', 'border-emerald-500', 'bg-emerald-50/30');
          dateInput.classList.add('border-rose-500', 'bg-rose-50/50');
          if (dateStatusBox) {
            dateStatusBox.innerHTML = `
              <p class="text-rose-600 font-bold flex items-center gap-1.5">
                <svg class="w-4 h-4 shrink-0 text-rose-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                <span>Doctor is not available today. Please select another date.</span>
              </p>`;
          }
          if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.classList.add('opacity-50', 'pointer-events-none');
            if (btnTextSpan) btnTextSpan.textContent = 'Doctor Not Available Today – Choose Another Date';
          }
          return;
        }
      }

      // Check availability against database
      if (dateSpinner) dateSpinner.classList.remove('hidden');
      try {
        const query = new URLSearchParams({ date: dateVal });
        if (doctorVal) query.append('doctor', doctorVal);
        const res = await fetch(`/api/available-slots?${query.toString()}`);
        const data = await res.json().catch(() => ({}));

        if (dateSpinner) dateSpinner.classList.add('hidden');

        const availableSlots = Array.isArray(data.availableSlots) ? data.availableSlots : [];
        if (data.isFullyBooked || data.isClosed || Boolean(data.isOnLeave) || availableSlots.length === 0) {
          isFullyBookedDay = true;
          latestAvailableSlots = [];
          dateInput.classList.remove('border-secondary', 'border-emerald-500', 'bg-emerald-50/30');
          dateInput.classList.add('border-rose-500', 'bg-rose-50/50');
          const reasonMsg = 'Doctor is not available today. Please select another date.';
          if (dateStatusBox) {
            dateStatusBox.innerHTML = `
              <p class="text-rose-600 font-bold flex items-center gap-1.5">
                <svg class="w-4 h-4 shrink-0 text-rose-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                <span>${reasonMsg}</span>
              </p>`;
          }
          if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.classList.add('opacity-50', 'pointer-events-none');
            if (btnTextSpan) btnTextSpan.textContent = 'Doctor Not Available Today – Choose Another Date';
          }
        } else {
          isFullyBookedDay = false;
          latestAvailableSlots = availableSlots;
          dateInput.classList.remove('border-secondary', 'border-rose-500', 'bg-rose-50/50');
          dateInput.classList.add('border-emerald-500', 'bg-emerald-50/30');
          const count = data.availableCount || availableSlots.length;
          const earliest12h = formatTime12h(availableSlots[0]);
          if (dateStatusBox) {
            dateStatusBox.innerHTML = `
              <p class="text-emerald-700 font-semibold flex items-center gap-1.5">
                <svg class="w-4 h-4 shrink-0 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                <span>Slots available! (${count} open slots). Earliest available slot: <strong>${earliest12h}</strong> (auto-assigned).</span>
              </p>`;
          }
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.classList.remove('opacity-50', 'pointer-events-none');
            if (btnTextSpan) btnTextSpan.textContent = 'Confirm & Book Appointment Directly';
          }
        }
      } catch (e) {
        if (dateSpinner) dateSpinner.classList.add('hidden');
      }
    }

    if (dateInput) {
      dateInput.addEventListener('change', checkDateAvailability);
      dateInput.addEventListener('input', checkDateAvailability);
    }
    if (doctorSelect) {
      doctorSelect.addEventListener('change', checkDateAvailability);
    }

    // Run initial availability check on page load
    setTimeout(checkDateAvailability, 300);

    // Form Submission: Immediate Button Feedback & Anti-Double-Click Guard
    let isSubmitting = false;

    appointmentForm.addEventListener('submit', async (e) => {
      e.preventDefault();

      if (isSubmitting || isFullyBookedDay) {
        return;
      }
      isSubmitting = true;

      // Instant tactile & visual feedback (zero lag)
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.classList.add('opacity-80', 'pointer-events-none');
        if (btnSpinner) btnSpinner.classList.remove('hidden');
        if (btnIcon) btnIcon.classList.add('hidden');
        if (btnTextSpan) btnTextSpan.textContent = 'Reserving Your Slot Directly in Database...';
      }

      const formData = new FormData(appointmentForm);
      const name = (formData.get('patient_name') || '').toString().trim();
      const phone = (formData.get('patient_phone') || '').toString().trim();
      const doctor = (formData.get('selected_doctor') || '').toString().trim();
      const selectedOpt = doctorSelect && doctorSelect.selectedOptions ? doctorSelect.selectedOptions[0] : null;
      const doctorId = (selectedOpt && selectedOpt.getAttribute('data-doctor-id')) || '';
      const privacyCheckbox = document.getElementById('bookingPrivacyConsent');
      const statusBanner = document.getElementById('booking-status-banner');
      if (statusBanner) statusBanner.classList.add('hidden');
      const service = 'Consultation';
      const date = (formData.get('appointment_date') || '').toString().trim();
      const notes = (formData.get('notes') || '').toString().trim() || 'None';
      const chosenSlot = latestAvailableSlots.length > 0 ? formatTime12h(latestAvailableSlots[0]) : '07:00 PM';

      function showBookingError(msg) {
        if (statusBanner) {
          statusBanner.textContent = msg;
          statusBanner.classList.remove('hidden');
          statusBanner.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        } else {
          alert(msg);
        }
      }

      if (privacyCheckbox && !privacyCheckbox.checked) {
        isSubmitting = false;
        showBookingError('Please acknowledge the Privacy Policy and Terms of Medical Care before confirming your appointment.');
        return;
      }

      function resetButtonState() {
        isSubmitting = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.classList.remove('opacity-80', 'pointer-events-none');
          if (btnSpinner) btnSpinner.classList.add('hidden');
          if (btnIcon) btnIcon.classList.remove('hidden');
          if (btnTextSpan) btnTextSpan.textContent = 'Confirm & Book Appointment Directly';
        }
      }

      // Submit directly to database backend (optimistic immediate response)
      let bookingResult = null;
      try {
        const apiRes = await fetch('/api/appointments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            patientName: name,
            patientPhone: phone,
            doctorId: doctorId || undefined,
            doctorName: doctor.replace(/\s*\(.+?\)\s*$/, ''),
            appointmentDate: date,
            appointment_time: chosenSlot,
            appointmentTime: chosenSlot,
            service,
            notes,
            privacyAccepted: Boolean(privacyCheckbox ? privacyCheckbox.checked : true),
            source: 'web_form',
            channel: 'website'
          })
        });

        bookingResult = await apiRes.json().catch(() => ({}));
        if (!apiRes.ok || !bookingResult.success) {
          resetButtonState();
          showBookingError(bookingResult.error || 'Unable to reserve appointment slot. Please try another date or contact reception.');
          return;
        }
      } catch (err) {
        resetButtonState();
        showBookingError('Network or connection error. Please contact clinic reception directly: 0321 042 0707');
        return;
      }

      resetButtonState();

      const rawAllocated = bookingResult.allocatedTime || 
        bookingResult.appointment_time || 
        (bookingResult.appointment && (bookingResult.appointment.allocatedTime || bookingResult.appointment.appointment_time)) || 
        chosenSlot || 
        '07:00 PM';
      const confirmedTime = formatTime12h(rawAllocated, chosenSlot || '07:00 PM');
      const bookingRef = bookingResult.bookingRef || 
        (bookingResult.appointment && (bookingResult.appointment.booking_ref || bookingResult.appointment.bookingRef)) || 
        'CC-CONFIRMED';
      const formattedDate = formatDateDMY(date);
      const formattedIssueDate = formatDateTimeDMY(new Date());

      const waMessage = `*Appointment Confirmation - Consultants Clinic*\n\n` +
        `*Booking Reference:* ${bookingRef}\n` +
        `*Patient Name:* ${name}\n` +
        `*Phone:* ${phone}\n` +
        `*Doctor:* ${doctor}\n` +
        `*Date:* ${formattedDate}\n` +
        `*Allocated Consultation Slot:* ${confirmedTime}\n` +
        `*Status:* Confirmed & Logged in Database\n\n` +
        `Consultants Clinic (Main Canal Road, Lahore)\n` +
        `www.consultantsclinic.pk`;

      const waUrl = `https://wa.me/923210420707?text=${encodeURIComponent(waMessage)}`;

      // Show official confirmation voucher dialog directly to patient
      const confirmDialog = document.getElementById('appointment-success-modal');
      if (confirmDialog) {
        const pName = document.getElementById('confirm-patient-name');
        if (pName) pName.textContent = name;
        const pPhone = document.getElementById('confirm-patient-phone');
        if (pPhone) pPhone.textContent = phone;
        const dName = document.getElementById('confirm-doctor-name');
        if (dName) dName.textContent = doctor;
        const cDate = document.getElementById('confirm-date');
        if (cDate) cDate.textContent = formattedDate;
        const timeBadge = document.getElementById('confirm-allocated-time');
        if (timeBadge) timeBadge.textContent = confirmedTime;
        const formattedRef = bookingRef.startsWith('#') ? bookingRef : `#${bookingRef}`;
        const refBadge = document.getElementById('confirm-booking-ref');
        if (refBadge) refBadge.textContent = formattedRef;
        const issueDate = document.getElementById('confirm-issue-date');
        if (issueDate) {
          issueDate.textContent = formattedIssueDate;
        }
        const secCode = document.getElementById('confirm-security-code');
        if (secCode) {
          secCode.textContent = `${formattedRef}-VERIFIED`;
        }
        const waLink = document.getElementById('send-wa-confirm-btn');
        if (waLink) waLink.href = waUrl;

        confirmDialog.showModal();
        appointmentForm.reset();
        if (dateInput) {
          const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
          dateInput.value = todayStr;
        }
        setTimeout(checkDateAvailability, 150);
      } else {
        alert(`Appointment successfully confirmed in clinic database!\nReference: ${bookingRef}\nDate: ${formattedDate}\nAllocated Time: ${confirmedTime}`);
        appointmentForm.reset();
      }
    });
  }

  // 4b. Ensure all authentic clinic doctors remain permanently visible
  const doctorsGrid = document.getElementById('doctors-grid');
  const homeDoctorsGrid = document.getElementById('home-doctors-grid');
  [doctorsGrid, homeDoctorsGrid].forEach(grid => {
    if (!grid) return;
    Array.from(grid.children).forEach(card => {
      card.style.display = '';
    });
  });

  // 5. Contact Form Handler - Send Inquiry via WhatsApp
  const contactForm = document.getElementById('contact-form');
  if (contactForm) {
    contactForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const formData = new FormData(contactForm);
      const name = (formData.get('full_name') || '').toString().trim();
      const phone = (formData.get('phone_number') || '').toString().trim();
      const email = (formData.get('email_address') || '').toString().trim() || 'Not provided';
      const inquiryType = (formData.get('inquiry_type') || '').toString().trim() || 'General Inquiry';
      const message = (formData.get('message') || '').toString().trim() || 'No specific details provided';

      const waMessage = `*New Contact Inquiry - Consultants Clinic*\n\n` +
        `*Name:* ${name}\n` +
        `*Phone:* ${phone}\n` +
        `*Email:* ${email}\n` +
        `*Department/Inquiry:* ${inquiryType}\n` +
        `*Message/Details:* ${message}\n\n` +
        `Sent via www.consultantsclinic.pk`;

      const waUrl = `https://wa.me/923210420707?text=${encodeURIComponent(waMessage)}`;

      const safeName = String(name || '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      }[c]));
      const successMsg = document.getElementById('contact-success-msg');
      if (successMsg) {
        successMsg.innerHTML = `✓ Thank you, <strong>${safeName}</strong>! Opening WhatsApp to send your inquiry... <br class="my-1" />` +
          `<a href="${encodeURI(waUrl)}" target="_blank" rel="noopener noreferrer" class="underline font-bold text-emerald-900 hover:text-emerald-700 inline-flex items-center gap-1 mt-1">` +
          `Click here if WhatsApp didn't open automatically &rarr;</a>`;
        successMsg.classList.remove('hidden');
      }

      // Open WhatsApp in new tab / application
      window.open(waUrl, '_blank');

      // Reset form fields
      contactForm.reset();
    });
  }

  // 6. Newsletter Subscription Handler
  const newsletterForm = document.getElementById('newsletter-form');
  if (newsletterForm) {
    newsletterForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const emailInput = newsletterForm.querySelector('input[type="email"]');
      const feedback = document.getElementById('newsletter-feedback');
      if (emailInput && feedback) {
        feedback.textContent = 'Thank you for subscribing to Consultants Clinic health updates!';
        feedback.classList.remove('hidden');
        emailInput.value = '';
        setTimeout(() => feedback.classList.add('hidden'), 4000);
      }
    });
  }

  // 7. Respect reduced-motion preferences with native smooth scroll (zero external unpinned scripts)
  initLenisSmoothScroll();

  // 8. Icons already inline SVG; keep zero external script injection for strict CSP
  initLucideIcons();

  // 9. Departments Page Tab & Deep Link Controller (replaces inline scripts in services.html)
  if (document.querySelectorAll('.dept-tab-btn').length > 0 && document.querySelectorAll('.dept-section').length > 0) {
    const params = new URLSearchParams(window.location.search);
    let deptParam = params.get('dept');
    if (!deptParam && window.location.hash) {
      deptParam = window.location.hash.replace('#dept-', '').replace('#', '');
    }
    if (deptParam) {
      const cleanDept = deptParam.toLowerCase().trim();
      if (['gastroenterology', 'surgery', 'radiology', 'gynaecology', 'cardiology', 'psychiatry'].includes(cleanDept)) {
        window.selectDept(cleanDept);
      }
    }
  }
});

window.selectDept = function(deptId) {
  const allTabs = document.querySelectorAll('.dept-tab-btn');
  const allSections = document.querySelectorAll('.dept-section');

  allTabs.forEach((btn) => {
    const id = btn.getAttribute('data-dept-tab');
    const isActive = id === deptId;
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    if (isActive) {
      btn.className = 'dept-tab-btn px-4 py-2 rounded-full text-xs font-bold transition-all whitespace-nowrap bg-primary text-white shadow-xs';
    } else {
      btn.className = 'dept-tab-btn px-4 py-2 rounded-full text-xs font-bold transition-all whitespace-nowrap bg-secondary/30 text-primary hover:bg-secondary/60';
    }
  });

  if (deptId === 'all') {
    allSections.forEach((sec) => { sec.style.display = 'block'; });
    if (window.location.pathname.includes('services')) {
      window.history.replaceState(null, '', 'services.html');
    }
  } else {
    allSections.forEach((sec) => {
      if (sec.id === 'dept-' + deptId) {
        sec.style.display = 'block';
        sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        sec.style.display = 'none';
      }
    });
    if (window.location.pathname.includes('services')) {
      window.history.replaceState(null, '', 'services.html?dept=' + encodeURIComponent(deptId));
    }
  }
};

function initLenisSmoothScroll() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.documentElement.style.scrollBehavior = 'auto';
  }
}

function initLucideIcons() {
  // No-op: inline accessible SVGs are used throughout to guarantee strict script-src 'self' CSP compliance.
}

/* ========================================================================== */
/* DOCTOR WEEKLY SCHEDULE POPUP & LIVE DIRECTORY SYNC                        */
/* ========================================================================== */
window.__DOCTOR_SCHEDULES = {};

const DAYS_ORDER = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_LABELS = {
  'Mon': 'Monday',
  'Tue': 'Tuesday',
  'Wed': 'Wednesday',
  'Thu': 'Thursday',
  'Fri': 'Friday',
  'Sat': 'Saturday',
  'Sun': 'Sunday'
};

function doctorMatchesPublic(nameA, nameB) {
  const a = String(nameA || '').toLowerCase().trim();
  const b = String(nameB || '').toLowerCase().trim();
  if (!a || !b) return false;
  if (a === b) return true;
  const cleanA = a.replace(/^(prof\.?\s*)?dr\.?\s+/i, '').replace(/\(.+?\)/g, '').trim();
  const cleanB = b.replace(/^(prof\.?\s*)?dr\.?\s+/i, '').replace(/\(.+?\)/g, '').trim();
  const tokA = cleanA.split(/\s+/).pop();
  const tokB = cleanB.split(/\s+/).pop();
  return cleanA === cleanB || (tokA && tokA.length > 2 && cleanB.includes(tokA)) || (tokB && tokB.length > 2 && cleanA.includes(tokB));
}

window.openDoctorWeeklySchedule = function(docName) {
  const modal = document.getElementById('doctorWeeklyScheduleModal');
  if (!modal) return;

  const doc = window.__DOCTOR_SCHEDULES[docName] ||
    Object.values(window.__DOCTOR_SCHEDULES).find(d => doctorMatchesPublic(d.name, docName)) ||
    { name: docName, specialty: 'Consultant Specialist', timings: /safia/i.test(docName) ? '4:00 PM – 7:00 PM Daily' : 'Mon–Sat 7:00 PM – 9:00 PM' };

  const nameEl = document.getElementById('schedDocName');
  const specEl = document.getElementById('schedDocSpecialty');
  const bookBtn = document.getElementById('schedBookBtn');
  const rowsContainer = document.getElementById('weeklyScheduleRows');

  if (nameEl) nameEl.textContent = doc.name || docName;
  if (specEl) specEl.textContent = `${doc.specialty || 'Consultant Specialist'} ${doc.hospital ? '· ' + doc.hospital : ''}`;
  if (bookBtn) bookBtn.href = `appointment.html?doctor=${encodeURIComponent(doc.name || docName)}`;

  if (rowsContainer) {
    const hours = doc.clinicHours || {};
    
  const isSafia = /safia/i.test(doc.name || docName);
  const defaultHours = isSafia
    ? {
        'Mon': { isOpen: true, start: '4:00 PM', end: '7:00 PM' },
        'Tue': { isOpen: true, start: '4:00 PM', end: '7:00 PM' },
        'Wed': { isOpen: true, start: '4:00 PM', end: '7:00 PM' },
        'Thu': { isOpen: true, start: '4:00 PM', end: '7:00 PM' },
        'Fri': { isOpen: true, start: '4:00 PM', end: '7:00 PM' },
        'Sat': { isOpen: true, start: '4:00 PM', end: '7:00 PM' },
        'Sun': { isOpen: true, start: '4:00 PM', end: '7:00 PM' }
      }
    : {
        'Mon': { isOpen: true, start: '7:00 PM', end: '9:00 PM' },
        'Tue': { isOpen: true, start: '7:00 PM', end: '9:00 PM' },
        'Wed': { isOpen: true, start: '7:00 PM', end: '9:00 PM' },
        'Thu': { isOpen: true, start: '7:00 PM', end: '9:00 PM' },
        'Fri': { isOpen: true, start: '7:00 PM', end: '9:00 PM' },
        'Sat': { isOpen: true, start: '7:00 PM', end: '9:00 PM' },
        'Sun': { isOpen: false, start: '', end: '' }
      };

    rowsContainer.innerHTML = DAYS_ORDER.map(dayKey => {
      const dayData = hours[dayKey] || defaultHours[dayKey];
      const dayLabel = DAY_LABELS[dayKey] || dayKey;
      
      let badgeHtml = '';
      let timeText = '';

      if (dayData.isOnLeave || dayData.onLeave) {
        badgeHtml = '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200">On Leave</span>';
        timeText = '<span class="text-amber-700 font-semibold italic">Leave</span>';
      } else if (dayData.isOpen === false) {
        badgeHtml = '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200">Closed</span>';
        timeText = '<span class="text-slate-400 font-medium">Closed</span>';
      } else {
        badgeHtml = '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">Open</span>';
        const tStart = dayData.start || '7:00 PM';
        const tEnd = dayData.end || '9:00 PM';
        timeText = `<span class="font-bold text-slate-800">${tStart} – ${tEnd}</span>`;
        if (dayData.hasEvening && dayData.eveStart && dayData.eveEnd) {
          timeText += `<br><span class="text-[10px] text-slate-500 font-medium">${dayData.eveStart} – ${dayData.eveEnd}</span>`;
        }
      }

      return `
        <div class="flex items-center justify-between p-2.5 rounded-xl border border-secondary/30 bg-background/50 hover:bg-secondary/10 transition">
          <div class="flex items-center gap-2">
            <span class="w-2 h-2 rounded-full ${dayData.isOpen !== false && !dayData.isOnLeave ? 'bg-emerald-500' : 'bg-slate-300'}"></span>
            <span class="font-bold text-slate-800">${dayLabel}</span>
          </div>
          <div class="text-right flex items-center gap-2">
            <span class="text-xs">${timeText}</span>
            ${badgeHtml}
          </div>
        </div>
      `;
    }).join('');
  }

  modal.classList.remove('hidden');
  modal.style.display = 'flex';
};

window.closeDoctorWeeklySchedule = function(restoreFocusTarget) {
  const modal = document.getElementById('doctorWeeklyScheduleModal');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
  if (restoreFocusTarget && typeof restoreFocusTarget.focus === 'function') {
    restoreFocusTarget.focus();
  }
};

window.toggleDoctorTimingDropdown = function(event, btnEl, docName) {
  if (event) {
    event.stopPropagation();
    event.preventDefault();
  }
  const container = btnEl.closest('.doctor-timing-dropdown');
  if (!container) return;
  const menu = container.querySelector('.doctor-dropdown-menu');
  const chevron = container.querySelector('.doc-chevron');
  if (!menu) return;

  const isCurrentlyOpen = !menu.classList.contains('hidden');

  // Close all open doctor dropdowns first
  document.querySelectorAll('.doctor-timing-dropdown .doctor-dropdown-menu').forEach(m => m.classList.add('hidden'));
  document.querySelectorAll('.doctor-timing-dropdown .doc-chevron').forEach(c => c.classList.remove('rotate-180'));

  if (!isCurrentlyOpen) {
    menu.classList.remove('hidden');
    if (chevron) chevron.classList.add('rotate-180');
  }
};

document.addEventListener('click', (e) => {
  if (!e.target.closest('.doctor-timing-dropdown')) {
    document.querySelectorAll('.doctor-timing-dropdown .doctor-dropdown-menu').forEach(m => m.classList.add('hidden'));
    document.querySelectorAll('.doctor-timing-dropdown .doc-chevron').forEach(c => c.classList.remove('rotate-180'));
  }
});

async function syncPublicDoctorsDirectory() {
  try {
    let res = await fetch('/api/public/clinic');
    if (!res.ok) res = await fetch('/api/doctors');
    if (!res.ok) return;
    const data = await res.json();
    if (!data || !Array.isArray(data.doctors)) return;
    window.__PUBLIC_CLINIC_DATA = data;

    // 1. Hydrate shared clinic details, contact numbers, fees, and discounts
    const cInfo = data.clinic || null;
    if (cInfo) {
      document.querySelectorAll('[data-clinic-name]').forEach(el => { el.textContent = cInfo.name || el.textContent; });
      document.querySelectorAll('[data-clinic-address]').forEach(el => { el.textContent = cInfo.address || el.textContent; });
      document.querySelectorAll('[data-clinic-opd-hours]').forEach(el => { el.textContent = cInfo.opdHours || el.textContent; });
      document.querySelectorAll('[data-clinic-specialist-hours]').forEach(el => { el.textContent = cInfo.specialistHours || el.textContent; });
      document.querySelectorAll('[data-clinic-tel]').forEach(el => {
        if (cInfo.primaryPhone) el.textContent = cInfo.primaryPhone;
        if (cInfo.primaryPhoneRaw) el.setAttribute('href', `tel:${cInfo.primaryPhoneRaw}`);
      });
      document.querySelectorAll('[data-clinic-fee]').forEach(el => {
        if (cInfo.formattedFee) el.textContent = cInfo.formattedFee;
      });
      document.querySelectorAll('[data-clinic-net-fee]').forEach(el => {
        if (cInfo.formattedNetWebFee) el.textContent = cInfo.formattedNetWebFee;
      });
      document.querySelectorAll('[data-clinic-discount]').forEach(el => {
        if (cInfo.webDiscountPercent && cInfo.webDiscountCode) {
          el.textContent = `${cInfo.webDiscountPercent}% online booking discount (Code: ${cInfo.webDiscountCode})`;
        }
      });
    }

    const activeDoctors = data.doctors.filter(d => d && d.name);

    // 2. Rebuild booking <select name="selected_doctor"> strictly from active catalog
    const doctorSelect = document.querySelector('select[name="selected_doctor"]');
    if (doctorSelect && activeDoctors.length > 0) {
      const urlParams = new URLSearchParams(window.location.search);
      const paramDoc = urlParams.get('doctor') || urlParams.get('doctorId') || doctorSelect.value;

      doctorSelect.innerHTML = '';
      const defaultOpt = document.createElement('option');
      defaultOpt.value = '';
      defaultOpt.textContent = '-- Choose Consultant --';
      doctorSelect.appendChild(defaultOpt);

      activeDoctors.forEach(doc => {
        const option = document.createElement('option');
        option.value = doc.name;
        option.setAttribute('data-doctor-id', doc.id || doc.canonicalId || '');
        const feeNote = doc.formattedFee ? ` (${doc.formattedFee})` : '';
        option.textContent = `${doc.name} – ${doc.specialty || 'Consultant'}${feeNote}`;
        if (paramDoc && (
          paramDoc === doc.id ||
          paramDoc === doc.canonicalId ||
          doctorMatchesPublic(paramDoc, doc.name)
        )) {
          option.selected = true;
        }
        doctorSelect.appendChild(option);
      });
    }

    // 3. Synchronize index.html cards (update active details, hide removed/disabled doctors)
    const publicArticles = document.querySelectorAll('#doctors-grid article');
    publicArticles.forEach(art => {
      const h3 = art.querySelector('h3');
      const cardId = art.getAttribute('data-doctor-id') || '';
      const artDocName = h3 ? h3.textContent.trim() : '';
      const matched = activeDoctors.find(d =>
        (cardId && (d.id === cardId || d.canonicalId === cardId)) ||
        doctorMatchesPublic(artDocName, d.name)
      );
      if (!matched) {
        art.style.display = 'none';
        art.setAttribute('aria-hidden', 'true');
      } else {
        art.style.display = '';
        art.removeAttribute('aria-hidden');
        if (h3 && matched.name && h3.textContent.trim() !== matched.name) {
          h3.textContent = matched.name;
        }
        const specP = art.querySelector('[data-doctor-specialty]');
        if (specP && matched.specialty) specP.textContent = matched.specialty;
      }
    });

    // 4. Synchronize services.html faculty cards (update details, hide removed/disabled doctors)
    document.querySelectorAll('[data-service-doctor-card]').forEach(card => {
      const cardRef = card.getAttribute('data-doctor-id') || card.getAttribute('data-doctor-name') || '';
      const matched = activeDoctors.find(d =>
        d.id === cardRef || d.canonicalId === cardRef || doctorMatchesPublic(cardRef, d.name)
      );
      if (!matched) {
        card.style.display = 'none';
        card.setAttribute('aria-hidden', 'true');
      } else {
        card.style.display = '';
        card.removeAttribute('aria-hidden');
        const heading = card.querySelector('h4');
        if (heading && matched.name) heading.textContent = matched.name;
      }
    });

    // Ensure zero time text remains anywhere inside any visible .doctor-timing-badge or dropdown banner
    const deptPillsContainer = document.getElementById('public-departments-pills');
    const activeDeptsList = Array.isArray(data.departments) ? data.departments.filter(d => d && d.is_active !== false) : [];
    const escHtml = (s) => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    if (deptPillsContainer && activeDeptsList.length > 0) {
      deptPillsContainer.innerHTML = activeDeptsList
        .map(d => `<a class="px-3.5 py-1.5 rounded-full bg-secondary/30 text-primary hover:bg-primary hover:text-white transition-all" href="services.html?dept=${encodeURIComponent(d.id || '')}">${escHtml(d.shortName || d.name)}</a>`)
        .join('');
    }
    const deptGridContainer = document.getElementById('public-departments-grid');
    if (deptGridContainer && activeDeptsList.length > 0) {
      const existingGridHrefs = new Set(
        Array.from(deptGridContainer.querySelectorAll('a[href*="services.html?dept="]'))
          .map(a => (a.getAttribute('href') || '').split('dept=')[1] || '')
      );
      activeDeptsList.forEach(d => {
        if (!d.id || existingGridHrefs.has(d.id)) return;
        const card = document.createElement('div');
        card.className = 'p-6 rounded-2xl bg-white border border-secondary/60 shadow-xs hover:shadow-md transition space-y-3 flex flex-col justify-between';
        card.innerHTML = `
          <div class="space-y-2">
            <span class="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-teal-50 text-teal-900 border border-teal-200 inline-block">${escHtml(d.badge || d.name)}</span>
            <h4 class="text-base font-serif font-bold text-primary">${escHtml(d.name)}</h4>
            <p class="text-xs text-primary/75 leading-relaxed">${escHtml(d.description || 'Specialized clinical care.')}</p>
          </div>
          <div class="pt-3 border-t border-secondary/40 flex items-center justify-between">
            <div>
              <span class="text-[10px] font-bold uppercase text-primary/50 block">Department</span>
              <span class="text-xs font-bold text-primary">Consultants Clinic</span>
            </div>
            <a href="services.html?dept=${encodeURIComponent(d.id)}" class="px-3 py-1.5 rounded-lg bg-secondary/40 text-primary text-[11px] font-bold hover:bg-primary hover:text-white transition">View &rarr;</a>
          </div>
        `;
        deptGridContainer.appendChild(card);
      });
    }
    const deptTabBar = document.getElementById('deptTabBar');
    if (deptTabBar && activeDeptsList.length > 0) {
      activeDeptsList.forEach(d => {
        if (!d.id) return;
        if (!deptTabBar.querySelector(`[data-dept-tab="${CSS.escape(d.id)}"]`)) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute('data-dept-tab', d.id);
          btn.className = 'dept-tab-btn px-4 py-2 rounded-full text-xs font-bold transition-all whitespace-nowrap bg-secondary/30 text-primary hover:bg-secondary/60';
          btn.textContent = d.name;
          deptTabBar.appendChild(btn);
        }
        if (!document.getElementById(`dept-${d.id}`)) {
          const mainEl = document.querySelector('main') || deptTabBar.closest('div.sticky')?.nextElementSibling;
          if (mainEl) {
            const sec = document.createElement('section');
            sec.id = `dept-${d.id}`;
            sec.className = 'dept-section bg-white rounded-3xl border border-secondary/60 shadow-sm p-6 sm:p-8 space-y-4';
            sec.innerHTML = `
              <div class="flex flex-wrap items-center justify-between gap-3 border-b border-secondary/40 pb-4">
                <div>
                  <span class="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-teal-50 text-teal-900 border border-teal-200 inline-block mb-2">${escHtml(d.badge || d.name)}</span>
                  <h2 class="text-2xl font-serif font-bold text-primary">${escHtml(d.name)}</h2>
                </div>
                <a href="appointment.html" class="px-4 py-2 rounded-full bg-primary text-white text-xs font-bold hover:bg-primary-light transition">Book Consultation</a>
              </div>
              <p class="text-sm text-primary/80 leading-relaxed">${escHtml(d.description || 'Specialized clinical care.')}</p>
            `;
            mainEl.appendChild(sec);
          }
        }
      });
    }
    document.querySelectorAll('.doctor-timing-badge').forEach(btn => {
      btn.querySelectorAll('.doc-badge-sep, .doc-badge-time').forEach(el => el.remove());
    });
    document.querySelectorAll('.doc-dropdown-time-text').forEach(el => el.remove());

    data.doctors.forEach(doc => {
      if (!doc || !doc.name) return;
      window.__DOCTOR_SCHEDULES[doc.name] = doc;

      // Find cards on public website matching doctor
      const articles = document.querySelectorAll('#doctors-grid article');
      articles.forEach(art => {
        const h3 = art.querySelector('h3');
        const artDocName = h3 ? h3.textContent.trim() : '';
        if (doctorMatchesPublic(artDocName, doc.name)) {
          const badgeBtn = art.querySelector('.doctor-timing-badge');
          const dot = art.querySelector('.doc-status-dot');
          const statusText = art.querySelector('.doc-badge-status');
          const sepText = art.querySelector('.doc-badge-sep');
          const timeBadgeText = art.querySelector('.doc-badge-time');
          const chevron = art.querySelector('.doc-chevron');
          if (sepText) sepText.remove();
          if (timeBadgeText) timeBadgeText.remove();

          const dropBanner = art.querySelector('.doc-dropdown-status-banner');
          const dropDot = art.querySelector('.doc-dropdown-dot');
          const dropStatus = art.querySelector('.doc-dropdown-status-text');
          const dropTime = art.querySelector('.doc-dropdown-time-text');
          if (dropTime) dropTime.remove();
          const dropReason = art.querySelector('.doc-dropdown-reason');

          const isLeave = Boolean(doc.isOnLeaveToday);
          const isClosed = Boolean(doc.isClosedToday && !isLeave);

          const timingStr = doc.todayTiming || (doc.timings ? doc.timings.replace(/^Daily\s*/i, '').trim() : '7:00 PM – 9:00 PM');

          if (badgeBtn) {
            if (isLeave) {
              // Doctor is on leave: show red button with Off / On Leave
              badgeBtn.className = 'doctor-timing-badge bg-rose-50/95 hover:bg-rose-100 backdrop-blur-md px-2.5 py-1 rounded-full text-[11px] font-bold text-rose-900 border border-rose-300 shadow flex items-center gap-1.5 cursor-pointer hover:shadow-md transition-all active:scale-95 group z-10';
              badgeBtn.title = 'Doctor is on leave today (Click to view schedule)';
              if (dot) dot.className = 'doc-status-dot pulse-leave';
              if (statusText) {
                statusText.textContent = 'Off Today';
                statusText.className = 'doc-badge-status text-rose-700 font-bold text-[11px]';
              }
              if (chevron) chevron.setAttribute('class', 'doc-chevron w-3 h-3 text-rose-600 transition-transform duration-200');

              if (dropBanner) dropBanner.className = 'doc-dropdown-status-banner flex items-center justify-between p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-bold mb-2';
              if (dropDot) dropDot.className = 'doc-dropdown-dot w-2 h-2 rounded-full bg-rose-500';
              if (dropStatus) dropStatus.textContent = 'On Leave Today';
              if (dropReason) {
                dropReason.textContent = doc.leaveReason || 'Doctor is on leave today.';
                dropReason.classList.remove('hidden');
              }
            } else if (isClosed) {
              // Doctor is closed today (e.g. Sunday)
              badgeBtn.className = 'doctor-timing-badge bg-slate-50/95 hover:bg-slate-100 backdrop-blur-md px-2.5 py-1 rounded-full text-[11px] font-bold text-slate-800 border border-slate-300 shadow flex items-center gap-1.5 cursor-pointer hover:shadow-md transition-all active:scale-95 group z-10';
              badgeBtn.title = 'Clinic closed today (Click to view weekly schedule)';
              if (dot) dot.className = 'doc-status-dot w-2 h-2 rounded-full bg-slate-400';
              if (statusText) {
                statusText.textContent = 'Closed';
                statusText.className = 'doc-badge-status text-slate-600 font-bold text-[11px]';
              }
              if (chevron) chevron.setAttribute('class', 'doc-chevron w-3 h-3 text-slate-500 transition-transform duration-200');

              if (dropBanner) dropBanner.className = 'doc-dropdown-status-banner flex items-center justify-between p-2 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 font-bold mb-2';
              if (dropDot) dropDot.className = 'doc-dropdown-dot w-2 h-2 rounded-full bg-slate-400';
              if (dropStatus) dropStatus.textContent = 'Closed Today';
              if (dropReason) dropReason.classList.add('hidden');
            } else {
              // Doctor is available: live green button
              badgeBtn.className = 'doctor-timing-badge bg-emerald-50/95 hover:bg-emerald-100/90 backdrop-blur-md px-2.5 py-1 rounded-full text-[11px] font-bold text-emerald-950 border border-emerald-300 shadow flex items-center gap-1.5 cursor-pointer hover:shadow-md transition-all active:scale-95 group z-10';
              badgeBtn.title = 'Available today (Click to view schedule)';
              if (dot) dot.className = 'doc-status-dot pulse-available';
              if (statusText) {
                statusText.textContent = 'Available';
                statusText.className = 'doc-badge-status text-emerald-700 font-bold text-[11px]';
              }
              if (chevron) chevron.setAttribute('class', 'doc-chevron w-3 h-3 text-emerald-700 transition-transform duration-200');

              if (dropBanner) dropBanner.className = 'doc-dropdown-status-banner flex items-center justify-between p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold mb-2';
              if (dropDot) dropDot.className = 'doc-dropdown-dot w-2 h-2 rounded-full bg-emerald-500 animate-pulse';
              if (dropStatus) dropStatus.textContent = 'Available Today';
              if (dropReason) dropReason.classList.add('hidden');
            }
          }

          // Update phone / whatsapp links
          const phone = doc.whatsappPhone || doc.phone;
          if (phone) {
            const cleanPhone = phone.replace(/^0+/, '').replace(/\s+/g, '');
            const waLink = art.querySelector('a[href*="wa.me"]');
            if (waLink) {
              const currentHref = waLink.getAttribute('href') || '';
              const urlParts = currentHref.split('?text=');
              const textQuery = urlParts[1] || '';
              waLink.href = `https://wa.me/92${cleanPhone}${textQuery ? '?text=' + textQuery : ''}`;
            }

            const posterBtn = art.querySelector('[data-doctor-phone]');
            if (posterBtn) {
              posterBtn.setAttribute('data-doctor-phone', phone);
            }
          }

          // Sync updated doctor portfolio fields (photo, brochure, qualifications, hospital, timings, bio) to static card
          if (doc.cardImage) {
            const cardImg = art.querySelector('img');
            if (cardImg && cardImg.getAttribute('src') !== doc.cardImage) {
              cardImg.setAttribute('src', doc.cardImage);
            }
          }
          if (h3 && doc.name) h3.textContent = doc.name;
          const specBadge = art.querySelector('.badge-specialty');
          if (specBadge && (doc.department || doc.specialty)) {
            specBadge.textContent = doc.department || doc.specialty;
          }
          const hospBadge = art.querySelector('.badge-hospital');
          if (hospBadge && doc.hospital) hospBadge.textContent = doc.hospital;
          const topHospPill = art.querySelector('.aspect-\\[4\\/5\\] > .absolute.top-3.right-3');
          if (topHospPill && doc.hospital) topHospPill.textContent = doc.hospital;
          const qualEl = art.querySelector('p.text-accent');
          if (qualEl && doc.qualifications) qualEl.textContent = doc.qualifications;
          const desigEl = art.querySelector('p.text-xs.font-semibold');
          if (desigEl && (doc.designation || doc.department || doc.specialty)) {
            desigEl.textContent = doc.designation || doc.department || doc.specialty;
          }
          const bioEl = art.querySelector('p.line-clamp-3');
          if (bioEl && doc.about) bioEl.textContent = doc.about;
          if (doc.timings) {
            const timingRows = art.querySelectorAll('.doctor-dropdown-menu .flex.justify-between');
            timingRows.forEach(row => {
              if (row.textContent.includes('Timings:')) {
                const valEl = row.querySelector('.font-bold');
                if (valEl) valEl.textContent = doc.timings;
              }
            });
          }
          const openPosterBtn = art.querySelector('[data-action="open-poster"]');
          if (openPosterBtn) {
            if (doc.posterImage) openPosterBtn.setAttribute('data-doctor-poster', doc.posterImage);
            if (doc.name) openPosterBtn.setAttribute('data-doctor-name', doc.name);
            if (doc.designation || doc.specialty) openPosterBtn.setAttribute('data-doctor-title', doc.designation || doc.specialty);
            if (doc.hospital) openPosterBtn.setAttribute('data-doctor-hospital', doc.hospital);
            if (doc.about) openPosterBtn.setAttribute('data-doctor-details', `${doc.about}${doc.timings ? ' Timings: ' + doc.timings : ''}`);
            if (doc.timings) openPosterBtn.setAttribute('data-doctor-timings', doc.timings);
          }
        }
      });
    });

    const publicGrid = document.getElementById('doctors-grid');
    if (publicGrid) {
      // Ensure zero time text remains anywhere inside any visible .doctor-timing-badge
    document.querySelectorAll('.doctor-timing-badge').forEach(btn => {
      btn.querySelectorAll('.doc-badge-sep, .doc-badge-time').forEach(el => el.remove());
    });

    data.doctors.forEach(doc => {
        if (!doc || !doc.name) return;
        const alreadyRendered = Array.from(publicGrid.querySelectorAll('article h3'))
          .some(heading => doctorMatchesPublic(heading.textContent, doc.name));
        if (alreadyRendered) return;

        const article = document.createElement('article');
        article.className = 'medical-card dynamic-doctor-card flex flex-col overflow-hidden';
        const docImg = doc.cardImage || doc.image || 'assets/images/logo_circle.png';
        const docPoster = doc.posterImage || docImg;
        const docHospital = doc.hospital || 'Consultants Clinic Lahore';
        const docSpecialty = doc.department || doc.specialty || 'Specialist Consultant';
        const docQual = doc.qualifications || 'MBBS, FCPS';
        const docDesig = doc.designation || docSpecialty;
        const docTimings = doc.timings || 'Mon–Sat 7:00 PM – 9:00 PM';
        const docPhoneRaw = doc.whatsappPhone || doc.phone || '03210420707';
        const docPhoneClean = String(docPhoneRaw).replace(/^0+/, '').replace(/\D/g, '') || '3210420707';
        const docAbout = doc.about || `${docSpecialty} consultations and specialized care.`;
        const isLeave = Boolean(doc.isOnLeaveToday);
        const isClosed = Boolean(doc.isClosedToday && !isLeave);
        const badgeStatus = isLeave ? 'Off Today' : (isClosed ? 'Closed' : 'Available');
        const dotClass = isLeave ? 'doc-status-dot pulse-leave' : (isClosed ? 'doc-status-dot w-2 h-2 rounded-full bg-slate-400' : 'doc-status-dot pulse-available');
        const dropStatusText = isLeave ? 'On Leave Today' : (isClosed ? 'Closed Today' : 'Available Today');

        article.innerHTML = `
          <div class="aspect-[4/5] overflow-hidden relative bg-secondary/20">
            <img src="${escHtml(docImg)}" alt="${escHtml(doc.name)}" loading="lazy" class="w-full h-full object-cover transition-transform duration-500 hover:scale-105" />
            <div class="doctor-timing-dropdown absolute top-3 left-3 z-20">
              <button type="button" data-action="toggle-timing-dropdown" data-doctor-name="${escHtml(doc.name)}" class="doctor-timing-badge bg-emerald-50/95 hover:bg-emerald-100/90 backdrop-blur-md px-2.5 py-1 rounded-full text-[11px] font-bold text-emerald-950 border border-emerald-300 shadow flex items-center gap-1.5 cursor-pointer hover:shadow-md transition-all active:scale-95 group z-10" title="Click to view live status &amp; schedule">
                <span class="${dotClass}"></span>
                <span class="doc-badge-status text-emerald-700 font-bold text-[11px]">${badgeStatus}</span>
                <svg class="doc-chevron w-3 h-3 text-emerald-700 transition-transform duration-200" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M19 9l-7 7-7-7" /></svg>
              </button>
              <div class="doctor-dropdown-menu hidden absolute top-full left-0 mt-1.5 w-60 max-w-[calc(100%-1rem)] bg-white/95 backdrop-blur-md rounded-2xl shadow-xl border border-slate-100 p-3 text-xs z-30 transition-all select-none">
                <div class="doc-dropdown-status-banner flex items-center justify-between p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold mb-2">
                  <div class="flex items-center gap-1.5">
                    <span class="doc-dropdown-dot w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                    <span class="doc-dropdown-status-text text-[11px]">${dropStatusText}</span>
                  </div>
                </div>
                <div class="text-[11px] space-y-1 mb-2.5 text-slate-600 px-0.5">
                  <div class="flex justify-between items-center py-0.5 border-b border-slate-100"><span class="font-medium text-slate-500">Days:</span><span class="font-bold text-slate-800">Monday – Saturday</span></div>
                  <div class="flex justify-between items-center py-0.5 border-b border-slate-100"><span class="font-medium text-slate-500">Timings:</span><span class="font-bold text-primary">${escHtml(docTimings)}</span></div>
                  <div class="flex justify-between items-center py-0.5"><span class="font-medium text-slate-500">Sunday:</span><span class="font-semibold text-rose-500">Closed</span></div>
                </div>
                <div class="flex flex-col gap-1.5 pt-1 border-t border-slate-100">
                  <button type="button" data-action="open-weekly-schedule" data-doctor-name="${escHtml(doc.name)}" class="w-full text-center py-1.5 px-2 rounded-xl bg-secondary/15 hover:bg-secondary/25 text-primary font-bold text-[11px] transition flex items-center justify-center gap-1"><span>📅</span> View Weekly Schedule</button>
                  <a href="appointment.html?doctor=${encodeURIComponent(doc.name)}" class="w-full text-center py-1.5 px-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-[11px] shadow-sm transition">Book Consultation</a>
                </div>
              </div>
            </div>
            <div class="absolute top-3 right-3 bg-primary text-white text-[11px] font-bold px-3 py-1 rounded-full shadow">${escHtml(docHospital)}</div>
          </div>
          <div class="p-6 flex flex-col flex-grow">
            <div class="flex flex-wrap items-center gap-2 mb-2">
              <span class="badge-specialty">${escHtml(docSpecialty)}</span>
              <span class="badge-hospital">${escHtml(docHospital)}</span>
            </div>
            <h3 class="text-xl font-serif font-bold text-primary">${escHtml(doc.name)}</h3>
            <p class="text-xs font-bold text-accent mt-0.5 mb-2">${escHtml(docQual)}</p>
            <p class="text-xs font-semibold text-primary/70 mb-3">${escHtml(docDesig)}</p>
            <p class="text-sm text-primary/75 mb-4 leading-relaxed line-clamp-3">${escHtml(docAbout)}</p>
            <div class="mt-auto space-y-2 pt-2 border-t border-secondary/40">
              <button type="button" data-action="open-poster" data-doctor-poster="${escHtml(docPoster)}" data-doctor-name="${escHtml(doc.name)}" data-doctor-title="${escHtml(docDesig)}" data-doctor-hospital="${escHtml(docHospital)}" data-doctor-details="${escHtml(docAbout + ' Timings: ' + docTimings)}" data-doctor-timings="${escHtml(docTimings)}" data-doctor-phone="${escHtml(docPhoneRaw)}" class="w-full py-2.5 px-4 rounded-xl bg-secondary/30 text-primary font-bold text-xs hover:bg-primary hover:text-white transition-colors border border-secondary/60 flex items-center justify-center gap-1.5">
                <svg class="w-4 h-4 text-accent" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
                View Full Poster &amp; Credentials
              </button>
              <a href="https://wa.me/92${docPhoneClean}?text=${encodeURIComponent('Hello, I would like to get info regarding ' + doc.name + ' at Consultants Clinic.')}" target="_blank" rel="noopener noreferrer" class="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-sm">
                Talk with ${escHtml(doc.name)}
              </a>
              <a href="appointment.html?doctor=${encodeURIComponent(doc.name)}" class="w-full py-2.5 px-4 rounded-xl bg-primary hover:bg-primary-light text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-sm">
                Book Consultation Online
              </a>
            </div>
          </div>
        `;
        publicGrid.appendChild(article);
      });
    }
  } catch (e) {
    console.warn('Could not sync public doctors directory:', e);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  syncPublicDoctorsDirectory();
  setTimeout(() => {
    try {
      let cleanPath = window.location.pathname.replace(/\.html$/i, '') || '/';
      if (cleanPath === '/index') cleanPath = '/';
      if (window.location.pathname !== cleanPath || window.location.search) {
        window.history.replaceState(null, '', cleanPath + (window.location.hash || ''));
      }
    } catch (e) {}
  }, 150);
});
