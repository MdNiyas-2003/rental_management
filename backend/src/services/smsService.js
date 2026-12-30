const ensureSMSConfigured = () => {
  if (
    process.env.NODE_ENV === "development" &&
    process.env.PHONE_OTP_MODE === "console"
  ) {
    return;
  }

  throw new Error("Production SMS provider is not configured");
};

const sendPhoneOTP = async (phone, otp) => {
  ensureSMSConfigured();

  console.log(`[DEV] Phone OTP: ${otp}`);
};

module.exports = {
  ensureSMSConfigured,
  sendPhoneOTP,
};
