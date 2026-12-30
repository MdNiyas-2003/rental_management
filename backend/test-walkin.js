const readline = require("node:readline/promises");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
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
    // TEST UNAUTHENTICATED CUSTOMER ACCESS
    const unauthorized = await fetch(BASE_URL + "/customers");

    console.log("Unauthenticated access blocked:", unauthorized.status === 401);

    // STAFF LOGIN
    const email = await rl.question("Enter staff email: ");

    const password = await rl.question("Enter staff password: ");

    const login = await request("/auth/login", {
      email,
      password,
    });

    if (login.data.role !== "STAFF") {
      throw new Error("Please use a STAFF account");
    }

    console.log("Staff login successful");

    // CREATE WALK-IN CUSTOMER
    const result = await request(
      "/customers",
      {
        name: "Walk-in Test Customer",
        username: "walkintest01",
        email: "walkintest01@example.invalid",
        phone: "+12025550126",
        address: "Test Address",
        city: "Chennai",
        state: "Tamil Nadu",
      },
      login.token,
    );

    console.log(result.message);
    console.log(result.data);

    console.log(
      "Temporary password generated:",
      Boolean(result.credentials?.temporaryPassword),
    );

    console.log("Password expiry:", result.credentials?.expiresAt);
  } catch (error) {
    console.error("Test failed:", error.message);
    process.exitCode = 1;
  } finally {
    rl.close();
  }
}

test();
