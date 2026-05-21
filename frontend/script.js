const API_BASE = "http://localhost:5000/api";
const AUTH_API = `${API_BASE}/auth`;
const PATIENTS_API = `${API_BASE}/patients`;

let authMode = "login";
let selectedPatientId = "";
let selectedPatientFullname = "";
let loadedPatients = [];
let statusChart = null;
let diseaseChart = null;
let searchTimer = null;

window.addEventListener("load", () => {
  document.getElementById("authForm").addEventListener("submit", handleAuthSubmit);
  document.getElementById("patientForm").addEventListener("submit", handlePatientSubmit);
  document.getElementById("search").addEventListener("input", queueSearch);

  if (localStorage.getItem("epilink_token")) {
    showAppView();
    refreshWorkspace();
  } else {
    showAuthView();
  }
});

function switchAuthMode(mode) {
  authMode = mode;
  document.getElementById("loginTab").classList.toggle("active", mode === "login");
  document.getElementById("registerTab").classList.toggle("active", mode === "register");
  document.getElementById("auth-title").textContent = mode === "login" ? "Sign in" : "Create account";
  document.getElementById("authSubmit").textContent = mode === "login" ? "Login" : "Register";
  setMessage("authMessage", "");
}

function showAuthView() {
  document.getElementById("appHeader").classList.add("hidden");
  document.getElementById("auth-view").classList.remove("hidden");
  document.getElementById("app-view").classList.add("hidden");
  document.getElementById("logoutButton").classList.add("hidden");
}

function showAppView() {
  document.getElementById("appHeader").classList.remove("hidden");
  document.getElementById("auth-view").classList.add("hidden");
  document.getElementById("app-view").classList.remove("hidden");
  document.getElementById("logoutButton").classList.remove("hidden");
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  const username = document.getElementById("username").value.trim();
  const password = document.getElementById("password").value.trim();

  if (!username || !password) {
    setMessage("authMessage", "Please enter both username and password.", true);
    return;
  }

  try {
    const endpoint = authMode === "login" ? "login" : "register";
    const response = await fetch(`${AUTH_API}/${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const result = await response.json();

    if (!response.ok) throw new Error(result.message || "Authentication failed.");

    if (authMode === "register") {
      setMessage("authMessage", "Account created. You can now log in.");
      switchAuthMode("login");
      return;
    }

    localStorage.setItem("epilink_token", result.token);
    showAppView();
    await refreshWorkspace();
  } catch (error) {
    setMessage("authMessage", error.message, true);
  }
}

async function fetchWithAuth(url, options = {}) {
  const token = localStorage.getItem("epilink_token");
  const headers = { ...(options.headers || {}) };

  if (options.body) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(url, { ...options, headers });
  if (response.status === 401) {
    logout();
    throw new Error("Session expired. Please log in again.");
  }
  return response;
}

async function refreshWorkspace() {
  await Promise.all([loadPatients(), loadDashboard()]);
}

async function loadPatients(query = "") {
  try {
    const url = query ? `${PATIENTS_API}/search?q=${encodeURIComponent(query)}` : PATIENTS_API;
    const response = await fetchWithAuth(url);
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Unable to load patients.");

    loadedPatients = data;
    renderPatientList(data);
    updateLocalSummary(data);
  } catch (error) {
    setMessage("formMessage", error.message, true);
  }
}

async function loadDashboard() {
  try {
    const response = await fetchWithAuth(`${PATIENTS_API}/dashboard`);
    const dashboard = await response.json();
    if (!response.ok) throw new Error(dashboard.message || "Unable to load dashboard.");

    updateDashboard(dashboard);
  } catch (error) {
    setMessage("formMessage", error.message, true);
  }
}

function renderPatientList(patients) {
  const container = document.getElementById("patientList");
  document.getElementById("resultCount").textContent = `${patients.length} ${patients.length === 1 ? "record" : "records"}`;
  container.innerHTML = "";

  if (!patients.length) {
    container.innerHTML = `<div class="empty-state">No matching profiles yet.</div>`;
    return;
  }

  patients.forEach((patient) => {
    const article = document.createElement("article");
    article.className = "patient-card";
    article.innerHTML = `
      <div class="patient-card-top">
        <div>
          <h3>${escapeHtml(patient.fullname)}</h3>
        </div>
        <span class="status-chip ${statusClass(patient.status)}">${escapeHtml(patient.status)}</span>
      </div>
      <div class="card-actions">
        <button class="ghost-button icon-only" type="button" data-action="view" aria-label="View ${escapeHtml(patient.fullname)}">
          <img src="assets/icon-view.png" alt="" />
        </button>
        <button class="ghost-button icon-only" type="button" data-action="edit" aria-label="Edit ${escapeHtml(patient.fullname)}">
          <img src="assets/icon-edit.png" alt="" />
        </button>
        <button class="danger-button icon-only" type="button" data-action="delete" aria-label="Delete ${escapeHtml(patient.fullname)}">
          <img src="assets/icon-delete.png" alt="" />
        </button>
      </div>
    `;
    article.querySelector('[data-action="view"]').addEventListener("click", () => viewPatient(patient.patientId));
    article.querySelector('[data-action="edit"]').addEventListener("click", () => editPatient(patient.patientId));
    article.querySelector('[data-action="delete"]').addEventListener("click", () => deletePatient(patient.patientId));
    container.appendChild(article);
  });
}

function updateLocalSummary(patients) {
  document.getElementById("summaryTotal").textContent = patients.length;
  document.getElementById("summaryInfected").textContent = patients.filter((p) => p.status === "Infected").length;
  document.getElementById("summaryRecovered").textContent = patients.filter((p) => p.status === "Recovered").length;
}

function updateDashboard(dashboard) {
  document.getElementById("summaryTotal").textContent = dashboard.totalPatients || 0;
  document.getElementById("summaryContacts").textContent = dashboard.totalContacts || 0;
  document.getElementById("summaryInfected").textContent = countByLabel(dashboard.statuses, "Infected");
  document.getElementById("summaryRecovered").textContent = countByLabel(dashboard.statuses, "Recovered");
  drawBarChart("statusChart", "status", dashboard.statuses, ["#38a3a5", "#ef767a", "#57cc99", "#f9c74f"]);
  drawBarChart("diseaseChart", "disease", dashboard.diseases, ["#4ea8de", "#80ed99", "#ffafcc", "#bdb2ff", "#ffd166"]);
}

function drawBarChart(canvasId, type, rows, colors) {
  const ctx = document.getElementById(canvasId).getContext("2d");
  const existing = type === "status" ? statusChart : diseaseChart;
  if (existing) existing.destroy();

  const chart = new Chart(ctx, {
    type: "bar",
    data: {
      labels: rows.map((row) => row.label),
      datasets: [{
        label: "Profiles",
        data: rows.map((row) => row.count),
        backgroundColor: rows.map((_, index) => colors[index % colors.length]),
        borderRadius: 8,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false }, ticks: { color: "#577083" } },
        y: { beginAtZero: true, precision: 0, grid: { color: "rgba(87,112,131,.14)" }, ticks: { color: "#577083" } },
      },
    },
  });

  if (type === "status") statusChart = chart;
  if (type === "disease") diseaseChart = chart;
}

async function handlePatientSubmit(event) {
  event.preventDefault();
  const body = {
    fullname: document.getElementById("fullname").value.trim(),
    age: document.getElementById("age").value.trim(),
    gender: document.getElementById("gender").value,
    status: document.getElementById("status").value,
    disease: document.getElementById("disease").value.trim(),
    location: document.getElementById("location").value.trim(),
    contacts: document.getElementById("contacts").value.trim(),
    oldFullname: selectedPatientFullname,
  };

  if (!body.fullname || !body.age) {
    setMessage("formMessage", "Full name and age are required.", true);
    return;
  }

  try {
    const isUpdate = Boolean(selectedPatientId);
    const response = await fetchWithAuth(isUpdate ? `${PATIENTS_API}/${selectedPatientId}` : PATIENTS_API, {
      method: isUpdate ? "PUT" : "POST",
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "Unable to save patient.");

    setMessage("formMessage", result.message);
    clearForm(false);
    await refreshWorkspace();
  } catch (error) {
    setMessage("formMessage", error.message, true);
  }
}

function editPatient(patientId) {
  const patient = loadedPatients.find((entry) => entry.patientId === patientId);
  if (!patient) return;

  selectedPatientId = patient.patientId;
  selectedPatientFullname = patient.fullname;
  document.getElementById("patientId").value = patient.patientId;
  document.getElementById("fullname").value = patient.fullname;
  document.getElementById("age").value = patient.age;
  document.getElementById("gender").value = patient.gender;
  document.getElementById("status").value = patient.status;
  document.getElementById("disease").value = patient.disease;
  document.getElementById("location").value = patient.location;
  document.getElementById("contacts").value = patient.contacts.join(", ");
  document.getElementById("savePatientButton").textContent = "Update patient";
  setMessage("formMessage", `Editing ${patient.fullname}.`);
}

function viewPatient(patientId) {
  const patient = loadedPatients.find((entry) => entry.patientId === patientId);
  if (!patient) return;

  const modal = document.getElementById("patientModal");
  const status = document.getElementById("patientModalStatus");
  status.className = `status-chip ${statusClass(patient.status)}`;
  status.textContent = patient.status;
  document.getElementById("patientModalTitle").textContent = patient.fullname;
  document.getElementById("patientModalBody").innerHTML = `
    ${detailItem("Age", `${patient.age} years`)}
    ${detailItem("Gender", patient.gender)}
    ${detailItem("Disease", patient.disease)}
    ${detailItem("Location", patient.location)}
    ${detailItem("Contacts", patient.contacts.length ? patient.contacts.join(", ") : "No linked contacts")}
  `;
  modal.classList.remove("hidden");
}

function closePatientModal() {
  document.getElementById("patientModal").classList.add("hidden");
}

function detailItem(label, value) {
  return `
    <div class="detail-item">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value || "Not recorded")}</strong>
    </div>
  `;
}

async function deletePatient(patientId) {
  if (!patientId || !confirm("Delete this patient profile?")) return;

  try {
    const response = await fetchWithAuth(`${PATIENTS_API}/${patientId}`, { method: "DELETE" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "Unable to delete patient.");

    if (selectedPatientId === patientId) clearForm(false);
    await refreshWorkspace();
  } catch (error) {
    setMessage("formMessage", error.message, true);
  }
}

function clearForm(clearMessage = true) {
  selectedPatientId = "";
  selectedPatientFullname = "";
  document.getElementById("patientForm").reset();
  document.getElementById("patientId").value = "";
  document.getElementById("gender").value = "Female";
  document.getElementById("status").value = "Healthy";
  document.getElementById("savePatientButton").textContent = "Save patient";
  if (clearMessage) setMessage("formMessage", "");
}

function queueSearch() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    await loadPatients(document.getElementById("search").value.trim());
  }, 220);
}

async function exportBackup() {
  try {
    const response = await fetchWithAuth(`${PATIENTS_API}/export`);
    if (!response.ok) {
      const result = await response.json();
      throw new Error(result.message || "Unable to export backup.");
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "epilink-backup.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch (error) {
    setMessage("formMessage", error.message, true);
  }
}

function openHistory() {
  window.location.href = "history.html";
}

function openVaccines() {
  window.location.href = "vaccine.html";
}

function logout() {
  localStorage.removeItem("epilink_token");
  loadedPatients = [];
  showAuthView();
}

function countByLabel(rows, label) {
  const row = rows.find((entry) => entry.label === label);
  return row ? row.count : 0;
}

function setMessage(id, text, isError = false) {
  const element = document.getElementById(id);
  element.textContent = text || "";
  element.classList.toggle("error", Boolean(isError));
}

function statusClass(status) {
  return String(status || "").toLowerCase().replace(/\s+/g, "-");
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
