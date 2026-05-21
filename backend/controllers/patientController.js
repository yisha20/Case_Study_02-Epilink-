const driver = require("../config/db");
const { randomUUID } = require("crypto");

const toNative = (value) => {
  if (value && typeof value.toNumber === "function") return value.toNumber();
  if (value && typeof value.low === "number") return value.low;
  return value;
};

const cleanText = (value, fallback = "") => {
  const text = String(value || "").trim();
  return text || fallback;
};

const parseContacts = (value) => {
  if (Array.isArray(value)) return value.map((name) => cleanText(name)).filter(Boolean);
  return cleanText(value)
    .split(",")
    .map((name) => cleanText(name))
    .filter(Boolean);
};

const patientFromRecord = (record) => {
  const patient = record.get("p").properties;
  return {
    patientId: patient.patientId,
    fullname: patient.fullname,
    age: toNative(patient.age) || 0,
    gender: patient.gender || "Unknown",
    status: patient.status || "Healthy",
    disease: record.get("d") ? record.get("d").properties.name : "",
    location: record.get("l") ? record.get("l").properties.name : "",
    contacts: record.get("contacts") || [],
    birthDate: patient.birthDate || "",
    address: patient.address || "",
    placeOfBirth: patient.placeOfBirth || "",
    emergencyContact: patient.emergencyContact || "",
    bloodType: patient.bloodType || "",
    vaccineType: record.get("v") ? record.get("v").properties.name : patient.vaccineType || "",
    photoData: patient.photoData || "",
    recordType: patient.recordType || "clinical",
    createdAt: patient.createdAt ? patient.createdAt.toString() : null,
    updatedAt: patient.updatedAt ? patient.updatedAt.toString() : null,
    statusChangedAt: patient.statusChangedAt ? patient.statusChangedAt.toString() : null,
  };
};

const historyFromRecord = (record) => {
  const history = record.get("h").properties;
  return {
    historyId: history.historyId,
    action: history.action,
    patientId: history.patientId,
    patientName: history.patientName,
    description: history.description,
    before: history.beforeJson ? JSON.parse(history.beforeJson) : null,
    after: history.afterJson ? JSON.parse(history.afterJson) : null,
    createdBy: history.createdBy || "system",
    createdAt: history.createdAt ? history.createdAt.toString() : null,
  };
};

const patientQuery = `
  MATCH (p:Patient)
  SET p.patientId = coalesce(p.patientId, randomUUID())
  OPTIONAL MATCH (p)-[:HAS_DISEASE]->(d:Disease)
  OPTIONAL MATCH (p)-[:LIVES_IN]->(l:Location)
  OPTIONAL MATCH (p)-[:RECEIVED_VACCINE]->(v:Vaccine)
  OPTIONAL MATCH (p)-[:CONTACT_WITH]->(c:Patient)
  WITH p, d, l, v, collect(DISTINCT c.fullname) AS contacts
`;

const describePatient = (patient) => {
  if (!patient) return "No patient details available.";
  if (patient.recordType === "vaccine" || patient.vaccineType) {
    return `${patient.fullname} received ${patient.vaccineType || "an unspecified vaccine"}.`;
  }
  const contacts = patient.contacts && patient.contacts.length ? ` and is linked to ${patient.contacts.join(", ")}` : "";
  return `${patient.fullname} is ${patient.status} with ${patient.disease} at ${patient.location}${contacts}.`;
};

const describeUpdate = (before, after) => {
  if (!before || !after) return describePatient(after);

  const changes = [];
  ["fullname", "age", "gender", "status", "disease", "location", "birthDate", "address", "placeOfBirth", "emergencyContact", "bloodType", "vaccineType"].forEach((field) => {
    if (String(before[field] || "") !== String(after[field] || "")) {
      changes.push(`${field} changed from ${before[field] || "blank"} to ${after[field] || "blank"}`);
    }
  });

  const oldContacts = (before.contacts || []).join(", ");
  const newContacts = (after.contacts || []).join(", ");
  if (oldContacts !== newContacts) {
    changes.push(`contacts changed from ${oldContacts || "none"} to ${newContacts || "none"}`);
  }

  return changes.length
    ? `${after.fullname}'s profile was updated: ${changes.join("; ")}.`
    : `${after.fullname}'s profile was opened and saved with no visible changes.`;
};

const createHistory = async (tx, { action, before = null, after = null, createdBy = "system" }) => {
  const patient = after || before;
  let description = "";

  if (action === "CREATE") description = `Patient added: ${describePatient(after)}`;
  if (action === "UPDATE") description = describeUpdate(before, after);
  if (action === "DELETE") description = `Patient deleted: ${describePatient(before)}`;

  await tx.run(
    `
    CREATE (h:History {
      historyId: $historyId,
      action: $action,
      patientId: $patientId,
      patientName: $patientName,
      description: $description,
      beforeJson: $beforeJson,
      afterJson: $afterJson,
      createdBy: $createdBy,
      createdAt: datetime()
    })
    WITH h
    OPTIONAL MATCH (p:Patient {patientId: $patientId})
    FOREACH (_ IN CASE WHEN p IS NULL THEN [] ELSE [1] END |
      MERGE (h)-[:ABOUT_PATIENT]->(p)
    )
    `,
    {
      historyId: randomUUID(),
      action,
      patientId: patient ? patient.patientId : "",
      patientName: patient ? patient.fullname : "Unknown patient",
      description,
      beforeJson: before ? JSON.stringify(before) : "",
      afterJson: after ? JSON.stringify(after) : "",
      createdBy,
    }
  );
};

const runPatientList = async (session, search = "") => {
  const hasSearch = Boolean(search);
  const result = await session.run(
    `
    ${patientQuery}
    ${hasSearch ? `
    WHERE toLower(p.fullname) CONTAINS toLower($search)
       OR toLower(p.status) CONTAINS toLower($search)
       OR toLower(coalesce(d.name, "")) CONTAINS toLower($search)
       OR toLower(coalesce(l.name, "")) CONTAINS toLower($search)
       OR toLower(coalesce(v.name, "")) CONTAINS toLower($search)
       OR toLower(coalesce(p.vaccineType, "")) CONTAINS toLower($search)
       OR toLower(coalesce(p.bloodType, "")) CONTAINS toLower($search)
       OR any(contact IN contacts WHERE toLower(contact) CONTAINS toLower($search))
    ` : ""}
    RETURN p, d, l, v, contacts
    ORDER BY p.fullname
    `,
    { search }
  );

  return result.records.map(patientFromRecord);
};

const runPatientById = async (session, patientId) => {
  const result = await session.run(
    `
    ${patientQuery}
    WHERE p.patientId = $patientId
    RETURN p, d, l, v, contacts
    LIMIT 1
    `,
    { patientId }
  );

  return result.records.length ? patientFromRecord(result.records[0]) : null;
};

const buildDashboard = async (session) => {
  const patientsResult = await session.run("MATCH (p:Patient) RETURN count(p) AS total");
  const statusResult = await session.run("MATCH (p:Patient) RETURN coalesce(p.status, 'Healthy') AS label, count(p) AS count ORDER BY count DESC");
  const diseaseResult = await session.run(`
      MATCH (p:Patient)-[:HAS_DISEASE]->(d:Disease)
      RETURN d.name AS label, count(p) AS count
      ORDER BY count DESC, label
      LIMIT 8
    `);
  const locationResult = await session.run(`
      MATCH (p:Patient)-[:LIVES_IN]->(l:Location)
      RETURN l.name AS label, count(p) AS count
      ORDER BY count DESC, label
      LIMIT 8
    `);
  const contactResult = await session.run("MATCH (:Patient)-[r:CONTACT_WITH]->(:Patient) RETURN count(r) AS total");

  const list = (result) =>
    result.records.map((record) => ({
      label: record.get("label"),
      count: toNative(record.get("count")) || 0,
    }));

  return {
    totalPatients: toNative(patientsResult.records[0].get("total")) || 0,
    totalContacts: toNative(contactResult.records[0].get("total")) || 0,
    statuses: list(statusResult),
    diseases: list(diseaseResult),
    locations: list(locationResult),
  };
};

exports.createPatient = async (req, res) => {
  const session = driver.session();

  try {
    const fullname = cleanText(req.body.fullname);
    const age = Number.parseInt(req.body.age, 10);
    const gender = cleanText(req.body.gender, "Unknown");
    const status = cleanText(req.body.status, "Healthy");
    const disease = cleanText(req.body.disease, "General Care");
    const location = cleanText(req.body.location, "Unassigned");
    const contacts = parseContacts(req.body.contacts);
    const birthDate = cleanText(req.body.birthDate);
    const address = cleanText(req.body.address);
    const placeOfBirth = cleanText(req.body.placeOfBirth);
    const emergencyContact = cleanText(req.body.emergencyContact);
    const bloodType = cleanText(req.body.bloodType);
    const vaccineType = cleanText(req.body.vaccineType);
    const photoData = cleanText(req.body.photoData);
    const recordType = cleanText(req.body.recordType, "clinical");
    const isVaccine = recordType === "vaccine";

    if (!fullname || Number.isNaN(age) || age < 0) {
      return res.status(400).json({ message: "Full name and a valid age are required." });
    }

    const patientId = randomUUID();

    await session.executeWrite(async (tx) => {
      await tx.run(
        `
        CREATE (p:Patient {
          patientId: $patientId,
          fullname: $fullname,
          age: $age,
          gender: $gender,
          status: $status,
          birthDate: $birthDate,
          address: $address,
          placeOfBirth: $placeOfBirth,
          emergencyContact: $emergencyContact,
          bloodType: $bloodType,
          vaccineType: $vaccineType,
          photoData: $photoData,
          recordType: $recordType,
          createdAt: datetime(),
          statusChangedAt: datetime()
        })
        WITH p
        FOREACH (_ IN CASE WHEN $isVaccine THEN [] ELSE [1] END |
          MERGE (d:Disease {name: $disease})
          MERGE (l:Location {name: $location})
          MERGE (p)-[:HAS_DISEASE]->(d)
          MERGE (p)-[:LIVES_IN]->(l)
        )
        FOREACH (_ IN CASE WHEN $isVaccine THEN [1] ELSE [] END |
          MERGE (v:Vaccine {name: $vaccineType})
          MERGE (p)-[:RECEIVED_VACCINE]->(v)
        )
        `,
        { patientId, fullname, age, gender, status, disease, location, birthDate, address, placeOfBirth, emergencyContact, bloodType, vaccineType, photoData, recordType, isVaccine }
      );

      if (contacts.length) {
        await tx.run(
          `
          MATCH (p:Patient {patientId: $patientId})
          MATCH (other:Patient)
          WHERE other.fullname IN $contacts AND other.patientId <> $patientId
          MERGE (p)-[:CONTACT_WITH]->(other)
          `,
          { patientId, contacts }
        );
      }

      await createHistory(tx, {
        action: "CREATE",
        after: { patientId, fullname, age, gender, status, disease, location, contacts, birthDate, address, placeOfBirth, emergencyContact, bloodType, vaccineType, photoData, recordType },
        createdBy: req.user ? req.user.username : "system",
      });
    });

    res.status(201).json({ message: "Patient profile created.", patientId });
  } catch (error) {
    res.status(500).json({ message: "Failed to create patient.", error: error.message });
  } finally {
    await session.close();
  }
};

exports.getPatients = async (req, res) => {
  const session = driver.session();

  try {
    res.json(await runPatientList(session));
  } catch (error) {
    res.status(500).json({ message: "Failed to load patients.", error: error.message });
  } finally {
    await session.close();
  }
};

exports.searchPatients = async (req, res) => {
  const session = driver.session();

  try {
    res.json(await runPatientList(session, cleanText(req.query.q)));
  } catch (error) {
    res.status(500).json({ message: "Search failed.", error: error.message });
  } finally {
    await session.close();
  }
};

exports.getVaccineCard = async (req, res) => {
  const session = driver.session();

  try {
    const patient = await runPatientById(session, cleanText(req.params.patientId));
    if (!patient || (patient.recordType !== "vaccine" && !patient.vaccineType)) {
      return res.status(404).json({ message: "Vaccine card not found." });
    }

    res.json(patient);
  } catch (error) {
    res.status(500).json({ message: "Vaccine card failed.", error: error.message });
  } finally {
    await session.close();
  }
};

exports.getDashboard = async (req, res) => {
  const session = driver.session();

  try {
    res.json(await buildDashboard(session));
  } catch (error) {
    res.status(500).json({ message: "Dashboard failed.", error: error.message });
  } finally {
    await session.close();
  }
};

exports.getHistory = async (req, res) => {
  const session = driver.session();

  try {
    const result = await session.run(
      `
      MATCH (h:History)
      RETURN h
      ORDER BY h.createdAt DESC
      LIMIT 100
      `
    );

    res.json(result.records.map(historyFromRecord));
  } catch (error) {
    res.status(500).json({ message: "History failed.", error: error.message });
  } finally {
    await session.close();
  }
};

exports.exportPatients = async (req, res) => {
  const session = driver.session();

  try {
    const patients = await runPatientList(session);
    const dashboard = await buildDashboard(session);
    const historyResult = await session.run("MATCH (h:History) RETURN h ORDER BY h.createdAt DESC LIMIT 1000");
    const payload = {
      app: "EpiLink",
      exportedAt: new Date().toISOString(),
      summary: dashboard,
      patients,
      history: historyResult.records.map(historyFromRecord),
    };

    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", "attachment; filename=epilink-backup.json");
    res.send(JSON.stringify(payload, null, 2));
  } catch (error) {
    res.status(500).json({ message: "Export failed.", error: error.message });
  } finally {
    await session.close();
  }
};

exports.updatePatient = async (req, res) => {
  const session = driver.session();

  try {
    const patientId = cleanText(req.params.patientId);
    const fullname = cleanText(req.body.fullname);
    const age = Number.parseInt(req.body.age, 10);
    const gender = cleanText(req.body.gender, "Unknown");
    const status = cleanText(req.body.status, "Healthy");
    const disease = cleanText(req.body.disease, "General Care");
    const location = cleanText(req.body.location, "Unassigned");
    const contacts = parseContacts(req.body.contacts);
    const birthDate = cleanText(req.body.birthDate);
    const address = cleanText(req.body.address);
    const placeOfBirth = cleanText(req.body.placeOfBirth);
    const emergencyContact = cleanText(req.body.emergencyContact);
    const bloodType = cleanText(req.body.bloodType);
    const vaccineType = cleanText(req.body.vaccineType);
    const photoData = cleanText(req.body.photoData);

    if (!patientId) return res.status(400).json({ message: "Patient id is required." });
    if (!fullname || Number.isNaN(age) || age < 0) {
      return res.status(400).json({ message: "Full name and a valid age are required." });
    }

    const before = await runPatientById(session, patientId);
    if (!before) {
      return res.status(404).json({ message: "Patient not found for update." });
    }
    const recordType = cleanText(req.body.recordType, before.recordType || "clinical");
    const isVaccine = recordType === "vaccine";

    const result = await session.executeWrite(async (tx) => {
      await tx.run(
        `
        MATCH (p:Patient {patientId: $patientId})
        WITH p, p.status AS previousStatus
        OPTIONAL MATCH (p)-[diseaseRel:HAS_DISEASE]->(:Disease)
        DELETE diseaseRel
        WITH p, previousStatus
        OPTIONAL MATCH (p)-[locationRel:LIVES_IN]->(:Location)
        DELETE locationRel
        WITH p, previousStatus
        OPTIONAL MATCH (p)-[vaccineRel:RECEIVED_VACCINE]->(:Vaccine)
        DELETE vaccineRel
        WITH p, previousStatus
        OPTIONAL MATCH (p)-[contactRel:CONTACT_WITH]->(:Patient)
        DELETE contactRel
        WITH p, previousStatus
        SET p.fullname = $fullname,
            p.age = $age,
            p.gender = $gender,
            p.status = $status,
            p.birthDate = $birthDate,
            p.address = $address,
            p.placeOfBirth = $placeOfBirth,
            p.emergencyContact = $emergencyContact,
            p.bloodType = $bloodType,
            p.vaccineType = $vaccineType,
            p.photoData = $photoData,
            p.recordType = $recordType,
            p.updatedAt = datetime(),
            p.statusChangedAt = CASE
              WHEN previousStatus <> $status THEN datetime()
              ELSE coalesce(p.statusChangedAt, datetime())
            END
        WITH p
        FOREACH (_ IN CASE WHEN $isVaccine THEN [] ELSE [1] END |
          MERGE (d:Disease {name: $disease})
          MERGE (l:Location {name: $location})
          MERGE (p)-[:HAS_DISEASE]->(d)
          MERGE (p)-[:LIVES_IN]->(l)
        )
        FOREACH (_ IN CASE WHEN $isVaccine THEN [1] ELSE [] END |
          MERGE (v:Vaccine {name: $vaccineType})
          MERGE (p)-[:RECEIVED_VACCINE]->(v)
        )
        RETURN p
        `,
        { patientId, fullname, age, gender, status, disease, location, birthDate, address, placeOfBirth, emergencyContact, bloodType, vaccineType, photoData, recordType, isVaccine }
      );

      if (contacts.length) {
        await tx.run(
          `
          MATCH (p:Patient {patientId: $patientId})
          MATCH (other:Patient)
          WHERE other.fullname IN $contacts AND other.patientId <> $patientId
          MERGE (p)-[:CONTACT_WITH]->(other)
          `,
          { patientId, contacts }
        );
      }

      return tx.run("MATCH (p:Patient {patientId: $patientId}) RETURN p", { patientId });
    });

    if (!result.records.length) {
      return res.status(404).json({ message: "Patient not found for update." });
    }

    const after = await runPatientById(session, patientId);
    await session.executeWrite((tx) =>
      createHistory(tx, {
        action: "UPDATE",
        before,
        after,
        createdBy: req.user ? req.user.username : "system",
      })
    );

    res.json({ message: "Patient profile updated." });
  } catch (error) {
    res.status(500).json({ message: "Update failed.", error: error.message });
  } finally {
    await session.close();
  }
};

exports.deletePatient = async (req, res) => {
  const session = driver.session();

  try {
    const before = await runPatientById(session, cleanText(req.params.patientId));
    if (!before) {
      return res.status(404).json({ message: "Patient not found." });
    }

    const result = await session.run(
      `
      MATCH (p:Patient {patientId: $patientId})
      WITH p, count(p) AS matched
      DETACH DELETE p
      RETURN matched
      `,
      { patientId: cleanText(req.params.patientId) }
    );

    if (!result.records.length || !toNative(result.records[0].get("matched"))) {
      return res.status(404).json({ message: "Patient not found." });
    }

    await session.executeWrite((tx) =>
      createHistory(tx, {
        action: "DELETE",
        before,
        createdBy: req.user ? req.user.username : "system",
      })
    );

    res.json({ message: "Patient removed from the system." });
  } catch (error) {
    res.status(500).json({ message: "Delete failed.", error: error.message });
  } finally {
    await session.close();
  }
};
