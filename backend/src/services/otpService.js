const prisma = require("../config/prisma");

const {
  OTP_EXPIRY_MS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_WINDOW_MS,
  OTP_MAX_ATTEMPTS,
  OTP_MAX_SENDS,
  generateOTP,
  hashOTP,
  verifyOTPHash,
} = require("../utils/otpUtils");

const { ensureEmailConfigured, sendEmailOTP } = require("./emailService");

const { ensureSMSConfigured, sendPhoneOTP } = require("./smsService");

class OTPError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = "OTPError";
    this.statusCode = statusCode;
  }
}

// VALIDATE CHANNEL
const validateChannel = (channel) => {
  if (!["EMAIL", "PHONE"].includes(channel)) {
    throw new OTPError("Invalid OTP channel");
  }
};

// RETRY CONCURRENT DATABASE TRANSACTIONS
const runTransaction = async (callback) => {
  const maxRetries = 4;

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await prisma.$transaction(callback, {
        isolationLevel: "Serializable",
      });
    } catch (error) {
      const retryable = ["P2034", "P2002"].includes(error.code);

      if (!retryable || attempt === maxRetries - 1) {
        throw error;
      }
    }
  }
};

// GET CUSTOMER AND VERIFICATION DESTINATION

const getTarget = async (tx, userId, channel) => {
  const user = await tx.user.findUnique({
    where: {
      id: userId,
    },
    select: {
      id: true,
      email: true,
      phone: true,
      role: true,
      isActive: true,
      registrationSource: true,
      mustChangePassword: true,
      temporaryPasswordExpiresAt: true,
      emailVerifiedAt: true,
      phoneVerifiedAt: true,
    },
  });

  if (!user || user.role !== "CUSTOMER") {
    throw new OTPError("Customer account not found", 404);
  }

  const verified = Boolean(user.emailVerifiedAt || user.phoneVerifiedAt);

  if (user.registrationSource === "SELF_REGISTERED") {
    if (user.isActive || user.mustChangePassword || verified) {
      throw new OTPError("Registration is not pending", 409);
    }
  } else if (user.registrationSource === "STAFF_CREATED") {
    if (
      !user.isActive ||
      !user.mustChangePassword ||
      verified ||
      !user.temporaryPasswordExpiresAt ||
      user.temporaryPasswordExpiresAt <= new Date()
    ) {
      throw new OTPError("Walk-in verification is not available", 403);
    }
  } else {
    throw new OTPError("Account verification is unavailable", 403);
  }

  const destination = channel === "EMAIL" ? user.email : user.phone;

  const verifiedAt =
    channel === "EMAIL" ? user.emailVerifiedAt : user.phoneVerifiedAt;

  if (!destination) {
    throw new OTPError("Verification destination is missing");
  }

  return {
    destination,
    verifiedAt,
    registrationSource: user.registrationSource,
    mustChangePassword: user.mustChangePassword,
    emailVerifiedAt: user.emailVerifiedAt,
    phoneVerifiedAt: user.phoneVerifiedAt,
  };
};

// CHECK OTP DELIVERY CONFIGURATION
const ensureDeliveryConfigured = (channel) => {
  try {
    if (channel === "EMAIL") {
      ensureEmailConfigured();
    } else {
      ensureSMSConfigured();
    }
  } catch {
    throw new OTPError("OTP delivery service is unavailable", 503);
  }
};

// SEND OTP
const sendOTP = async (userId, channel) => {
  validateChannel(channel);
  ensureDeliveryConfigured(channel);

  const result = await runTransaction(async (tx) => {
    const target = await getTarget(tx, userId, channel);

    if (target.verifiedAt) {
      throw new OTPError("This contact is already verified", 409);
    }

    const now = new Date();

    const existing = await tx.oTPVerification.findUnique({
      where: {
        userId_channel: {
          userId,
          channel,
        },
      },
    });

    // CHECK RESEND COOLDOWN
    if (
      existing &&
      now.getTime() - existing.lastSentAt.getTime() < OTP_RESEND_COOLDOWN_MS
    ) {
      throw new OTPError(
        "Please wait 60 seconds before requesting another OTP",
        429,
      );
    }

    // CHECK RATE LIMIT WINDOW
    const newWindow =
      !existing ||
      now.getTime() - existing.windowStartedAt.getTime() >= OTP_WINDOW_MS;

    if (!newWindow) {
      if (existing.sendCount >= OTP_MAX_SENDS) {
        throw new OTPError("OTP request limit reached. Try again later.", 429);
      }

      if (existing.attemptCount >= OTP_MAX_ATTEMPTS) {
        throw new OTPError("OTP attempt limit reached. Try again later.", 429);
      }
    }

    const otp = generateOTP();

    const expiresAt = new Date(now.getTime() + OTP_EXPIRY_MS);

    const codeHash = hashOTP(otp, {
      userId,
      channel,
      destination: target.destination,
      expiresAt,
    });

    const data = {
      destination: target.destination,
      codeHash,
      expiresAt,
      consumedAt: null,
      lastSentAt: now,

      sendCount: newWindow ? 1 : existing.sendCount + 1,

      attemptCount: newWindow ? 0 : existing.attemptCount,

      windowStartedAt: newWindow ? now : existing.windowStartedAt,
    };

    await tx.oTPVerification.upsert({
      where: {
        userId_channel: {
          userId,
          channel,
        },
      },
      update: data,
      create: {
        userId,
        channel,
        ...data,
      },
    });

    return {
      otp,
      destination: target.destination,
    };
  });

  // DELIVERY OUTSIDE DATABASE TRANSACTION
  try {
    if (channel === "EMAIL") {
      await sendEmailOTP(result.destination, result.otp);
    } else {
      await sendPhoneOTP(result.destination, result.otp);
    }
  } catch {
    throw new OTPError(
      "OTP delivery failed. Please try again after 60 seconds.",
      503,
    );
  }

  return {
    success: true,
    message: "OTP request accepted",
    expiresIn: OTP_EXPIRY_MS / 1000,
    resendAfter: OTP_RESEND_COOLDOWN_MS / 1000,
  };
};

// VERIFY OTP
const verifyOTP = async (userId, channel, otp) => {
  validateChannel(channel);
  ensureDeliveryConfigured(channel);

  return runTransaction(async (tx) => {
    const target = await getTarget(tx, userId, channel);

    if (target.verifiedAt) {
      return {
        success: false,
        statusCode: 409,
        message: "Contact is already verified",
      };
    }

    const record = await tx.oTPVerification.findUnique({
      where: {
        userId_channel: {
          userId,
          channel,
        },
      },
    });

    const now = new Date();

    if (
      !record ||
      record.consumedAt ||
      record.expiresAt <= now ||
      record.destination !== target.destination
    ) {
      return {
        success: false,
        statusCode: 400,
        message: "OTP is invalid or expired",
      };
    }

    if (record.attemptCount >= OTP_MAX_ATTEMPTS) {
      return {
        success: false,
        statusCode: 429,
        message: "Maximum verification attempts reached",
      };
    }

    const isValid = verifyOTPHash(otp, record.codeHash, {
      userId,
      channel,
      destination: record.destination,
      expiresAt: record.expiresAt,
    });

    if (!isValid) {
      await tx.oTPVerification.update({
        where: {
          id: record.id,
        },
        data: {
          attemptCount: {
            increment: 1,
          },
        },
      });

      return {
        success: false,
        statusCode: 400,
        message: "Incorrect OTP",
        remainingAttempts: OTP_MAX_ATTEMPTS - record.attemptCount - 1,
      };
    }

    // CONSUME SUCCESSFUL OTP
    await tx.oTPVerification.update({
      where: {
        id: record.id,
      },
      data: {
        consumedAt: now,
      },
    });

    // PREPARE VERIFICATION UPDATE
    const updateData =
      channel === "EMAIL" ? { emailVerifiedAt: now } : { phoneVerifiedAt: now };

    // ACTIVATE SELF-REGISTERED CUSTOMER
    if (
      target.registrationSource === "SELF_REGISTERED" &&
      !target.mustChangePassword
    ) {
      updateData.isActive = true;
    }

    const updatedUser = await tx.user.update({
      where: {
        id: userId,
      },
      data: updateData,
      select: {
        emailVerifiedAt: true,
        phoneVerifiedAt: true,
        isActive: true,
      },
    });

    return {
      success: true,
      statusCode: 200,
      message: updatedUser.isActive
        ? "Account verification successful"
        : `${channel} verification successful`,

      emailVerified: Boolean(updatedUser.emailVerifiedAt),

      phoneVerified: Boolean(updatedUser.phoneVerifiedAt),

      accountActive: updatedUser.isActive,
    };
  });
};

module.exports = {
  OTPError,
  sendOTP,
  verifyOTP,
};
