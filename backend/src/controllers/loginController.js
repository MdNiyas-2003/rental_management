const prisma = require("../config/prisma");

const {
  normalizeEmail,
  normalizeUsername,
  normalizePhone,
  validatePassword,
  hashPassword,
  verifyPassword,
} = require("../utils/authUtils");

const {
  generateAccessToken,
  generateOnboardingToken,
} = require("../utils/tokenUtils");

const {
  getOnboardingStep,
  canAccessAccount,
  hasValidTemporaryPassword,
} = require("../utils/accountState");

// FORMAT USER RESPONSE
const formatUser = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  username: user.username,
  role: user.role,

  registrationSource: user.registrationSource,

  isActive: user.isActive,
  mustChangePassword: user.mustChangePassword,

  emailVerified: Boolean(user.emailVerifiedAt),

  phoneVerified: Boolean(user.phoneVerifiedAt),
});

// COMMON LOGIN
const login = async (req, res) => {
  try {
    const { identifier, email, password } = req.body || {};

    // SUPPORT EXISTING EMAIL LOGIN REQUESTS
    const loginValue = identifier ?? email;

    const normalizedEmail = normalizeEmail(loginValue);

    const normalizedPhone = normalizePhone(loginValue);

    const normalizedUsername = normalizeUsername(loginValue);

    let where;
    let loginType;

    if (normalizedEmail) {
      where = {
        email: normalizedEmail,
      };

      loginType = "EMAIL";
    } else if (normalizedPhone) {
      where = {
        phone: normalizedPhone,
      };

      loginType = "PHONE";
    } else if (normalizedUsername) {
      where = {
        username: normalizedUsername,
      };

      loginType = "USERNAME";
    }

    if (!where || typeof password !== "string") {
      return res.status(400).json({
        success: false,
        message: "Valid login identifier and password are required",
      });
    }

    const user = await prisma.user.findUnique({
      where,
    });

    if (!user || !(await verifyPassword(password, user.password))) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
      });
    }

    // CUSTOMER LOGIN RULES
    if (user.role === "CUSTOMER") {
      if (loginType === "EMAIL" && user.registrationSource !== "LEGACY") {
        return res.status(401).json({
          success: false,
          message: "Use username or verified phone",
        });
      }

      if (loginType === "PHONE" && !user.phoneVerifiedAt) {
        return res.status(401).json({
          success: false,
          message: "Use your username to login",
        });
      }
    } else if (loginType !== "EMAIL") {
      return res.status(401).json({
        success: false,
        message: "Use email to login",
      });
    }

    // CHECK ONBOARDING REQUIREMENT
    const nextStep = getOnboardingStep(user);

    if (nextStep) {
      res.set("Cache-Control", "no-store");

      return res.status(200).json({
        success: true,
        authenticated: false,
        onboardingRequired: true,

        nextStep,

        onboardingToken: generateOnboardingToken(user.id),

        data: formatUser(user),
      });
    }

    // CHECK TEMPORARY PASSWORD EXPIRY
    if (user.mustChangePassword && !hasValidTemporaryPassword(user)) {
      return res.status(403).json({
        success: false,
        message: "Temporary password expired. Contact the rental office.",
      });
    }

    // CHECK ACCOUNT ELIGIBILITY
    if (!canAccessAccount(user)) {
      return res.status(403).json({
        success: false,
        message: "Account is inactive or requires verification",
      });
    }

    const token = generateAccessToken(user.id);

    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,
      authenticated: true,
      onboardingRequired: false,
      message: "Login successful",

      token,
      accessToken: token,

      data: formatUser(user),
    });
  } catch (error) {
    console.error("Login error:", error.code || error.name);

    return res.status(500).json({
      success: false,
      message: "Login failed",
    });
  }
};

// FIRST LOGIN PASSWORD CHANGE
const changeTemporaryPassword = async (req, res) => {
  try {
    const user = req.onboardingUser;

    if (getOnboardingStep(user) !== "CHANGE_PASSWORD") {
      return res.status(403).json({
        success: false,
        message: "Complete the required verification first",
      });
    }

    const { currentPassword, newPassword, confirmPassword } = req.body || {};

    if (!(await verifyPassword(currentPassword, user.password))) {
      return res.status(401).json({
        success: false,
        message: "Invalid temporary password",
      });
    }

    const passwordError = validatePassword(newPassword);

    if (passwordError) {
      return res.status(400).json({
        success: false,
        message: passwordError,
      });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Passwords do not match",
      });
    }

    if (await verifyPassword(newPassword, user.password)) {
      return res.status(400).json({
        success: false,
        message: "New password must be different",
      });
    }

    const hashedPassword = await hashPassword(newPassword);

    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.user.updateMany({
        where: {
          id: user.id,
          password: user.password,
          role: user.role,

          registrationSource: user.registrationSource,

          isActive: true,
          mustChangePassword: true,

          temporaryPasswordExpiresAt: {
            gt: new Date(),
          },

          ...(user.role === "CUSTOMER"
            ? {
                OR: [
                  {
                    emailVerifiedAt: {
                      not: null,
                    },
                  },
                  {
                    phoneVerifiedAt: {
                      not: null,
                    },
                  },
                ],
              }
            : {}),
        },

        data: {
          password: hashedPassword,

          mustChangePassword: false,

          temporaryPasswordExpiresAt: null,
        },
      });

      if (result.count === 1) {
        await tx.refreshToken.updateMany({
          where: {
            userId: user.id,
            revokedAt: null,
          },
          data: {
            revokedAt: new Date(),
          },
        });
      }

      return result.count === 1;
    });

    if (!updated) {
      return res.status(409).json({
        success: false,
        message: "Account state changed. Please login again.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Password changed successfully. Login again.",
    });
  } catch (error) {
    console.error("Password change error:", error.code || error.name);

    return res.status(500).json({
      success: false,
      message: "Password change failed",
    });
  }
};

module.exports = {
  login,
  changeTemporaryPassword,
};
