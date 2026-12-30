const ORGANISATION_ROLES = ["ADMIN", "MANAGER", "STAFF", "ACCOUNTANT"];

// CHECK CONTACT VERIFICATION
const hasVerifiedContact = (user) => {
  return Boolean(user.emailVerifiedAt || user.phoneVerifiedAt);
};

// CHECK TEMPORARY PASSWORD EXPIRY
const hasValidTemporaryPassword = (user) => {
  return Boolean(
    user.temporaryPasswordExpiresAt &&
    new Date(user.temporaryPasswordExpiresAt).getTime() > Date.now(),
  );
};

// DETERMINE REQUIRED ONBOARDING STEP
const getOnboardingStep = (user) => {
  if (!user) return null;

  // ONLINE CUSTOMER REGISTRATION
  if (
    user.role === "CUSTOMER" &&
    user.registrationSource === "SELF_REGISTERED" &&
    !user.isActive &&
    !user.mustChangePassword &&
    !hasVerifiedContact(user)
  ) {
    return "VERIFY_CONTACT";
  }

  if (
    !user.isActive ||
    !user.mustChangePassword ||
    !hasValidTemporaryPassword(user)
  ) {
    return null;
  }

  // WALK-IN CUSTOMER
  if (user.role === "CUSTOMER" && user.registrationSource === "STAFF_CREATED") {
    return hasVerifiedContact(user) ? "CHANGE_PASSWORD" : "VERIFY_CONTACT";
  }

  // ORGANISATION ACCOUNT
  if (ORGANISATION_ROLES.includes(user.role)) {
    return "CHANGE_PASSWORD";
  }

  return null;
};

// CHECK FULL ACCOUNT ACCESS
const canAccessAccount = (user) => {
  if (!user || !user.isActive || user.mustChangePassword) {
    return false;
  }

  if (user.role === "CUSTOMER") {
    return hasVerifiedContact(user);
  }

  return ORGANISATION_ROLES.includes(user.role);
};

module.exports = {
  ORGANISATION_ROLES,
  hasVerifiedContact,
  hasValidTemporaryPassword,
  getOnboardingStep,
  canAccessAccount,
};
