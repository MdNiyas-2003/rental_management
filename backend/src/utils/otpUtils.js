const crypto = require("node:crypto");

const { getSecret } = require("./authUtils");

// OTP CONFIGURATION
const OTP_EXPIRY_MS = 5 * 60 * 1000;

const OTP_RESEND_COOLDOWN_MS = 60 * 1000;

const OTP_WINDOW_MS = 60 * 60 * 1000;

const OTP_MAX_ATTEMPTS = 5;

const OTP_MAX_SENDS = 5;

// GENERATE SIX-DIGIT OTP
const generateOTP = () => {
  return crypto.randomInt(0, 1000000).toString().padStart(6, "0");
};

// HASH OTP
const hashOTP = (otp, context) => {
  if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
    throw new Error("Invalid OTP format");
  }

  const payload = JSON.stringify([
    context.userId,
    context.channel,
    context.destination,
    new Date(context.expiresAt).toISOString(),
    otp,
  ]);

  return crypto
    .createHmac("sha256", getSecret("OTP_HASH_SECRET"))
    .update(payload)
    .digest("hex");
};

// VERIFY OTP HASH
const verifyOTPHash = (otp, storedHash, context) => {
  if (
    typeof otp !== "string" ||
    !/^\d{6}$/.test(otp) ||
    typeof storedHash !== "string" ||
    !/^[a-fA-F0-9]{64}$/.test(storedHash)
  ) {
    return false;
  }

  const suppliedHash = hashOTP(otp, context);

  return crypto.timingSafeEqual(
    Buffer.from(suppliedHash, "hex"),
    Buffer.from(storedHash, "hex"),
  );
};

// GET OTP EXPIRY DATE
const getOTPExpiry = () => {
  return new Date(Date.now() + OTP_EXPIRY_MS);
};

module.exports = {
  OTP_EXPIRY_MS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_WINDOW_MS,
  OTP_MAX_ATTEMPTS,
  OTP_MAX_SENDS,
  generateOTP,
  hashOTP,
  verifyOTPHash,
  getOTPExpiry,
};
