const express = require("express");

const { rateLimit } = require("express-rate-limit");

const {
  register,
  resumeRegistration,
  requestOTP,
  verifyContactOTP,
} = require("../controllers/authController");

const {
  login,
  changeTemporaryPassword,
} = require("../controllers/loginController");

const onboardingMiddleware = require("../middleware/onboardingMiddleware");

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many authentication requests",
  },
});

const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many OTP requests",
  },
});

const developmentOnly = (req, res, next) => {
  if (process.env.NODE_ENV !== "development") {
    return res.status(503).json({
      success: false,
      message: "Feature is not yet available",
    });
  }

  next();
};

const verificationOnly = (req, res, next) => {
  if (req.onboardingStep !== "VERIFY_CONTACT") {
    return res.status(403).json({
      success: false,
      message: "Contact verification is not required",
    });
  }

  next();
};

router.post("/register", developmentOnly, authLimiter, register);

router.post(
  "/register/resume",
  developmentOnly,
  authLimiter,
  resumeRegistration,
);

router.post(
  "/otp/send",
  developmentOnly,
  otpLimiter,
  onboardingMiddleware,
  verificationOnly,
  requestOTP,
);

router.post(
  "/otp/verify",
  developmentOnly,
  otpLimiter,
  onboardingMiddleware,
  verificationOnly,
  verifyContactOTP,
);

router.post("/login", authLimiter, login);

router.post(
  "/first-login/password",
  developmentOnly,
  authLimiter,
  onboardingMiddleware,
  changeTemporaryPassword,
);

module.exports = router;
