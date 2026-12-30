const prisma = require("../config/prisma");

const { verifyOnboardingToken } = require("../utils/tokenUtils");

const { getOnboardingStep } = require("../utils/accountState");

const onboardingMiddleware = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Onboarding token required",
      });
    }

    const token = authHeader.slice(7).trim();

    const decoded = verifyOnboardingToken(token);

    const user = await prisma.user.findUnique({
      where: {
        id: decoded.sub,
      },
    });

    const nextStep = getOnboardingStep(user);

    if (!nextStep) {
      return res.status(403).json({
        success: false,
        message: "Onboarding is not available",
      });
    }

    req.onboardingUser = user;
    req.onboardingStep = nextStep;

    next();
  } catch (error) {
    if (
      error.name === "TokenExpiredError" ||
      error.name === "JsonWebTokenError" ||
      error.name === "NotBeforeError"
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired onboarding token",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Onboarding authentication failed",
    });
  }
};

module.exports = onboardingMiddleware;
