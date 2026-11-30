/**
 * Consultants Clinic - Authentication & Doctor Onboarding Portal Scripts
 * Handles login.html and doctor-signup.html cleanly without inline scripts or event handlers.
 */

document.addEventListener('DOMContentLoaded', () => {
  // 1. Login Page Interactions
  const loginForm = document.getElementById('loginForm');
  const togglePassBtn = document.getElementById('togglePassBtn');
  const forgotPassLink = document.getElementById('forgotPasswordLink');
  const passwordInput = document.getElementById('passwordInput');

  if (togglePassBtn && passwordInput) {
    togglePassBtn.addEventListener('click', () => {
      const eyeIcon = document.getElementById('eyeIcon');
      const eyeSlashIcon = document.getElementById('eyeSlashIcon');
      const isPassword = passwordInput.type === 'password';
      passwordInput.type = isPassword ? 'text' : 'password';
      togglePassBtn.setAttribute('aria-pressed', isPassword ? 'true' : 'false');
      if (eyeIcon) eyeIcon.classList.toggle('hidden', isPassword);
      if (eyeSlashIcon) eyeSlashIcon.classList.toggle('hidden', !isPassword);
    });
  }

  const forgotPanel = document.getElementById('forgotResetPanel');
  const requestResetBtn = document.getElementById('requestPasswordResetBtn');
  const cancelForgotResetBtn = document.getElementById('cancelForgotResetBtn');
  const forgotResetFeedback = document.getElementById('forgotResetFeedback');

  if (forgotPassLink) {
    forgotPassLink.addEventListener('click', (e) => {
      e.preventDefault();
      if (forgotPanel) {
        forgotPanel.classList.toggle('hidden');
        if (!forgotPanel.classList.contains('hidden')) {
          document.getElementById('usernameInput')?.focus();
        }
      } else {
        const alertBox = document.getElementById('loginAlert');
        if (alertBox) {
          alertBox.textContent = 'Only Superadmin and Clinic Admin can reset passwords. Please submit a reset request.';
          alertBox.classList.remove('hidden');
        }
      }
    });
  }

  if (cancelForgotResetBtn && forgotPanel) {
    cancelForgotResetBtn.addEventListener('click', () => {
      forgotPanel.classList.add('hidden');
      if (forgotResetFeedback) forgotResetFeedback.classList.add('hidden');
    });
  }

  if (requestResetBtn) {
    requestResetBtn.addEventListener('click', async () => {
      const usernameVal = (document.getElementById('usernameInput')?.value || '').trim();
      if (!usernameVal) {
        if (forgotResetFeedback) {
          forgotResetFeedback.textContent = 'Please enter your username first.';
          forgotResetFeedback.className = 'font-semibold text-xs text-rose-700';
          forgotResetFeedback.classList.remove('hidden');
        }
        document.getElementById('usernameInput')?.focus();
        return;
      }

      requestResetBtn.disabled = true;
      requestResetBtn.textContent = 'Notifying Admins...';
      try {
        const csrfMatch = document.cookie.match(/(?:^|;\s*)clinic_csrf_token=([^;]+)/);
        const headers = { 'Content-Type': 'application/json' };
        if (csrfMatch) headers['X-CSRF-Token'] = decodeURIComponent(csrfMatch[1]);
        const res = await fetch('/api/password-reset-requests', {
          method: 'POST',
          headers,
          credentials: 'same-origin',
          body: JSON.stringify({ username: usernameVal, note: 'Requested via portal login screen' })
        });
        const data = await res.json().catch(() => ({}));
        if (forgotResetFeedback) {
          forgotResetFeedback.textContent = res.ok
            ? (data.message || 'Password reset notification sent to Superadmin and Clinic Admin.')
            : (data.error || 'Could not send reset request.');
          forgotResetFeedback.className = res.ok
            ? 'font-semibold text-xs text-emerald-800'
            : 'font-semibold text-xs text-rose-700';
          forgotResetFeedback.classList.remove('hidden');
        }
      } catch (err) {
        if (forgotResetFeedback) {
          forgotResetFeedback.textContent = 'Unable to reach server. Please try again.';
          forgotResetFeedback.className = 'font-semibold text-xs text-rose-700';
          forgotResetFeedback.classList.remove('hidden');
        }
      } finally {
        requestResetBtn.disabled = false;
        requestResetBtn.textContent = 'Request Password Reset';
      }
    });
  }

  if (loginForm) {
    const submitBtn = document.getElementById('loginSubmitBtn');
    const btnText = document.getElementById('loginBtnText');

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const u = (document.getElementById('usernameInput')?.value || '').trim();
      const p = (document.getElementById('passwordInput')?.value || '').trim();
      const alertBox = document.getElementById('loginAlert');
      if (alertBox) alertBox.classList.add('hidden');

      if (submitBtn) {
        submitBtn.disabled = true;
        if (btnText) btnText.textContent = 'Verifying credentials...';
      }

      try {
        const res = await fetch('/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: u, password: p })
        });
        const data = await res.json().catch(() => ({}));

        if (!res.ok || !data.success) {
          if (submitBtn) {
            submitBtn.disabled = false;
            if (btnText) btnText.textContent = 'Sign in to Clinical Portal';
          }
          if (alertBox) {
            alertBox.textContent = data.error || 'Invalid username/email or password.';
            alertBox.classList.remove('hidden');
          }
          return;
        }

        if (btnText) btnText.textContent = 'Success! Redirecting...';
        window.location.href = (data && data.redirectTo) ? data.redirectTo : '/dashboard';
      } catch (err) {
        if (submitBtn) {
          submitBtn.disabled = false;
          if (btnText) btnText.textContent = 'Sign in to Clinical Portal';
        }
        if (alertBox) {
          alertBox.textContent = 'Unable to connect to authentication server. Please try again.';
          alertBox.classList.remove('hidden');
        }
      }
    });
  }

  // 2. Doctor Signup Page Interactions
  const signupForm = document.getElementById('doctorSignupForm');
  if (signupForm) {
    const signupStatus = document.getElementById('signupStatusBanner');
    function showSignupStatus(message, isError = false) {
      if (!signupStatus) return;
      signupStatus.textContent = message;
      signupStatus.className = isError
        ? 'p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium'
        : 'p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium';
      signupStatus.classList.remove('hidden');
      signupStatus.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-toggle-password');
        const input = document.getElementById(targetId);
        if (!input) return;
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.setAttribute('aria-pressed', show ? 'true' : 'false');
      });
    });

    const photoUpload = document.getElementById('photoUpload');
    const avatarPreview = document.getElementById('avatarPreview');
    let avatarBase64 = '';
    if (photoUpload && avatarPreview) {
      photoUpload.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (event) => {
          avatarBase64 = event.target.result;
          avatarPreview.innerHTML = '';
          const img = document.createElement('img');
          img.src = String(avatarBase64);
          img.alt = 'Profile preview';
          img.className = 'w-full h-full object-cover';
          avatarPreview.appendChild(img);
        };
        reader.readAsDataURL(file);
      });
    }

    function updateDayCardUI(checkbox) {
      const card = checkbox.closest('.day-card');
      if (!card) return;
      const inputs = card.querySelector('.day-inputs');
      const pill = card.querySelector('.day-status-pill');
      if (checkbox.checked) {
        card.classList.remove('opacity-60', 'bg-slate-50');
        card.classList.add('bg-white');
        if (inputs) inputs.classList.remove('hidden');
        if (pill) {
          pill.className = 'day-status-pill text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800';
          pill.textContent = 'Open';
        }
      } else {
        card.classList.add('opacity-60', 'bg-slate-50');
        card.classList.remove('bg-white');
        if (inputs) inputs.classList.add('hidden');
        if (pill) {
          pill.className = 'day-status-pill text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-700';
          pill.textContent = 'Closed';
        }
      }
    }

    document.querySelectorAll('.day-toggle').forEach((toggle) => {
      toggle.addEventListener('change', () => updateDayCardUI(toggle));
    });

    document.querySelectorAll('[data-copy-day]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sourceDay = btn.getAttribute('data-copy-day');
        const monCard = document.querySelector(`.day-card[data-day="${sourceDay}"]`);
        if (!monCard) return;

        const hStart = monCard.querySelector('.hour-start').value;
        const mStart = monCard.querySelector('.min-start').value;
        const apStart = monCard.querySelector('.ampm-start').value;
        const hEnd = monCard.querySelector('.hour-end').value;
        const mEnd = monCard.querySelector('.min-end').value;
        const apEnd = monCard.querySelector('.ampm-end').value;
        const eveChecked = monCard.querySelector('.eve-toggle')?.checked || false;

        document.querySelectorAll('#clinicHoursContainer .day-card').forEach((card) => {
          if (card.getAttribute('data-day') !== sourceDay) {
            const toggle = card.querySelector('.day-toggle');
            if (toggle) {
              toggle.checked = true;
              updateDayCardUI(toggle);
            }
            if (card.querySelector('.hour-start')) card.querySelector('.hour-start').value = hStart;
            if (card.querySelector('.min-start')) card.querySelector('.min-start').value = mStart;
            if (card.querySelector('.ampm-start')) card.querySelector('.ampm-start').value = apStart;
            if (card.querySelector('.hour-end')) card.querySelector('.hour-end').value = hEnd;
            if (card.querySelector('.min-end')) card.querySelector('.min-end').value = mEnd;
            if (card.querySelector('.ampm-end')) card.querySelector('.ampm-end').value = apEnd;
            const eve = card.querySelector('.eve-toggle');
            if (eve) eve.checked = eveChecked;
          }
        });
        showSignupStatus(`Copied ${sourceDay} hours (${hStart}:${mStart} ${apStart} – ${hEnd}:${mEnd} ${apEnd}) to all active clinic days.`);
      });
    });

    const directPhoneInput = document.getElementById('docDirectPhone');
    const whatsappPhoneInput = document.getElementById('docWhatsappPhone');
    const samePhoneCheckbox = document.getElementById('sameAsDirectPhone');

    if (samePhoneCheckbox && directPhoneInput && whatsappPhoneInput) {
      samePhoneCheckbox.addEventListener('change', () => {
        if (samePhoneCheckbox.checked) {
          whatsappPhoneInput.value = directPhoneInput.value;
        }
      });
      directPhoneInput.addEventListener('input', () => {
        if (samePhoneCheckbox.checked) {
          whatsappPhoneInput.value = directPhoneInput.value;
        }
      });
    }

    const submitBtn = document.getElementById('submitBtn');
    const successModal = document.getElementById('successModal');

    signupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (signupStatus) signupStatus.classList.add('hidden');

      const pass = document.getElementById('docPassword')?.value || '';
      const confirmPass = document.getElementById('docConfirmPassword')?.value || '';
      const privacyConsent = document.getElementById('signupPrivacyConsent');

      if (pass.trim().length < 12) {
        showSignupStatus('Password must be at least 12 characters long for clinical portal security.', true);
        return;
      }
      if (pass !== confirmPass) {
        showSignupStatus('Passwords do not match. Please re-enter.', true);
        return;
      }
      if (privacyConsent && !privacyConsent.checked) {
        showSignupStatus('Please acknowledge the Privacy Policy and Terms of Medical Care before submitting.', true);
        return;
      }

      const rawName = (document.getElementById('docName')?.value || '').trim();
      const docFullName = rawName.startsWith('Dr.') || rawName.startsWith('Prof.') ? rawName : 'Dr. ' + rawName;
      const email = (document.getElementById('docEmail')?.value || '').trim();
      const directPhone = (directPhoneInput?.value || '').trim();
      const whatsappPhone = (whatsappPhoneInput?.value || '').trim();
      const spec = (document.getElementById('specialization')?.value || '').trim();
      const exp = (document.getElementById('experienceYears')?.value || '').trim();
      const about = (document.getElementById('aboutPractice')?.value || '').trim();
      const role = document.getElementById('userRole')?.value || 'Doctor';

      const clinicHours = {};
      const openDays = [];
      document.querySelectorAll('#clinicHoursContainer .day-card').forEach((card) => {
        const day = card.getAttribute('data-day');
        const isOpen = Boolean(card.querySelector('.day-toggle')?.checked);
        const hStart = card.querySelector('.hour-start')?.value || '09';
        const mStart = card.querySelector('.min-start')?.value || '00';
        const apStart = card.querySelector('.ampm-start')?.value || 'AM';
        const hEnd = card.querySelector('.hour-end')?.value || '05';
        const mEnd = card.querySelector('.min-end')?.value || '00';
        const apEnd = card.querySelector('.ampm-end')?.value || 'PM';
        const eve = card.querySelector('.eve-toggle')?.checked || false;

        clinicHours[day] = {
          isOpen,
          start: `${hStart.padStart(2, '0')}:${mStart} ${apStart}`,
          end: `${hEnd.padStart(2, '0')}:${mEnd} ${apEnd}`,
          hasEvening: eve,
          eveStart: '07:00 PM',
          eveEnd: '09:00 PM'
        };
        if (isOpen) openDays.push(day);
      });

      const newApplication = {
        role,
        name: docFullName,
        email,
        phone: directPhone,
        directPhone,
        whatsappPhone,
        specialization: spec,
        experienceYears: parseInt(exp, 10) || 1,
        about,
        clinicHours,
        hours: openDays.length > 0 ? `${openDays.join(', ')}: Available` : 'By Appointment',
        avatar: avatarBase64 || '',
        privacyAccepted: Boolean(privacyConsent ? privacyConsent.checked : true),
        source: 'web_form'
      };

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Submitting Application...';
      }

      try {
        localStorage.removeItem('cc_registered_users');
        const res = await fetch('/api/doctor-applications', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...newApplication, password: pass })
        });
        const resJson = await res.json().catch(() => ({}));
        if (!res.ok || !resJson.success) {
          throw new Error(resJson.error || `Server returned ${res.status}`);
        }
      } catch (err) {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Create account';
        }
        showSignupStatus(`Failed to submit application: ${err.message || 'Network error. Please try again.'}`, true);
        return;
      }

      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Create account';
      }

      const nEl = document.getElementById('submittedDocName');
      const dEl = document.getElementById('submittedDirectPhone');
      const wEl = document.getElementById('submittedWhatsappPhone');
      const sEl = document.getElementById('submittedSpec');
      if (nEl) nEl.textContent = docFullName;
      if (dEl) dEl.textContent = directPhone;
      if (wEl) wEl.textContent = whatsappPhone;
      if (sEl) sEl.textContent = spec;

      if (successModal && typeof successModal.showModal === 'function') {
        successModal.showModal();
      } else {
        showSignupStatus('Application submitted and queued for Super Admin review.');
      }
    });
  }
});
