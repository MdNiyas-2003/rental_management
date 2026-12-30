const prisma = require("../config/prisma");
const jwt = require("jsonwebtoken");

const {
  normalizeEmail,
  normalizeUsername,
  normalizePhone,
  validatePassword,
  hashPassword,
  verifyPassword,
  getSecret,
} = require("../utils/authUtils");

const { generateOnboardingToken } = require("../utils/tokenUtils");

const { OTPError, sendOTP, verifyOTP } = require("../services/otpService");

// COMMON ERROR HANDLER
const handleError = (res, error) => {
  if (error instanceof OTPError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }

  if (error.code === "P2002") {
    return res.status(409).json({
      success: false,
      message: "Registration details are already in use",
    });
  }

  console.error("Authentication error:", error.code || error.name);

  return res.status(500).json({
    success: false,
    message: "Authentication request failed",
  });
};

// FORMAT REGISTRATION RESPONSE
const registrationResponse = (user) => ({
  success: true,
  onboardingToken: generateOnboardingToken(user.id),
  data: {
    id: user.id,
    name: user.name,
    username: user.username,
    emailVerified: Boolean(user.emailVerifiedAt),
    phoneVerified: Boolean(user.phoneVerifiedAt),
    isActive: user.isActive,
  },
});

// CUSTOMER SELF REGISTRATION
const register = async (req, res) => {
  try {
    const { name, username, email, phone, password, confirmPassword } =
      req.body || {};

    const normalizedName = typeof name === "string" ? name.trim() : "";

    if (normalizedName.length < 2 || normalizedName.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid full name",
      });
    }

    const normalizedUsername = normalizeUsername(username);

    if (!normalizedUsername) {
      return res.status(400).json({
        success: false,
        message: "Invalid username",
      });
    }

    const normalizedEmail = normalizeEmail(email);

    if (!normalizedEmail) {
      return res.status(400).json({
        success: false,
        message: "Invalid email address",
      });
    }

    const normalizedPhone = normalizePhone(phone);

    if (!normalizedPhone) {
      return res.status(400).json({
        success: false,
        message: "Enter phone number with country code",
      });
    }

    const passwordError = validatePassword(password);

    if (passwordError) {
      return res.status(400).json({
        success: false,
        message: passwordError,
      });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Passwords do not match",
      });
    }

    // CHECK TOKEN CONFIGURATION BEFORE ACCOUNT CREATION
    getSecret("AUTH_ONBOARDING_SECRET");

    const hashedPassword = await hashPassword(password);

    // CREATE USER AND CUSTOMER TOGETHER
    const user = await prisma.user.create({
      data: {
        name: normalizedName,
        username: normalizedUsername,
        email: normalizedEmail,
        phone: normalizedPhone,
        password: hashedPassword,

        role: "CUSTOMER",
        isActive: false,
        registrationSource: "SELF_REGISTERED",

        mustChangePassword: false,

        customer: {
          create: {
            phone: normalizedPhone,
          },
        },
      },
      select: {
        id: true,
        name: true,
        username: true,
        isActive: true,
        emailVerifiedAt: true,
        phoneVerifiedAt: true,
      },
    });

    return res.status(201).json({
      ...registrationResponse(user),
      message: "Registration created. Verify either email or phone.",
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// RESUME INCOMPLETE REGISTRATION
const resumeRegistration = async (req, res) => {
  try {
    const { identifier, password } = req.body || {};

    const username = normalizeUsername(identifier);
    const phone = normalizePhone(identifier);

    if (!username && !phone) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
      });
    }

    const user = await prisma.user.findUnique({
      where: username ? { username } : { phone },
    });

    if (
      !user ||
      !(await verifyPassword(password, user.password)) ||
      user.role !== "CUSTOMER" ||
      user.registrationSource !== "SELF_REGISTERED" ||
      user.isActive ||
      user.mustChangePassword ||
      user.emailVerifiedAt ||
      user.phoneVerifiedAt
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials or registration unavailable",
      });
    }

    return res.status(200).json({
      ...registrationResponse(user),
      message: "Continue account verification",
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// REQUEST OTP
const requestOTP = async (req, res) => {
  try {
    const { channel } = req.body || {};

    const result = await sendOTP(req.onboardingUser.id, channel);

    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
};

// VERIFY CONTACT OTP
const verifyContactOTP = async (req, res) => {
  try {
    const { channel, otp } = req.body || {};

    const result = await verifyOTP(req.onboardingUser.id, channel, otp);

    const { statusCode, ...body } = result;

    return res.status(statusCode || 200).json(body);
  } catch (error) {
    return handleError(res, error);
  }
};

// EXISTING LOGIN - TEMPORARY COMPATIBILITY
const login = async (req, res) => {
  try {
    const { email, password } = req.body || {};

    const normalizedEmail = normalizeEmail(email);

    if (!normalizedEmail || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    const user = await prisma.user.findUnique({
      where: {
        email: normalizedEmail,
      },
    });

    if (
      !user ||
      !user.isActive ||
      !(await verifyPassword(password, user.password))
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }
// PREVENT LOGIN USING TEMPORARY PASSWORD
    if (user.mustChangePassword) {
      return res.status(403).json({
        success: false,
        message: "First login password change is required",
      });
    }
    // NEW CUSTOMERS WILL USE THE NEW LOGIN FLOW
    if (user.role === "CUSTOMER" && user.registrationSource !== "LEGACY") {
      return res.status(403).json({
        success: false,
        message: "Customer login is not available in this development stage",
      });
    }

    // PRESERVE EXISTING JWT FORMAT
    const token = jwt.sign({ userId: user.id }, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || "1d",
    });

    return res.status(200).json({
      success: true,
      message: "Login successful",
      token,
      data: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    return handleError(res, error);
  }
};

module.exports = {
  register,
  resumeRegistration,
  requestOTP,
  verifyContactOTP,
  login,
};
