const HISTORY_API = "http://localhost:5000/api/patients/history";

window.addEventListener("load", () => {
  if (!localStorage.getItem("epilink_token")) {
    window.location.href = "index.html";
    return;
  }

  loadHistory();
});

async function loadHistory() {
  const list = document.getElementById("historyList");
  list.innerHTML = `<div class="empty-state">Loading history...</div>`;

  try {
    const response = await fetch(HISTORY_API, {
      headers: {
        Authorization: `Bearer ${localStorage.getItem("epilink_token")}`,
      },
    });

    if (response.status === 401) {
      logoutHistory();
      return;
    }

    const history = await response.json();
    if (!response.ok) throw new Error(history.message || "Unable to load history.");

    renderHistory(history);
  } catch (error) {
    list.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
  }
}

function renderHistory(history) {
  const list = document.getElementById("historyList");
  document.getElementById("historyCount").textContent = `${history.length} ${history.length === 1 ? "entry" : "entries"}`;
  list.innerHTML = "";

  if (!history.length) {
    list.innerHTML = `<div class="empty-state">No history yet. Add or update a patient to start the timeline.</div>`;
    return;
  }

  history.forEach((entry) => {
    const item = document.createElement("article");
    item.className = `history-item ${String(entry.action).toLowerCase()}`;
    item.innerHTML = `
      <div class="history-marker">${actionIcon(entry.action)}</div>
      <div class="history-content">
        <div class="history-heading">
          <div>
            <span class="status-chip ${String(entry.action).toLowerCase()}">${escapeHtml(actionLabel(entry.action))}</span>
            <h3>${escapeHtml(entry.patientName)}</h3>
          </div>
          <time>${escapeHtml(eventTimeLabel(entry))}</time>
        </div>
        <p>${escapeHtml(entry.description)}</p>
        ${renderSnapshot(entry)}
        <small>Recorded by ${escapeHtml(entry.createdBy || "system")}</small>
      </div>
    `;
    list.appendChild(item);
  });
}

function renderSnapshot(entry) {
  const before = entry.before;
  const after = entry.after;
  const current = after || before;
  if (!current) return "";

  if (entry.action !== "UPDATE") {
    return `
      <div class="history-facts">
        <span>${escapeHtml(current.status || "Unknown")}</span>
        <span>${escapeHtml(current.disease || "General Care")}</span>
        <span>${escapeHtml(current.location || "Unassigned")}</span>
        <span>${escapeHtml(contactText(current.contacts))}</span>
        <span>${escapeHtml(statusTimestampLabel(current))}</span>
      </div>
    `;
  }

  return `
    <div class="change-grid">
      ${changeRow("Status", before.status, after.status)}
      ${changeRow("Disease", before.disease, after.disease)}
      ${changeRow("Location", before.location, after.location)}
      ${changeRow("Contacts", contactText(before.contacts), contactText(after.contacts))}
      ${changeRow("Status time", statusTimestampLabel(before), statusTimestampLabel(after))}
    </div>
  `;
}

function changeRow(label, before, after) {
  const changed = String(before || "") !== String(after || "");
  return `
    <div class="change-row ${changed ? "changed" : ""}">
      <strong>${escapeHtml(label)}</strong>
      <span>${escapeHtml(before || "none")}</span>
      <span>${escapeHtml(after || "none")}</span>
    </div>
  `;
}

function actionLabel(action) {
  if (action === "CREATE") return "Added";
  if (action === "UPDATE") return "Updated";
  if (action === "DELETE") return "Deleted";
  return action || "History";
}

function actionIcon(action) {
  if (action === "CREATE") return "+";
  if (action === "UPDATE") return "~";
  if (action === "DELETE") return "-";
  return "•";
}

function contactText(contacts = []) {
  return contacts.length ? contacts.join(", ") : "No linked contacts";
}

function eventTimeLabel(entry) {
  const eventTime = formatDate(entry.createdAt);
  if (entry.action === "CREATE") return `Added on ${eventTime}`;
  if (entry.action === "UPDATE") return `Updated on ${eventTime}`;
  if (entry.action === "DELETE") return `Deleted on ${eventTime}`;
  return eventTime;
}

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString([], {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function statusTimestampLabel(patient) {
  const status = patient.status || "Status";
  const time = formatDate(patient.statusChangedAt || patient.createdAt);
  if (status === "Infected") return `Infected on ${time}`;
  if (status === "Recovered") return `Recovered on ${time}`;
  if (status === "Under Observation") return `Observed on ${time}`;
  return `Marked ${status.toLowerCase()} on ${time}`;
}

function goDashboard() {
  window.location.href = "index.html";
}

function logoutHistory() {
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
