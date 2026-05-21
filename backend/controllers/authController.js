const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const driver = require("../config/db");

exports.register = async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ message: "Username and password are required." });
  }

  const session = driver.session();

  try {
    const existing = await session.run(
      `MATCH (u:User {username: $username}) RETURN u LIMIT 1`,
      { username }
    );

    if (existing.records.length) {
      return res.status(400).json({ message: "Username already exists." });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    await session.run(
      `CREATE (:User {username: $username, password: $password})`,
      {
        username,
        password: hashedPassword,
      }
    );

    res.json({ message: "Account created successfully." });
  } catch (error) {
    res.status(500).json({ message: "Registration failed.", error: error.message });
  } finally {
    await session.close();
  }
};

exports.login = async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ message: "Username and password are required." });
  }

  const session = driver.session();

  try {
    const result = await session.run(
      `MATCH (u:User {username: $username}) RETURN u.password AS password LIMIT 1`,
      { username }
    );

    if (!result.records.length) {
      return res.status(400).json({ message: "Invalid username or password." });
    }

    const storedPassword = result.records[0].get("password");
    const valid = await bcrypt.compare(password, storedPassword);

    if (!valid) {
      return res.status(400).json({ message: "Invalid username or password." });
    }

    const token = jwt.sign(
      { username },
      process.env.JWT_SECRET || "verysecuresecret",
      { expiresIn: "1d" }
    );

    res.json({ token });
  } catch (error) {
    res.status(500).json({ message: "Login failed.", error: error.message });
  } finally {
    await session.close();
  }
};