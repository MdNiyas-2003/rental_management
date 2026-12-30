const ensureEmailConfigured = () => {
  const mode = process.env.EMAIL_OTP_MODE;

  if (mode === "console") {
    if (process.env.NODE_ENV !== "development") {
      throw new Error("Console OTP is allowed only in development");
    }

    return;
  }

  if (mode !== "brevo") {
    throw new Error("Invalid email OTP mode");
  }

  if (!process.env.BREVO_API_KEY || !process.env.BREVO_SENDER_EMAIL) {
    throw new Error("Brevo configuration is missing");
  }
};

const sendEmailOTP = async (email, otp) => {
  ensureEmailConfigured();

  // DEVELOPMENT MODE
  if (process.env.EMAIL_OTP_MODE === "console") {
    console.log(`[DEV] Email OTP: ${otp}`);
    return;
  }

  // REAL EMAIL DELIVERY
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": process.env.BREVO_API_KEY,
    },
    body: JSON.stringify({
      sender: {
        name: process.env.BREVO_SENDER_NAME || "DriveFlow",
        email: process.env.BREVO_SENDER_EMAIL,
      },
      to: [
        {
          email: email,
        },
      ],
      subject: "DriveFlow - Email Verification",
      textContent:
        `Your DriveFlow verification code is${otp}.\n\n` +
        "This code expires in 5 minutes.\n" +
        "Do not share this code with anyone.",
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`Email delivery failed: HTTP ${response.status}`);
  }
};

module.exports = {
  ensureEmailConfigured,
  sendEmailOTP,
};
