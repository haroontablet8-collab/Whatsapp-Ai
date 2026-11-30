/**
 * Consultants Clinic - Single Source of Truth Canonical Catalog & Helpers
 * Centralizes clinic identity, fees, discounts, departments, canonical doctors,
 * schedules, and formatting rules shared across backend, prompts, APIs, and UI.
 */

const CLINIC_DEFAULTS = {
  clinicName: 'Consultants Clinic',
  clinicTagline: 'Specialized Medical Center & Diagnostics',
  city: 'Lahore',
  address: 'Basement Building No. R-6 Plaza, Main Canal Road, Union Living, Lahore',
  clinicGps: '31.417737, 74.173765 (R-6 Plaza, Main Canal Road, Union Living, Lahore)',
  mapQuery: 'Consultants Clinic R-6 Plaza Main Canal Road Union Living Lahore',
  websiteUrl: process.env.PUBLIC_URL || 'https://www.consultantsclinic.pk',
  publicDomainLabel: 'consultantsclinic.pk',
  primaryPhone: '0321-0420707',
  primaryPhoneRaw: '03210420707',
  whatsappNumber: '923210420707',
  secondaryPhone: '0321-5058505',
  emergencyNumber: '1122',
  currency: 'PKR',
  currencySymbol: 'Rs.',
  defaultConsultationFee: 3000,
  webDiscountPercent: 10,
  webDiscountCode: 'WEB10',
  opdHours: '9:00 AM – 10:00 PM Daily',
  specialistHours: '7:00 PM – 9:00 PM (Mon–Sat)',
  slotLength: 15,
  staffDiscountLimit: '',
  paymentOption: 'part',
  appointmentApprovalOption: 'review',
  patientApprovalOption: 'review',
  assistantName: 'Clinic Reception Desk',
  assistantPhone: '03210420707',
  appointmentTypes: [
    { name: 'General Consultation', duration: 20 },
    { name: 'Specialist Consultation', duration: 20 },
    { name: 'Diagnostic Ultrasound', duration: 30 }
  ]
};

const CLINIC_DEPARTMENTS = [
  {
    id: 'gastroenterology',
    name: 'Gastroenterology & Hepatology',
    shortName: 'Gastroenterology',
    badge: 'Digestive & Liver',
    badgeTone: 'amber',
    tagline: 'Supervised by Head of Gastroenterology, FJMU / Sir Ganga Ram Hospital Lahore',
    description: 'Management of Hepatitis B & C, fatty liver, cirrhosis, acid peptic disorders, stomach/duodenal ulcers, IBS, and diagnostic upper/lower GI endoscopy.',
    procedures: [
      'Chronic Hepatitis B & C Protocols & Fibroscan',
      'Fatty Liver, Cirrhosis & Jaundice Management',
      'Upper GI Endoscopy (Gastroscopy) & H. Pylori',
      'Colonoscopy, Polypectomy & IBS Evaluation'
    ]
  },
  {
    id: 'surgery',
    name: 'General & Laparoscopic Surgery',
    shortName: 'General Surgery',
    badge: 'Minimally Invasive Surgery',
    badgeTone: 'emerald',
    tagline: 'Advanced minimally invasive laparoscopic techniques with rapid recovery protocols',
    description: 'Minimally invasive laparoscopic cholecystectomy, open/mesh hernia repairs, appendectomy, laser piles/fistula care, thyroid and breast surgical consultations.',
    procedures: [
      'Laparoscopic Cholecystectomy (Gallbladder)',
      'Inguinal, Umbilical & Incisional Hernia Repairs',
      'Laser Hemorrhoid (Piles), Fissure & Fistula Care',
      'Breast Lump, Thyroid & Acute Appendicitis Surgery'
    ]
  },
  {
    id: 'radiology',
    name: 'Radiology & Ultrasounds',
    shortName: 'Radiology & Ultrasounds',
    badge: 'Diagnostic Imaging',
    badgeTone: 'blue',
    tagline: 'High-Resolution 3D/4D Color Doppler & Women Sonography',
    description: 'High-resolution 3D/4D obstetric anomaly scans, NT scans, TVS, carotid & limb arterial/venous Doppler, and ultrasound-guided FNAC biopsy procedures.',
    procedures: [
      '3D/4D Obstetric Anomaly & Growth Scans',
      'Color Doppler Studies (Carotid, Renal, Limb)',
      'Pelvic, TVS, Follicular Tracking & Breast Imaging',
      'Ultrasound-Guided FNAC & Fluid Aspirations'
    ]
  },
  {
    id: 'gynaecology',
    name: 'Gynaecology & Gynae-Oncology',
    shortName: 'Gynaecology & Oncology',
    badge: "Women's Health",
    badgeTone: 'rose',
    tagline: 'Specialized maternal care, cancer prevention screening, and subfertility counselling',
    description: 'Obstetric and antenatal care, high-risk pregnancies, infertility workup, irregular bleeding, cervical screening, and specialized gynae-oncological consultations.',
    procedures: [
      'High-Risk Antenatal & Pregnancy Monitoring',
      'PCOS, Fibroids & Ovarian Cyst Management',
      'Infertility Evaluation & Ovulation Induction',
      'Cervical Screening & Gynae-Oncology Triage'
    ]
  },
  {
    id: 'cardiology',
    name: 'Cardiology & Diabetology',
    shortName: 'Cardiology & Diabetology',
    badge: 'Cardio & Diabetes',
    badgeTone: 'red',
    tagline: 'Associated with Punjab Institute of Cardiology (PIC) • Comprehensive Heart & Glycemic Care',
    description: 'Hypertension management, ischemic heart disease, angina, 12-lead ECG profiling, lipid optimization, and personalized insulin and glycemic control.',
    procedures: [
      '12-Lead Digital ECG & Cardiovascular Risk Profiling',
      'Hypertension, Angina & Heart Failure Care',
      'Type 1 & Type 2 Diabetes Glycemic Optimization',
      'Diabetic Neuropathy, Lipid & Preventive Screening'
    ]
  },
  {
    id: 'psychiatry',
    name: 'Psychiatry & Mental Health',
    shortName: 'Psychiatry & Mental Health',
    badge: 'Mental Health',
    badgeTone: 'purple',
    tagline: 'Supervised by Head of Unit C, Punjab Institute of Mental Health (PIMH) Lahore',
    description: 'Depression, clinical anxiety, OCD, panic disorder, bipolar affective disorder, sleep disruption, and psycho-pharmacological therapy.',
    procedures: [
      'Depression, Anxiety, Panic Disorder & Phobias',
      'Bipolar Disorder, Psychosis & Schizophrenia Care',
      'OCD, Adult ADHD, Child Psychiatry & Sleep Disorders',
      'Psycho-Sexual, Marital & Addiction Rehabilitation'
    ]
  }
];

const CLINIC_MASTER_FACULTY = [
  {
    id: 'doc_ayub_naich',
    legacyIds: ['doc_dr_ayub'],
    name: 'Dr. Malik Muhammad Ayub Naich',
    shortName: 'Dr. M. Ayub Naich',
    aliases: ['Dr. M. Ayub Naich', 'Dr. Ayub Naich', 'Dr. Malik Muhammad Ayub Naich', 'Malik Muhammad Ayub Naich'],
    specialty: 'Gastroenterology & Hepatology',
    departmentId: 'gastroenterology',
    department: 'Gastroenterology & Hepatology',
    hospital: 'FJMU / Sir Ganga Ram Hospital Lahore',
    designation: 'Head of Gastroenterology, FJMU / Sir Ganga Ram Hospital',
    qualifications: 'MBBS, FCPS, MD (Gastroenterology)',
    phone: '03338688824',
    whatsappPhone: '03338688824',
    timings: 'Mon–Sat 7:00 PM – 9:00 PM',
    fee: 3000,
    cardImage: 'assets/images/card_dr_naich.jpg',
    posterImage: 'assets/images/dr_ayub_naich_poster.jpg',
    about: 'Senior specialist in Hepatitis B & C, fatty liver, cirrhosis, acid peptic disorders, stomach ulcers, diagnostic upper/lower GI endoscopy and colonoscopy.',
    experienceYears: 20,
    is_active: true
  },
  {
    id: 'doc_saqib_saeed_bajwa',
    legacyIds: ['doc_dr_saqib'],
    name: 'Prof. Dr. Saqib Bajwa',
    shortName: 'Prof. Dr. Saqib Bajwa',
    aliases: [
      'Prof. Dr. Saqib Bajwa',
      'Prof. Dr. Saqib Saeed Bajwa',
      'Professor Dr. Saqib Saeed Bajwa',
      'Dr. Saqib Bajwa',
      'Saqib Bajwa',
      'Saqib Saeed Bajwa'
    ],
    specialty: 'Psychiatry & Behavioral Sciences',
    departmentId: 'psychiatry',
    department: 'Psychiatry & Mental Health',
    hospital: 'PIMH Lahore',
    designation: 'Professor of Psychiatry & Head of Unit C, PIMH Lahore',
    qualifications: 'M.B.B.S., F.C.P.S. (Psych.), Fellow JSPN (Japan)',
    phone: '03215058505',
    whatsappPhone: '03215058505',
    timings: 'Mon–Sat 7:00 PM – 9:00 PM',
    fee: 3000,
    cardImage: 'assets/images/card_prof_saqib.jpg',
    posterImage: 'assets/images/prof_saqib_bajwa_poster.jpg',
    about: 'Professor of Psychiatry with 23+ years experience specializing in psychosis, schizophrenia, depression, anxiety, OCD, bipolar disorder, drug addiction rehab, ADHD, and marital counseling.',
    experienceYears: 23,
    is_active: true
  },
  {
    id: 'doc_safia_ashraf',
    legacyIds: ['doc_dr_safia'],
    name: 'Dr. Safia Ashraf',
    shortName: 'Asst. Prof. Dr. Safia Ashraf',
    aliases: ['Dr. Safia Ashraf', 'Asst. Prof. Dr. Safia Ashraf', 'Safia Ashraf'],
    specialty: 'Diagnostic Radiology & Ultrasounds',
    departmentId: 'radiology',
    department: 'Radiology & Ultrasounds',
    hospital: 'LGH / PGMI / Ameer ud Din Medical College Lahore',
    designation: 'Assistant Professor of Diagnostic Radiology',
    qualifications: 'MBBS, FCPS, CHPE',
    phone: '03078757137',
    whatsappPhone: '03078757137',
    timings: '4:00 PM – 7:00 PM Daily',
    fee: 3000,
    cardImage: 'assets/images/card_dr_safia.jpg',
    posterImage: 'assets/images/dr_safia_ashraf_poster.jpg',
    about: 'Assistant Professor of Diagnostic Radiology with special interest in Women Imaging, 3D/4D obstetric anomaly scans, NT scans, TVS, carotid & limb Doppler, and FNAC biopsies.',
    experienceYears: 12,
    is_active: true
  },
  {
    id: 'doc_rashid_mehmood',
    legacyIds: ['doc_dr_rashid'],
    name: 'Dr. Rashid Mehmood',
    shortName: 'Dr. Rashid Mehmood',
    aliases: ['Dr. Rashid Mehmood', 'Rashid Mehmood'],
    specialty: 'General & Laparoscopic Surgery',
    departmentId: 'surgery',
    department: 'General & Laparoscopic Surgery',
    hospital: 'Consultants Clinic Lahore',
    designation: 'Consultant General & Laparoscopic Surgeon',
    qualifications: 'MBBS, FCPS (Surgery)',
    phone: '03210420707',
    whatsappPhone: '03210420707',
    timings: 'Mon–Sat 7:00 PM – 9:00 PM',
    fee: 3000,
    cardImage: 'assets/images/card_dr_rashid.jpg',
    posterImage: 'assets/images/dr_rashid_mehmood_poster.jpg',
    about: 'Consultant General & Laparoscopic Surgeon with 14+ years experience in minimally invasive laparoscopic cholecystectomy, hernia repair, appendectomy, laser piles/fistula, and thyroid surgery.',
    experienceYears: 14,
    is_active: true
  },
  {
    id: 'doc_amina_inayat',
    legacyIds: ['doc_dr_amina'],
    name: 'Dr. Amina Inayat',
    shortName: 'Dr. Amina Inayat',
    aliases: ['Dr. Amina Inayat', 'Dr. Amina Yousaf', 'Amina Inayat'],
    specialty: 'Gynaecology & Gynae-Oncology',
    departmentId: 'gynaecology',
    department: 'Gynaecology & Gynae-Oncology',
    hospital: 'KEMU / Lady Willingdon Hospital Lahore',
    designation: 'Consultant Gynaecologist & Trained Gynae-Oncologist',
    qualifications: 'MBBS, FCPS (Gynae & Obs), Trained Gynae Oncology (KEMU)',
    phone: '03210420707',
    whatsappPhone: '03210420707',
    timings: 'Mon–Sat 7:00 PM – 9:00 PM',
    fee: 3000,
    cardImage: 'assets/images/card_dr_amina.jpg',
    posterImage: 'assets/images/dr_amina_inayat_poster.jpg',
    about: 'Consultant Gynaecologist trained at King Edward Medical University specializing in high-risk pregnancies, infertility workup, PCOS, cervical screening, and gynae-oncology.',
    experienceYears: 10,
    is_active: true
  },
  {
    id: 'doc_arooj_anam',
    legacyIds: ['doc_dr_arooj'],
    name: 'Dr. Arooj Anam',
    shortName: 'Dr. Arooj Anam',
    aliases: ['Dr. Arooj Anam', 'Dr. Arooj', 'Arooj Anam'],
    specialty: 'Gynaecology & Diagnostic Ultrasounds',
    departmentId: 'gynaecology',
    department: 'Gynaecology & Gynae-Oncology',
    hospital: 'LGH / PGMI / Ameer ud Din Medical College',
    designation: 'Consultant Gynaecologist & Diagnostic Specialist',
    qualifications: 'MBBS, FCPS • Assistant Professor',
    phone: '03210420707',
    whatsappPhone: '03210420707',
    timings: 'Mon–Sat 7:00 PM – 9:00 PM',
    fee: 3000,
    cardImage: 'assets/images/card_dr_arooj.jpg',
    posterImage: 'assets/images/plate_dr_arooj_anam.jpg',
    about: 'Dedicated to women\'s reproductive health, prenatal diagnostics, obstetric ultrasounds, infertility consultations, and high-risk pregnancy management.',
    experienceYears: 10,
    is_active: true
  },
  {
    id: 'doc_suleman_amin',
    legacyIds: ['doc_dr_suleman'],
    name: 'Dr. Suleman Amin',
    shortName: 'Dr. Suleman Amin',
    aliases: ['Dr. Suleman Amin', 'Dr. Suleman Ahmad', 'Suleman Amin'],
    specialty: 'Cardiology & Diabetology',
    departmentId: 'cardiology',
    department: 'Cardiology & Diabetology',
    hospital: 'Punjab Institute of Cardiology (PIC)',
    designation: 'Consultant Cardiologist & Diabetologist',
    qualifications: 'MBBS, FCPS (Cardiology), Certified Diabetologist',
    phone: '03210420707',
    whatsappPhone: '03210420707',
    timings: 'Mon–Sat 7:00 PM – 9:00 PM',
    fee: 3000,
    cardImage: 'assets/images/card_dr_suleman.jpg',
    posterImage: 'assets/images/dr_suleman_amin_poster.jpg',
    about: 'Consultant Cardiologist & Diabetologist associated with Punjab Institute of Cardiology focusing on hypertension, ischemic heart disease, 12-lead ECG, lipid optimization, and diabetes care.',
    experienceYears: 10,
    is_active: true
  },
  {
    id: 'doc_iqra_shakoor',
    legacyIds: ['doc_dr_iqra'],
    name: 'Dr. Iqra Shakoor',
    shortName: 'Dr. Iqra Shakoor',
    aliases: ['Dr. Iqra Shakoor', 'Iqra Shakoor'],
    specialty: 'Psychiatry & Mental Wellness',
    departmentId: 'psychiatry',
    department: 'Psychiatry & Mental Health',
    hospital: 'PIMH Lahore',
    designation: 'Senior Registrar Psychiatry (PIMH)',
    qualifications: 'MBBS, FCPS (Psychiatry)',
    phone: '03084708946',
    whatsappPhone: '03084708946',
    timings: 'Mon–Sat 7:00 PM – 9:00 PM',
    fee: 3000,
    cardImage: 'assets/images/card_dr_iqra.jpg',
    posterImage: 'assets/images/dr_iqra_shakoor_poster.jpg',
    about: 'Senior Registrar Psychiatry at PIMH Lahore with 9+ years experience in adult depression, anxiety, OCD, PTSD, bipolar disorder, postpartum depression, child psychiatry, and psychotherapy.',
    experienceYears: 9,
    is_active: true
  }
];

function normalizePhone10(phone) {
  return String(phone || '').replace(/@.+$/, '').replace(/\D/g, '').slice(-10);
}

function formatPkLocalPhone(phone) {
  const digits = normalizePhone10(phone);
  if (digits.length === 10 && digits.startsWith('3')) {
    return `0${digits}`;
  }
  return String(phone || '').trim();
}

function formatWhatsAppE164(phone) {
  const raw = String(phone || '').replace(/@.+$/, '').replace(/\D/g, '');
  if (!raw) return CLINIC_DEFAULTS.whatsappNumber;
  if (raw.startsWith('92')) return raw;
  if (raw.startsWith('03')) return '92' + raw.slice(1);
  if (raw.length === 10 && raw.startsWith('3')) return '92' + raw;
  return raw;
}

function formatCurrencyPkr(amount, settings = CLINIC_DEFAULTS) {
  const num = Number(amount);
  const symbol = (settings && settings.currencySymbol) || CLINIC_DEFAULTS.currencySymbol || 'Rs.';
  if (!Number.isFinite(num)) return `${symbol} ${CLINIC_DEFAULTS.defaultConsultationFee.toLocaleString('en-PK')}`;
  return `${symbol} ${Math.round(num).toLocaleString('en-PK')}`;
}

function canonicalSlugFromName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\(.+?\)/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function inferDepartmentId(specialtyOrDept) {
  const s = String(specialtyOrDept || '').toLowerCase();
  if (s.includes('gastro') || s.includes('hepat') || s.includes('liver')) return 'gastroenterology';
  if (s.includes('surg') || s.includes('laparosc')) return 'surgery';
  if (s.includes('radio') || s.includes('ultrasound') || s.includes('sonograph') || s.includes('imaging')) return 'radiology';
  if (s.includes('gynae') || s.includes('obstet') || s.includes('women')) return 'gynaecology';
  if (s.includes('cardio') || s.includes('diabet') || s.includes('heart')) return 'cardiology';
  if (s.includes('psych') || s.includes('mental') || s.includes('behavior')) return 'psychiatry';
  return 'general';
}

function stripDoctorTitle(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\(.+?\)/g, '')
    .replace(/^(prof\.?\s*|professor\s*|asst\.?\s*prof\.?\s*)?(dr\.?\s+)?/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveCanonicalDoctor(idOrName, pool = CLINIC_MASTER_FACULTY) {
  if (!idOrName) return null;
  const raw = String(idOrName).trim();
  const lower = raw.toLowerCase();
  const stripped = stripDoctorTitle(raw);
  const list = Array.isArray(pool) && pool.length > 0 ? pool : CLINIC_MASTER_FACULTY;

  // 1. Exact ID or legacy ID match first (canonical ID-based relationship)
  let match = list.find(d =>
    String(d.id || '').toLowerCase() === lower ||
    String(d.canonicalId || '').toLowerCase() === lower ||
    (Array.isArray(d.legacyIds) && d.legacyIds.some(lid => String(lid).toLowerCase() === lower))
  );
  if (match) return match;

  // 2. Exact name or explicit alias match
  match = list.find(d => {
    if (String(d.name || '').toLowerCase() === lower) return true;
    if (String(d.shortName || '').toLowerCase() === lower) return true;
    if (Array.isArray(d.aliases) && d.aliases.some(a => String(a).toLowerCase() === lower)) return true;
    return false;
  });
  if (match) return match;

  // 3. Stripped canonical full-name / alias match (handles Prof./Dr./titles and parentheticals)
  if (stripped) {
    match = list.find(d => {
      if (stripDoctorTitle(d.name) === stripped) return true;
      if (d.shortName && stripDoctorTitle(d.shortName) === stripped) return true;
      if (Array.isArray(d.aliases) && d.aliases.some(a => stripDoctorTitle(a) === stripped)) return true;
      return false;
    });
    if (match) return match;
  }

  return null;
}

function doctorMatches(docA, docB, pool = CLINIC_MASTER_FACULTY) {
  if (!docA || !docB) return false;
  const strA = String(docA).trim();
  const strB = String(docB).trim();
  if (!strA || !strB) return false;
  if (strA.toLowerCase() === strB.toLowerCase()) return true;

  const canA = resolveCanonicalDoctor(strA, pool);
  const canB = resolveCanonicalDoctor(strB, pool);
  if (canA && canB) {
    return (canA.canonicalId || canA.id) === (canB.canonicalId || canB.id);
  }
  if (canA && !canB) {
    const cleanB = stripDoctorTitle(strB);
    return cleanB && (
      stripDoctorTitle(canA.name) === cleanB ||
      (Array.isArray(canA.aliases) && canA.aliases.some(al => stripDoctorTitle(al) === cleanB))
    );
  }
  if (canB && !canA) {
    const cleanA = stripDoctorTitle(strA);
    return cleanA && (
      stripDoctorTitle(canB.name) === cleanA ||
      (Array.isArray(canB.aliases) && canB.aliases.some(al => stripDoctorTitle(al) === cleanA))
    );
  }

  const cleanA = stripDoctorTitle(strA);
  const cleanB = stripDoctorTitle(strB);
  return Boolean(cleanA && cleanB && cleanA === cleanB);
}

module.exports = {
  CLINIC_DEFAULTS,
  CLINIC_DEPARTMENTS,
  CLINIC_MASTER_FACULTY,
  normalizePhone10,
  formatPkLocalPhone,
  formatWhatsAppE164,
  formatCurrencyPkr,
  canonicalSlugFromName,
  inferDepartmentId,
  stripDoctorTitle,
  resolveCanonicalDoctor,
  doctorMatches
};
