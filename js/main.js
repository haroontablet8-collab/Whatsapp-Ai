/**
 * Consultants Clinic - Main Interactive Scripts
 * www.consultantsclinic.pk
 */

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
  const modalWhatsAppBtn = document.getElementById('modal-whatsapp-btn');
  const modalAppointmentBtn = document.getElementById('modal-appointment-btn');
  const modalCallBtn = document.getElementById('modal-call-btn');
  const closeModalBtn = document.getElementById('close-doctor-modal');

  // Trigger buttons
  document.querySelectorAll('[data-doctor-poster]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const posterSrc = btn.getAttribute('data-doctor-poster');
      const name = btn.getAttribute('data-doctor-name') || '';
      const title = btn.getAttribute('data-doctor-title') || '';
      const hospital = btn.getAttribute('data-doctor-hospital') || '';
      const details = btn.getAttribute('data-doctor-details') || '';
      const phone = btn.getAttribute('data-doctor-phone') || '03210420707';

      if (modalImg) modalImg.src = posterSrc;
      if (modalName) modalName.textContent = name;
      if (modalTitle) modalTitle.textContent = title;
      if (modalHospital) modalHospital.textContent = hospital;
      if (modalDetails) modalDetails.textContent = details;

      if (modalWhatsAppBtn) {
        const text = encodeURIComponent(`Hello, I would like to get info regarding ${name} at Consultants Clinic. My query: `);
        modalWhatsAppBtn.href = `https://wa.me/92${phone.replace(/^0+/, '').replace(/\s+/g, '')}?text=${text}`;
        modalWhatsAppBtn.innerHTML = `
          <svg class="w-4 h-4 fill-current shrink-0" viewBox="0 0 24 24"><path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/></svg>
          Talk with ${name}
        `;
      }

      if (modalAppointmentBtn) {
        let docName = name;
        if (docName.includes('Ayub')) docName = 'Dr. M. Ayub Naich';
        else if (docName.includes('Saqib')) docName = 'Prof. Dr. Saqib Bajwa';
        else if (docName.includes('Safia')) docName = 'Dr. Safia Ashraf';
        else if (docName.includes('Rashid')) docName = 'Dr. Rashid Mehmood';
        else if (docName.includes('Amina')) docName = 'Dr. Amina Inayat';
        else if (docName.includes('Suleman')) docName = 'Dr. Suleman Amin';
        else if (docName.includes('Arooj')) docName = 'Dr. Arooj Anam';
        else if (docName.includes('Iqra')) docName = 'Dr. Iqra Shakoor';
        else if (!docName.startsWith('Dr.') && !docName.startsWith('Prof.')) docName = 'Dr. ' + docName;

        const cleanPhone = `92${phone.replace(/^0+/, '').replace(/\s+/g, '')}`;
        const isUltrasound = docName.includes('Safia');
        const bookingPrompt = encodeURIComponent(`Hello Consultants Clinic, I would like to book ${isUltrasound ? 'an ultrasound slot' : 'a consultation'} with ${docName}. Please share the available appointment slots.`);
        modalAppointmentBtn.href = `https://wa.me/${cleanPhone}?text=${bookingPrompt}`;
        modalAppointmentBtn.target = '_blank';
        modalAppointmentBtn.rel = 'noopener noreferrer';
      }

      if (modalCallBtn) {
        modalCallBtn.href = `tel:${phone.replace(/\s+/g, '')}`;
        modalCallBtn.textContent = `Call ${phone}`;
      }

      if (doctorModal) {
        doctorModal.showModal();
      }
    });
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

    // Set minimum date to today (Asia/Karachi timezone)
    if (dateInput) {
      const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
      dateInput.min = todayStr;
      if (!dateInput.value) dateInput.value = todayStr;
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

      // Check Sunday (OPD closed)
      const parts = dateVal.split('-').map(Number);
      if (parts.length === 3) {
        const dayOfWeek = new Date(parts[0], parts[1] - 1, parts[2]).getDay();
        if (dayOfWeek === 0) {
          isFullyBookedDay = true;
          dateInput.classList.remove('border-secondary', 'border-emerald-500', 'bg-emerald-50/30');
          dateInput.classList.add('border-rose-500', 'bg-rose-50/50');
          if (dateStatusBox) {
            dateStatusBox.innerHTML = `
              <p class="text-rose-600 font-bold flex items-center gap-1.5">
                <svg class="w-4 h-4 shrink-0 text-rose-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>
                <span>Consultants Clinic OPD is closed on Sundays (Emergency/Triage only). Please select Monday to Saturday.</span>
              </p>`;
          }
          if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.classList.add('opacity-50', 'pointer-events-none');
            if (btnTextSpan) btnTextSpan.textContent = 'Clinic Closed on Sundays – Choose Mon–Sat';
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

        if (data.isFullyBooked) {
          isFullyBookedDay = true;
          dateInput.classList.remove('border-secondary', 'border-emerald-500', 'bg-emerald-50/30');
          dateInput.classList.add('border-rose-500', 'bg-rose-50/50');
          const reasonMsg = data.isClosed
            ? `${data.doctor || 'Consultant'} does not conduct consultations on ${data.dayName || 'this day'}s. Please select another date.`
            : 'All slots for this consultant on this date are fully booked. Please select another date.';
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
            if (btnTextSpan) btnTextSpan.textContent = data.isClosed ? 'Consultant Closed on This Day' : 'Day Fully Booked – Choose Another Date';
          }
        } else {
          isFullyBookedDay = false;
          dateInput.classList.remove('border-secondary', 'border-rose-500', 'bg-rose-50/50');
          dateInput.classList.add('border-emerald-500', 'bg-emerald-50/30');
          const count = data.availableCount || 10;
          if (dateStatusBox) {
            dateStatusBox.innerHTML = `
              <p class="text-emerald-700 font-semibold flex items-center gap-1.5">
                <svg class="w-4 h-4 shrink-0 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                <span>Slots available! (${count} open slots). Earliest slot will be auto-reserved.</span>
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
      const service = 'Consultation';
      const date = (formData.get('appointment_date') || '').toString().trim();
      const notes = (formData.get('notes') || '').toString().trim() || 'None';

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
            doctorName: doctor.replace(/\s*\(.+?\)\s*$/, ''),
            appointmentDate: date,
            service,
            notes,
            channel: 'website'
          })
        });

        bookingResult = await apiRes.json().catch(() => ({}));
        if (!apiRes.ok || !bookingResult.success) {
          resetButtonState();
          alert(bookingResult.error || 'Unable to reserve appointment slot. Please try another date or contact reception.');
          return;
        }
      } catch (err) {
        resetButtonState();
        alert('Network or connection error. Please contact clinic reception directly: 0321 042 0707');
        return;
      }

      resetButtonState();

      const confirmedTime = bookingResult.allocatedTime || (bookingResult.appointment && bookingResult.appointment.allocatedTime) || 'Evening OPD Slot';
      const bookingRef = bookingResult.bookingRef || (bookingResult.appointment && (bookingResult.appointment.booking_ref || bookingResult.appointment.bookingRef)) || 'CC-CONFIRMED';

      const waMessage = `*Appointment Confirmation - Consultants Clinic*\n\n` +
        `*Booking Reference:* ${bookingRef}\n` +
        `*Patient Name:* ${name}\n` +
        `*Phone:* ${phone}\n` +
        `*Doctor:* ${doctor}\n` +
        `*Date:* ${date}\n` +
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
        if (cDate) cDate.textContent = date;
        const timeBadge = document.getElementById('confirm-allocated-time');
        if (timeBadge) timeBadge.textContent = confirmedTime;
        const formattedRef = bookingRef.startsWith('#') ? bookingRef : `#${bookingRef}`;
        const refBadge = document.getElementById('confirm-booking-ref');
        if (refBadge) refBadge.textContent = formattedRef;
        const issueDate = document.getElementById('confirm-issue-date');
        if (issueDate) {
          issueDate.textContent = new Date().toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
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
      } else {
        alert(`Appointment successfully confirmed in clinic database!\nReference: ${bookingRef}\nDate: ${date}\nAllocated Time: ${confirmedTime}`);
        appointmentForm.reset();
      }
    });
  }

  // 4b. Live Sync Approved/Added/Deactivated Doctors from Database to Public Website Pages
  (async function syncPublicDoctorsFromDb() {
    const doctorsGrid = document.getElementById('doctors-grid');
    const homeDoctorsGrid = document.getElementById('home-doctors-grid');
    const doctorSelect = document.querySelector('#appointment-form select[name="selected_doctor"]');
    if (!doctorsGrid && !homeDoctorsGrid && !doctorSelect) return;

    try {
      const res = await fetch('/api/doctors');
      if (!res.ok) return;
      const data = await res.json();
      const allActive = data.doctors || [];
      if (!allActive.length) return;
      const dbDoctors = allActive.filter(d => !(d.name || '').toLowerCase().includes('(testing)'));

      const normalize = (s) => (s || '').toLowerCase().replace(/prof\.|dr\.|\s+/g, '').replace(/[^a-z0-9]/g, '');
      const lastToken = (s) => {
        const cleaned = (s || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
        return cleaned.length ? cleaned[cleaned.length - 1] : '';
      };
      const namesMatch = (a, b) => {
        const na = normalize(a);
        const nb = normalize(b);
        if (!na || !nb) return false;
        if (na === nb || na.includes(nb) || nb.includes(na)) return true;
        const la = lastToken(a);
        const lb = lastToken(b);
        return la.length >= 4 && la === lb;
      };

      // 1. Sync Appointment Booking Dropdown (hide deactivated static options + append new)
      if (doctorSelect) {
        Array.from(doctorSelect.options).forEach(opt => {
          if (!opt.value) return;
          const optName = opt.value.replace(/\(.*?\)/g, '').trim();
          const stillActive = dbDoctors.some(doc => namesMatch(doc.name, optName));
          if (!stillActive) {
            opt.hidden = true;
            opt.disabled = true;
          }
        });

        const existingOpts = Array.from(doctorSelect.options).map(o => o.value + ' ' + o.text);
        const urlParams = new URLSearchParams(window.location.search);
        const doctorParam = urlParams.get('doctor') || '';

        dbDoctors.forEach(doc => {
          const alreadyExists = existingOpts.some(optText => namesMatch(doc.name, optText.split('(')[0].split('–')[0]));
          if (!alreadyExists) {
            const opt = document.createElement('option');
            opt.value = `${doc.name} (${doc.specialty || 'Specialist'})`;
            opt.textContent = `${doc.name} – ${doc.specialty || 'Consultant Specialist'}`;
            if (doctorParam && doc.name.toLowerCase().includes(doctorParam.toLowerCase())) {
              opt.selected = true;
            }
            doctorSelect.appendChild(opt);
          }
        });
      }

      // 2. Sync Doctors Directory Grid (doctors.html) & Home Grid (index.html)
      const mapCategory = (spec) => {
        const s = (spec || '').toLowerCase();
        if (s.includes('surg')) return 'surgery';
        if (s.includes('gastro') || s.includes('liver')) return 'gastro';
        if (s.includes('radio') || s.includes('ultra')) return 'radiology';
        if (s.includes('gynae') || s.includes('obst')) return 'gynae';
        if (s.includes('psych')) return 'psychiatry';
        if (s.includes('cardio') || s.includes('diabet')) return 'cardiology';
        return 'specialist';
      };

      const renderDynamicCard = (doc) => {
        const waNum = (doc.whatsappPhone || doc.phone || '03210420707').replace(/\D/g, '').replace(/^0/, '92');
        const cat = mapCategory(doc.specialty);
        const article = document.createElement('article');
        article.setAttribute('data-doctor-category', cat);
        article.className = 'medical-card flex flex-col overflow-hidden';
        article.innerHTML = `
          <div class="aspect-[4/5] overflow-hidden relative bg-gradient-to-br from-primary/10 via-secondary/40 to-primary/5 flex items-center justify-center">
            <div class="text-center p-6">
              <div class="w-24 h-24 rounded-full bg-primary text-white font-serif font-bold text-3xl flex items-center justify-center mx-auto shadow-lg border-4 border-white">
                ${(doc.name || 'D').replace(/^(Prof\.|Dr\.)\s*/i, '').charAt(0).toUpperCase()}
              </div>
              <p class="text-xs font-bold text-primary/70 uppercase tracking-widest mt-3">${doc.department || 'Consultant Specialist'}</p>
            </div>
            <div class="absolute top-3 left-3 bg-white/90 backdrop-blur-md px-2.5 py-1 rounded-full text-[11px] font-bold text-primary shadow flex items-center gap-1.5">
              <span class="pulse-available"></span> ${doc.timings || 'Daily 7 - 9 PM'}
            </div>
            <div class="absolute top-3 right-3 bg-primary text-white text-[11px] font-bold px-3 py-1 rounded-full shadow">Consultants Clinic</div>
          </div>
          <div class="p-6 flex flex-col flex-grow">
            <div class="flex flex-wrap items-center gap-2 mb-2">
              <span class="badge-specialty">${doc.specialty || 'Specialist'}</span>
              <span class="badge-hospital">Consultants Clinic</span>
            </div>
            <h3 class="text-xl font-serif font-bold text-primary">${doc.name}</h3>
            <p class="text-xs font-bold text-accent mt-0.5 mb-2">${doc.qualifications || 'Consultant Specialist'}</p>
            <p class="text-sm text-primary/75 mb-4 leading-relaxed line-clamp-3">${doc.about || 'Providing expert specialist clinical consultations at Consultants Clinic Lahore.'}</p>
            <div class="mt-auto space-y-2 pt-2 border-t border-secondary/40">
              <a href="https://wa.me/${waNum}?text=${encodeURIComponent('Hello, I would like info regarding ' + doc.name + ' at Consultants Clinic.')}"
                 target="_blank" rel="noopener noreferrer"
                 class="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-sm">
                Talk with ${doc.name}
              </a>
              <a href="appointment.html?doctor=${encodeURIComponent(doc.name)}"
                 class="w-full py-2.5 px-4 rounded-xl bg-primary hover:bg-primary-light text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-sm">
                Get Appointment
              </a>
            </div>
          </div>
        `;
        return article;
      };

      [doctorsGrid, homeDoctorsGrid].forEach(grid => {
        if (!grid) return;
        // Hide any static doctor cards that were deactivated/removed from Supabase
        Array.from(grid.children).forEach(card => {
          const titleEl = card.querySelector('h3');
          if (!titleEl) return;
          const cardName = titleEl.textContent.trim();
          const stillActive = dbDoctors.some(doc => namesMatch(doc.name, cardName));
          if (!stillActive) {
            card.style.display = 'none';
          }
        });

        const existingTitles = Array.from(grid.querySelectorAll('h3')).map(h => h.textContent.trim());
        dbDoctors.forEach(doc => {
          const exists = existingTitles.some(t => namesMatch(doc.name, t));
          if (!exists) {
            grid.appendChild(renderDynamicCard(doc));
          }
        });
      });
    } catch (e) {
      console.warn('Public doctors sync note:', e);
    }
  })();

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

      const successMsg = document.getElementById('contact-success-msg');
      if (successMsg) {
        successMsg.innerHTML = `✓ Thank you, <strong>${name}</strong>! Opening WhatsApp to send your inquiry... <br class="my-1" />` +
          `<a href="${waUrl}" target="_blank" rel="noopener noreferrer" class="underline font-bold text-emerald-900 hover:text-emerald-700 inline-flex items-center gap-1 mt-1">` +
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

  // 7. Initialize Lenis Smooth Scrolling (darkroomengineering/lenis)
  initLenisSmoothScroll();

  // 8. Initialize Lucide Modern Icons (lucide-icons/lucide)
  initLucideIcons();
});

/**
 * Lenis Smooth Inertial Momentum Scrolling
 * https://github.com/darkroomengineering/lenis
 */
function initLenisSmoothScroll() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  function startLenis() {
    if (typeof Lenis === 'undefined') return;
    try {
      const lenis = new Lenis({
        duration: 1.1,
        easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        orientation: 'vertical',
        gestureOrientation: 'vertical',
        smoothWheel: true,
        wheelMultiplier: 1.05,
        smoothTouch: false,
        touchMultiplier: 2
      });

      function raf(time) {
        lenis.raf(time);
        requestAnimationFrame(raf);
      }
      requestAnimationFrame(raf);
      window.__lenis = lenis;
    } catch (e) {
      console.warn('Lenis scroll error:', e);
    }
  }

  if (typeof Lenis !== 'undefined') {
    startLenis();
  } else {
    const script = document.createElement('script');
    script.src = 'https://unpkg.com/lenis@1.1.18/dist/lenis.min.js';
    script.async = true;
    script.onload = startLenis;
    document.head.appendChild(script);
  }
}

/**
 * Lucide Pixel-Perfect Modern Icons
 * https://github.com/lucide-icons/lucide
 */
function initLucideIcons() {
  function renderIcons() {
    if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
      try {
        lucide.createIcons();
      } catch (e) {}
    }
  }

  if (typeof lucide !== 'undefined') {
    renderIcons();
  } else {
    const script = document.createElement('script');
    script.src = 'https://unpkg.com/lucide@latest';
    script.async = true;
    script.onload = renderIcons;
    document.head.appendChild(script);
  }
}
