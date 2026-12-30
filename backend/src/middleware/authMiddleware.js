const prisma = require("../config/prisma");

const { verifyAccessToken } = require("../utils/tokenUtils");

const { canAccessAccount } = require("../utils/accountState");

const authMiddleware = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authentication token is required",
      });
    }

    const token = authHeader.slice(7).trim();

    const decoded = verifyAccessToken(token);

    const user = await prisma.user.findUnique({
      where: {
        id: decoded.sub,
      },
      select: {
        id: true,
        name: true,
        email: true,
        username: true,
        role: true,
        isActive: true,
        registrationSource: true,
        mustChangePassword: true,
        emailVerifiedAt: true,
        phoneVerifiedAt: true,

        customer: {
          select: {
            id: true,
          },
        },
      },
    });

    if (!canAccessAccount(user)) {
      return res.status(403).json({
        success: false,
        message: "Account access denied",
      });
    }

    req.user = user;

    next();
  } catch (error) {
    if (
      error.name === "TokenExpiredError" ||
      error.name === "JsonWebTokenError" ||
      error.name === "NotBeforeError" ||
      error.message === "Invalid access token"
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired access token",
      });
    }

    console.error("Authentication error:", error.code || error.name);

    return res.status(500).json({
      success: false,
      message: "Authentication failed",
    });
  }
};

module.exports = authMiddleware;
