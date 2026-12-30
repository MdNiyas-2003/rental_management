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

const BASE_URL = "http://localhost:5000/api";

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
    const email = await rl.question("Enter Admin email: ");

    process.stdout.write("Enter Admin password (hidden): ");

    hideInput = true;

    const password = await rl.question("");

    hideInput = false;

    console.log();

    // ADMIN LOGIN
    const login = await request("/auth/login", {
      email,
      password,
    });

    if (login.data.role !== "ADMIN") {
      throw new Error("Please use an Admin account");
    }

    console.log("Admin login successful");

    // CREATE TEST MANAGER ACCOUNT
    const result = await request(
      "/staff",
      {
        name: "Test Manager",
        email: "manager-test01@example.invalid",
        employeeId: "DF-TEST-M01",
        designation: "Manager",
        status: "Active",
      },
      login.token,
    );

    console.log(result.message);
    console.log(result.data);

    console.log("Correct role assigned:", result.data.role === "MANAGER");

    console.log(
      "Temporary password generated:",
      Boolean(result.credentials?.temporaryPassword),
    );
  } catch (error) {
    hideInput = false;

    console.error("Test failed:", error.message);

    process.exitCode = 1;
  } finally {
    rl.close();
  }
}

test();
