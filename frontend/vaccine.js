const API_ORIGIN = window.location.protocol === "http:" || window.location.protocol === "https:"
  ? window.location.origin
  : "http://localhost:5000";
const API_BASE = `${API_ORIGIN}/api`;
const PATIENTS_API = `${API_BASE}/patients`;
const PUBLIC_CARD_API = `${PATIENTS_API}/vaccine-card`;
const APP_INFO_API = `${API_BASE}/app-info`;

let vaccinePatients = [];
let selectedVaccinePatient = null;
let selectedPhotoData = "";
let selectedVaccinePatientId = "";
let vaccineSearchTimer = null;
let publicAppBaseUrl = "";

window.addEventListener("load", async () => {
  const cardPayload = await getCardPayloadFromHash();
  if (cardPayload) {
    showDigitalCard(cardPayload);
    return;
  }

  if (!localStorage.getItem("epilink_token")) {
    window.location.href = "index.html";
    return;
  }

  document.getElementById("vaccineForm").addEventListener("submit", handleVaccineSubmit);
  document.getElementById("photoInput").addEventListener("change", handlePhotoUpload);
  document.getElementById("vaccineSearch").addEventListener("input", queueVaccineSearch);
  await loadPublicAppBaseUrl();
  loadVaccinePatients();
});

async function loadVaccinePatients(query = "") {
  try {
    const url = query ? `${PATIENTS_API}/search?q=${encodeURIComponent(query)}` : PATIENTS_API;
    const response = await fetchWithAuth(url);
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Unable to load vaccine records.");

    vaccinePatients = data.filter((patient) => patient.recordType === "vaccine" || patient.vaccineType);
    renderVaccineFolders(vaccinePatients);
  } catch (error) {
    setMessage("vaccineMessage", error.message, true);
  }
}

async function handleVaccineSubmit(event) {
  event.preventDefault();

  const body = {
    fullname: valueOf("vaccineFullname"),
    age: valueOf("vaccineAge"),
    gender: document.getElementById("vaccineGender").value,
    status: "Healthy",
    disease: "",
    location: valueOf("address"),
    contacts: "",
    birthDate: valueOf("birthDate"),
    address: valueOf("address"),
    placeOfBirth: valueOf("placeOfBirth"),
    emergencyContact: valueOf("emergencyContact"),
    bloodType: document.getElementById("bloodType").value,
    vaccineType: valueOf("vaccineType"),
    photoData: selectedPhotoData,
    recordType: "vaccine",
  };

  if (!body.fullname || !body.age || !body.birthDate || !body.address || !body.placeOfBirth || !body.emergencyContact || !body.bloodType || !body.vaccineType) {
    setMessage("vaccineMessage", "Please complete all required vaccine registration fields.", true);
    return;
  }

  try {
    const isUpdate = Boolean(selectedVaccinePatientId);
    const response = await fetchWithAuth(isUpdate ? `${PATIENTS_API}/${selectedVaccinePatientId}` : PATIENTS_API, {
      method: isUpdate ? "PUT" : "POST",
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "Unable to save registration.");

    setMessage("vaccineMessage", isUpdate ? "Vaccine registration updated." : "Vaccine registration saved.");
    clearVaccineForm(false);
    await loadVaccinePatients(document.getElementById("vaccineSearch").value.trim());
  } catch (error) {
    setMessage("vaccineMessage", error.message, true);
  }
}

function renderVaccineFolders(patients) {
  const container = document.getElementById("vaccineFolders");
  document.getElementById("vaccineCount").textContent = `${patients.length} ${patients.length === 1 ? "record" : "records"}`;
  container.innerHTML = "";

  if (!patients.length) {
    container.innerHTML = `<div class="empty-state">No vaccine registrations yet.</div>`;
    return;
  }

  const groups = patients.reduce((folders, patient) => {
    const vaccine = patient.vaccineType || "Unspecified Vaccine";
    folders[vaccine] = folders[vaccine] || [];
    folders[vaccine].push(patient);
    return folders;
  }, {});

  Object.keys(groups).sort().forEach((vaccine) => {
    const section = document.createElement("section");
    section.className = "vaccine-folder";
    section.innerHTML = `
      <button class="folder-heading" type="button" aria-expanded="true">
        <span class="folder-icon" aria-hidden="true"></span>
        <strong>${escapeHtml(vaccine)}</strong>
        <span>${groups[vaccine].length} ${groups[vaccine].length === 1 ? "patient" : "patients"}</span>
      </button>
      <div class="folder-records"></div>
    `;

    const records = section.querySelector(".folder-records");
    groups[vaccine].forEach((patient) => {
      const card = document.createElement("article");
      card.className = "vaccine-record";
      card.innerHTML = `
        <img src="${patientPhoto(patient)}" alt="" />
        <div>
          <h3>${escapeHtml(patient.fullname)}</h3>
          <p>${escapeHtml(patient.age)} years old | ${escapeHtml(patient.bloodType || "Blood type not recorded")}</p>
        </div>
        <div class="card-actions">
          <button class="ghost-button" type="button" data-action="view">View</button>
          <button class="ghost-button" type="button" data-action="edit">Edit</button>
        </div>
      `;
      card.querySelector('[data-action="view"]').addEventListener("click", () => viewVaccinePatient(patient.patientId));
      card.querySelector('[data-action="edit"]').addEventListener("click", () => editVaccinePatient(patient.patientId));
      records.appendChild(card);
    });

    section.querySelector(".folder-heading").addEventListener("click", (event) => {
      const expanded = event.currentTarget.getAttribute("aria-expanded") === "true";
      event.currentTarget.setAttribute("aria-expanded", String(!expanded));
      records.classList.toggle("hidden", expanded);
    });

    container.appendChild(section);
  });
}

function viewVaccinePatient(patientId) {
  const patient = vaccinePatients.find((entry) => entry.patientId === patientId);
  if (!patient) return;

  selectedVaccinePatient = patient;
  document.getElementById("vaccineModalType").textContent = patient.vaccineType || "Vaccine";
  document.getElementById("vaccineModalTitle").textContent = patient.fullname;
  document.getElementById("vaccineModalBody").innerHTML = `
    ${detailItem("Name", patient.fullname)}
    ${detailItem("Age", `${patient.age} years`)}
    ${detailItem("Gender", patient.gender)}
    ${detailItem("Birth Date", formatDateOnly(patient.birthDate))}
    ${detailItem("Address", patient.address)}
    ${detailItem("Place of Birth", patient.placeOfBirth)}
    ${detailItem("Emergency Contact", patient.emergencyContact)}
    ${detailItem("Blood Type", patient.bloodType)}
    ${detailItem("Vaccine Received", patient.vaccineType)}
  `;
  document.getElementById("cardMount").innerHTML = "";
  document.getElementById("vaccineModal").classList.remove("hidden");
}

function editVaccinePatient(patientId) {
  const patient = vaccinePatients.find((entry) => entry.patientId === patientId);
  if (!patient) return;

  selectedVaccinePatientId = patient.patientId;
  selectedPhotoData = patient.photoData || "";
  document.getElementById("vaccinePatientId").value = patient.patientId;
  document.getElementById("vaccineFullname").value = patient.fullname || "";
  document.getElementById("vaccineAge").value = patient.age || "";
  document.getElementById("vaccineGender").value = patient.gender || "Female";
  document.getElementById("birthDate").value = dateInputValue(patient.birthDate);
  document.getElementById("address").value = patient.address || patient.location || "";
  document.getElementById("placeOfBirth").value = patient.placeOfBirth || "";
  document.getElementById("emergencyContact").value = patient.emergencyContact || "";
  document.getElementById("bloodType").value = patient.bloodType || "";
  document.getElementById("vaccineType").value = patient.vaccineType || "";
  document.getElementById("saveVaccineButton").textContent = "Update registration";
  renderPhotoPreview();
  setMessage("vaccineMessage", `Editing ${patient.fullname}.`);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function generateVaccineCard() {
  if (!selectedVaccinePatient) return;
  document.getElementById("cardMount").innerHTML = renderCardPackage(selectedVaccinePatient, true);
}

function renderCardPackage(patient, includeQr) {
  const digitalUrl = `${getPublicAppBaseUrl()}/vaccine.html#card=${encodeURIComponent(patient.patientId)}`;
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(digitalUrl)}`;

  return `
    <div class="vaccine-card-pair">
      <article class="vax-card vax-card-front">
        <div class="vax-security-pattern" aria-hidden="true"></div>
        <div class="vax-card-header">
          <div class="vax-card-brand">
            <span class="vax-card-emblem" aria-hidden="true">+</span>
            <div>
              <span>Republic Health Registry</span>
              <strong>EpiLink Vaccination ID</strong>
            </div>
          </div>
          <span class="vax-card-status">Verified</span>
        </div>
        <div class="vax-card-body">
          <div class="vax-photo-block">
            <img class="vax-photo" src="${patientPhoto(patient)}" alt="" />
            <span>Holder Photo</span>
          </div>
          <div class="vax-identity">
            <span class="vax-label">Card Holder</span>
            <h3>${escapeHtml(patient.fullname)}</h3>
            <div class="vax-id-number">${escapeHtml(patient.patientId || "Pending ID")}</div>
            <div class="vax-field-grid">
              ${cardFact("Gender", patient.gender)}
              ${cardFact("Age", patient.age ? `${patient.age} years` : "")}
              ${cardFact("Birth Date", formatDateOnly(patient.birthDate))}
              ${cardFact("Blood Type", patient.bloodType)}
            </div>
          </div>
        </div>
        <div class="vax-card-footer">
          <span>${escapeHtml(patient.vaccineType || "Vaccine not recorded")}</span>
          <span>Valid digital record</span>
        </div>
      </article>
      <article class="vax-card vax-card-back">
        <div class="vax-security-pattern" aria-hidden="true"></div>
        <div class="vax-card-header">
          <div class="vax-card-brand">
            <span class="vax-card-emblem" aria-hidden="true">ID</span>
            <div>
              <span>Clinical Details</span>
              <strong>Vaccination Record</strong>
            </div>
          </div>
          <span class="vax-card-status">Active</span>
        </div>
        <dl class="vax-back-list">
          ${cardFact("Address", patient.address)}
          ${cardFact("Place of Birth", patient.placeOfBirth)}
          ${cardFact("Emergency Contact", patient.emergencyContact)}
          ${cardFact("Vaccine Received", patient.vaccineType)}
          ${cardFact("Record ID", patient.patientId)}
        </dl>
        <div class="vax-signature-row">
          <span>Authorized Signature</span>
          <strong>EpiLink Registry</strong>
        </div>
      </article>
    </div>
    ${includeQr ? `
      <div class="qr-panel">
        <img src="${qrUrl}" alt="QR code for digital vaccine card" />
        <p>Scan to open the digital copy of this vaccine card.</p>
        <small>${escapeHtml(digitalUrl)}</small>
      </div>
    ` : ""}
  `;
}

function showDigitalCard(patient) {
  document.body.classList.add("digital-card-only");
  document.querySelector(".topbar").classList.add("hidden");
  document.querySelectorAll(".protected-only").forEach((element) => element.classList.add("hidden"));
  document.getElementById("digitalCardView").classList.remove("hidden");
  document.getElementById("publicCardMount").innerHTML = renderCardPackage(patient, false);
}

async function getCardPayloadFromHash() {
  const match = window.location.hash.match(/^#card=(.+)$/);
  if (!match) return null;

  try {
    const response = await fetch(`${PUBLIC_CARD_API}/${encodeURIComponent(decodeURIComponent(match[1]))}`);
    const patient = await response.json();
    if (!response.ok) throw new Error(patient.message || "Unable to load digital card.");
    return patient;
  } catch (error) {
    return null;
  }
}

async function loadPublicAppBaseUrl() {
  try {
    const response = await fetch(APP_INFO_API);
    const info = await response.json();
    if (response.ok && info.baseUrl) publicAppBaseUrl = info.baseUrl;
  } catch (error) {
    publicAppBaseUrl = "";
  }
}

function getPublicAppBaseUrl() {
  if (publicAppBaseUrl) return publicAppBaseUrl;
  if (window.location.protocol === "http:" || window.location.protocol === "https:") {
    return window.location.origin;
  }
  return API_BASE.replace(/\/api$/, "");
}

function handlePhotoUpload(event) {
  const file = event.target.files[0];
  if (!file) {
    selectedPhotoData = "";
    renderPhotoPreview();
    return;
  }

  const reader = new FileReader();
  reader.onload = () => resizePhoto(reader.result);
  reader.readAsDataURL(file);
}

function resizePhoto(source) {
  const image = new Image();
  image.onload = () => {
    const maxSize = 420;
    const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    selectedPhotoData = canvas.toDataURL("image/jpeg", 0.78);
    renderPhotoPreview();
  };
  image.src = source;
}

function renderPhotoPreview() {
  const preview = document.getElementById("photoPreview");
  if (!selectedPhotoData) {
    preview.innerHTML = `<span>No photo selected. The card will use the gender icon.</span>`;
    return;
  }

  preview.innerHTML = `<img src="${selectedPhotoData}" alt="Selected patient photo" /><button class="ghost-button" type="button">Remove</button>`;
  preview.querySelector("button").addEventListener("click", () => {
    selectedPhotoData = "";
    document.getElementById("photoInput").value = "";
    renderPhotoPreview();
  });
}

function patientPhoto(patient) {
  if (patient.photoData) return patient.photoData;
  const gender = String(patient.gender || "").toLowerCase();
  const label = gender === "female" ? "F" : gender === "male" ? "M" : "ID";
  const fill = gender === "female" ? "#ef767a" : gender === "male" ? "#247bff" : "#247b7b";
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180">
      <rect width="180" height="180" rx="24" fill="#eef8fa"/>
      <circle cx="90" cy="66" r="34" fill="${fill}"/>
      <path d="M35 158c8-36 31-55 55-55s47 19 55 55" fill="${fill}"/>
      <text x="90" y="78" text-anchor="middle" font-size="30" font-family="Arial" font-weight="700" fill="white">${label}</text>
    </svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function clearVaccineForm(clearMessage = true) {
  selectedVaccinePatientId = "";
  selectedPhotoData = "";
  document.getElementById("vaccineForm").reset();
  document.getElementById("vaccinePatientId").value = "";
  document.getElementById("vaccineGender").value = "Female";
  document.getElementById("saveVaccineButton").textContent = "Save registration";
  renderPhotoPreview();
  if (clearMessage) setMessage("vaccineMessage", "");
}

function queueVaccineSearch() {
  clearTimeout(vaccineSearchTimer);
  vaccineSearchTimer = setTimeout(() => {
    loadVaccinePatients(document.getElementById("vaccineSearch").value.trim());
  }, 220);
}

async function fetchWithAuth(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body) headers["Content-Type"] = "application/json";
  headers.Authorization = `Bearer ${localStorage.getItem("epilink_token")}`;

  const response = await fetch(url, { ...options, headers });
  if (response.status === 401) {
    logoutVaccine();
    throw new Error("Session expired. Please log in again.");
  }
  return response;
}

function closeVaccineModal() {
  document.getElementById("vaccineModal").classList.add("hidden");
}

function detailItem(label, value) {
  return `
    <div class="detail-item">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value || "Not recorded")}</strong>
    </div>
  `;
}

function cardFact(label, value) {
  return `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value || "Not recorded")}</dd></div>`;
}

function valueOf(id) {
  return document.getElementById(id).value.trim();
}

function dateInputValue(value) {
  if (!value) return "";
  return String(value).slice(0, 10);
}

function formatDateOnly(value) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });
}

function setMessage(id, text, isError = false) {
  const element = document.getElementById(id);
  element.textContent = text || "";
  element.classList.toggle("error", Boolean(isError));
}

function goDashboard() {
  window.location.href = "index.html";
}

function logoutVaccine() {
  localStorage.removeItem("epilink_token");
  window.location.href = "index.html";
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
