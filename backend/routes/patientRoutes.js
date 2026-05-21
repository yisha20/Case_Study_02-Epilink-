const express = require("express");

const router = express.Router();
const authMiddleware = require("../middleware/authMiddleware");
const {
  createPatient,
  getPatients,
  updatePatient,
  deletePatient,
  searchPatients,
  getDashboard,
  getHistory,
  exportPatients,
  getVaccineCard,
} = require("../controllers/patientController");

router.get("/vaccine-card/:patientId", getVaccineCard);

router.use(authMiddleware);

router.post("/", createPatient);
router.get("/", getPatients);
router.get("/search", searchPatients);
router.get("/dashboard", getDashboard);
router.get("/history", getHistory);
router.get("/export", exportPatients);
router.put("/:patientId", updatePatient);
router.delete("/:patientId", deletePatient);

module.exports = router;
