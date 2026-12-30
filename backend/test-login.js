const readline = require("node:readline/promises");
const { Writable } = require("node:stream");

let hideInput = false;

const output = new Writable({
  write(chunk, encoding, callback) {
    if (!hideInput) {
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

async function test() {
  try {
    const identifier = await rl.question("Enter email or username: ");

    process.stdout.write("Enter password (hidden): ");

    hideInput = true;

    const password = await rl.question("");

    hideInput = false;

    console.log();

    const response = await fetch("http://localhost:5000/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        identifier,
        password,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(`${response.status}: ${data.message}`);
    }

    console.log("Login request successful");

    console.log({
      authenticated: data.authenticated,
      onboardingRequired: data.onboardingRequired,
      nextStep: data.nextStep,
      role: data.data?.role,
      accessTokenGenerated: Boolean(data.accessToken),
      onboardingTokenGenerated: Boolean(data.onboardingToken),
    });
  } catch (error) {
    console.error("Test failed:", error.message);
  } finally {
    hideInput = false;
    rl.close();
  }
}

test();
