const jwt = require("jsonwebtoken");
const crypto = require("node:crypto");

const { getSecret } = require("./authUtils");

const ISSUER = "driveflow";

const ACCESS_TOKEN_EXPIRY = "15m";
const ONBOARDING_TOKEN_EXPIRY = "15m";

const REFRESH_TOKEN_EXPIRY = 7 * 24 * 60 * 60 * 1000;

// GENERATE ACCESS TOKEN
const generateAccessToken = (userId) => {
  return jwt.sign(
    {
      type: "access",
    },
    getSecret("AUTH_ACCESS_SECRET"),
    {
      subject: userId,
      issuer: ISSUER,
      audience: "driveflow-access",
      algorithm: "HS256",
      expiresIn: ACCESS_TOKEN_EXPIRY,
      jwtid: crypto.randomUUID(),
    },
  );
};

// VERIFY ACCESS TOKEN
const verifyAccessToken = (token) => {
  const decoded = jwt.verify(token, getSecret("AUTH_ACCESS_SECRET"), {
    issuer: ISSUER,
    audience: "driveflow-access",
    algorithms: ["HS256"],
  });

  if (
    typeof decoded !== "object" ||
    decoded.type !== "access" ||
    typeof decoded.sub !== "string"
  ) {
    throw new Error("Invalid access token");
  }

  return decoded;
};

// GENERATE ONBOARDING TOKEN
const generateOnboardingToken = (userId) => {
  return jwt.sign(
    {
      type: "onboarding",
    },
    getSecret("AUTH_ONBOARDING_SECRET"),
    {
      subject: userId,
      issuer: ISSUER,
      audience: "driveflow-onboarding",
      algorithm: "HS256",
      expiresIn: ONBOARDING_TOKEN_EXPIRY,
      jwtid: crypto.randomUUID(),
    },
  );
};

// VERIFY ONBOARDING TOKEN
const verifyOnboardingToken = (token) => {
  const decoded = jwt.verify(token, getSecret("AUTH_ONBOARDING_SECRET"), {
    issuer: ISSUER,
    audience: "driveflow-onboarding",
    algorithms: ["HS256"],
  });

  if (
    typeof decoded !== "object" ||
    decoded.type !== "onboarding" ||
    typeof decoded.sub !== "string"
  ) {
    throw new Error("Invalid onboarding token");
  }

  return decoded;
};

// HASH REFRESH TOKEN
const hashRefreshToken = (token) => {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    throw new Error("Invalid refresh token");
  }

  return crypto.createHash("sha256").update(token).digest("hex");
};

// CREATE REFRESH TOKEN
const generateRefreshToken = () => {
  const token = crypto.randomBytes(32).toString("base64url");

  return {
    token,
    tokenHash: hashRefreshToken(token),
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_EXPIRY),
  };
};

module.exports = {
  generateAccessToken,
  verifyAccessToken,
  generateOnboardingToken,
  verifyOnboardingToken,
  generateRefreshToken,
  hashRefreshToken,
};
