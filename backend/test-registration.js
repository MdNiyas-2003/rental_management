const readline = require("node:readline/promises");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

const BASE_URL = "http://localhost:5000/api/auth";

async function request(path, body, token) {
  const headers = {
    "Content-Type": "application/json",
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(BASE_URL + path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(`${response.status}: ${data.message}`);
  }

  return data;
}

async function test() {
  try {
    // CUSTOMER REGISTRATION
    const reg= await request("/register/resume",{
        identifier:"driveflowtest03",
        password:"DriveFlow-Test-2026!",
    });
    // const reg = await request("/register", {
    //   name: "Test Customer",
    //   username: "driveflowtest03",
    //   email: "driveflowtest03@example.invalid",
    //   phone: "+12025550125",
    //   password: "DriveFlow-Test-2026!",
    //   confirmPassword: "DriveFlow-Test-2026!",
    // });

    console.log("Registration successful");
    console.log(reg.data);

    // SEND EMAIL OTP
    const sent = await request(
      "/otp/send",
      { channel: "EMAIL" },
      reg.onboardingToken,
    );

    console.log(sent.message);

    // ENTER OTP
    const otp = await rl.question("Enter Email OTP: ");

    // VERIFY OTP
    const verified = await request(
      "/otp/verify",
      {
        channel: "EMAIL",
        otp: otp.trim(),
      },
      reg.onboardingToken,
    );

    console.log(verified);
  } catch (error) {
    console.error("Test failed:", error.message);
    process.exitCode = 1;
  } finally {
    rl.close();
  }
}

test();
