const bcrypt = require("bcryptjs");
const crypto = require("node:crypto");

const BCRYPT_ROUNDS = 12;

// NORMALIZE EMAIL
const normalizeEmail = (email) => {
  if (typeof email !== "string") return null;

  const value = email.trim().toLowerCase();

  if (value.length > 254 || !/^[^\s@]+@[^\s@]+.[^\s@]+$/.test(value)) {
    return null;
  }

  return value;
};

// NORMALIZE USERNAME
const normalizeUsername = (username) => {
  if (typeof username !== "string") return null;

  const value = username.trim().toLowerCase();

  if (!/^[a-z][a-z0-9._]{2,29}$/.test(value)) {
    return null;
  }

  return value;
};

// NORMALIZE PHONE NUMBER
const normalizePhone = (phone) => {
  if (typeof phone !== "string") return null;

  const value = phone.trim().replace(/[\s()-]/g, "");

  if (!/^\+[1-9]\d{7,14}$/.test(value)) {
    return null;
  }

  return value;
};

// VALIDATE NEW PASSWORD
const validatePassword = (password) => {
  if (typeof password !== "string") {
    return "Password is required";
  }

  if ([...password].length < 8) {
    return "Password must contain at least 8 characters";
  }

  if (Buffer.byteLength(password, "utf8") > 72) {
    return "Password must not exceed 72 bytes";
  }

  return null;
};

// HASH PASSWORD
const hashPassword = async (password) => {
  const validationError = validatePassword(password);

  if (validationError) {
    throw new Error(validationError);
  }

  return bcrypt.hash(password, BCRYPT_ROUNDS);
};

// VERIFY PASSWORD
const verifyPassword = async (password, hashedPassword) => {
  if (
    typeof password !== "string" ||
    typeof hashedPassword !== "string" ||
    !password ||
    Buffer.byteLength(password, "utf8") > 72
  ) {
    return false;
  }

  return bcrypt.compare(password, hashedPassword);
};

// GENERATE TEMPORARY PASSWORD
const generateTemporaryPassword = () => {
  return crypto.randomBytes(18).toString("base64url");
};

// READ SECURE SECRET
const getSecret = (name) => {
  const value = process.env[name];

  if (typeof value !== "string" || !/^[a-fA-F0-9]{64}$/.test(value)) {
    throw new Error(`${name} must contain a 32-byte hexadecimal secret`);
  }

  return Buffer.from(value, "hex");
};

module.exports = {
  normalizeEmail,
  normalizeUsername,
  normalizePhone,
  validatePassword,
  hashPassword,
  verifyPassword,
  generateTemporaryPassword,
  getSecret,
};
