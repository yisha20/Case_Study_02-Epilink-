require("dotenv").config();

const express = require("express");
const cors = require("cors");
const path = require("path");
const os = require("os");

const authRoutes = require("./routes/authRoutes");
const patientRoutes = require("./routes/patientRoutes");

const app = express();

app.use(cors());
app.use(express.json({ limit: "8mb" }));
app.use(express.static(path.join(__dirname, "../frontend")));

app.get("/api/app-info", (req, res) => {
  const interfaces = os.networkInterfaces();
  const lanAddress = Object.values(interfaces)
    .flat()
    .find((entry) => entry && entry.family === "IPv4" && !entry.internal)?.address;
  const host = lanAddress || req.hostname || "localhost";

  res.json({
    baseUrl: `http://${host}:${PORT}`,
    host,
    port: PORT,
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/patients", patientRoutes);

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
