const readline = require("node:readline/promises");
const { Writable } = require("node:stream");
const { randomUUID } = require("node:crypto");

const BASE_URL = "http://localhost:5000/api";

let muted = false;

const output = new Writable({
  write(chunk, encoding, callback) {
    if (!muted) {
      process.stdout.write(chunk);
    }
    callback();
  },
});

const rl = readline.createInterface({
  input: process.stdin,
  output,
  terminal: true,
});

async function hiddenQuestion(message) {
  process.stdout.write(message);
  muted = true;

  try {
    return await rl.question("");
  } finally {
    muted = false;
    console.log();
  }
}

async function request(path, body, token) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token && {
        Authorization: `Bearer ${token}`,
      }),
    },
    body: JSON.stringify(body),
  });

  const result = await response.json();

  if (!response.ok) {
    const error = new Error(`${response.status}: ${result.message}`);

    error.status = response.status;
    throw error;
  }

  return result;
}

function check(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function test() {
  try {
    // 1. ADMIN LOGIN
    const email = await rl.question("Enter Admin email: ");

    const password = await hiddenQuestion("Enter Admin password (hidden): ");

    const admin = await request("/auth/login", {
      identifier: email.trim(),
      password,
    });

    const adminToken = admin.accessToken || admin.token;

    check(adminToken && admin.data?.role === "ADMIN", "Admin login failed");

    console.log("Admin login successful");

    // 2. CREATE TEST MANAGER
    const uniqueId = randomUUID().slice(0, 8);

    const managerEmail = `manager-${uniqueId}@example.invalid`;

    const manager = await request(
      "/staff",
      {
        name: "First Login Test Manager",
        email: managerEmail,
        employeeId: `DF-${uniqueId}`,
        designation: "Manager",
        status: "Active",
      },
      adminToken,
    );

    const temporaryPassword = manager.credentials?.temporaryPassword;

    check(temporaryPassword, "Temporary password not received");

    console.log("Manager account created: true");
    console.log("Temporary password generated: true");

    // 3. TEMPORARY PASSWORD LOGIN
    const firstLogin = await request("/auth/login", {
      identifier: managerEmail,
      password: temporaryPassword,
    });

    check(
      firstLogin.onboardingRequired === true &&
        firstLogin.nextStep === "CHANGE_PASSWORD" &&
        firstLogin.onboardingToken &&
        !firstLogin.accessToken &&
        !firstLogin.token,
      "First login restriction failed",
    );

    console.log("Password change required: true");
    console.log("Normal access token blocked: true");

    // 4. CHANGE TEMPORARY PASSWORD
    const newPassword = await hiddenQuestion(
      "Enter new Manager password (minimum 8 characters): ",
    );

    await request(
      "/auth/first-login/password",
      {
        currentPassword: temporaryPassword,
        newPassword,
        confirmPassword: newPassword,
      },
      firstLogin.onboardingToken,
    );

    console.log("Password changed successfully: true");

    // 5. CHECK OLD PASSWORD
    let oldPasswordRejected = false;

    try {
      await request("/auth/login", {
        identifier: managerEmail,
        password: temporaryPassword,
      });
    } catch (error) {
      if (error.status !== 401) throw error;
      oldPasswordRejected = true;
    }

    check(oldPasswordRejected, "Old password is still accepted");

    console.log("Old password rejected: true");

    // 6. LOGIN WITH NEW PASSWORD
    const finalLogin = await request("/auth/login", {
      identifier: managerEmail,
      password: newPassword,
    });

    check(
      finalLogin.authenticated === true &&
        finalLogin.onboardingRequired === false &&
        finalLogin.accessToken &&
        finalLogin.data?.role === "MANAGER",
      "New password login failed",
    );

    console.log("New password login successful: true");
    console.log("Correct role: MANAGER");
    console.log("Access token generated: true");

    console.log("\nALL TESTS PASSED");
    console.log("Manager email:", managerEmail);
  } catch (error) {
    console.error("Test failed:", error.message);
    process.exitCode = 1;
  } finally {
    rl.close();
  }
}

test();
