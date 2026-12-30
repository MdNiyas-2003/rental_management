require("dotenv").config();

const prisma = require("./src/config/prisma");
const readline = require("node:readline/promises");
const { Writable } = require("node:stream");

const {
  normalizeEmail,
  validatePassword,
  hashPassword,
} = require("./src/utils/authUtils");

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

async function askPassword(message) {
  process.stdout.write(message);

  hideInput = true;

  try {
    return await rl.question("");
  } finally {
    hideInput = false;
    console.log();
  }
}

async function createAdmin() {
  try {
    // LOCAL DEVELOPMENT ONLY
    if (process.env.NODE_ENV !== "development") {
      throw new Error("Admin bootstrap is allowed only in development");
    }

    const database = new URL(process.env.DATABASE_URL);

    if (!["localhost", "127.0.0.1", "[::1]"].includes(database.hostname)) {
      throw new Error("Use a local development database");
    }

    // CHECK EXISTING ADMIN
    const adminCount = await prisma.user.count({
      where: {
        role: "ADMIN",
      },
    });

    if (adminCount > 0) {
      throw new Error("Admin account already exists");
    }

    const name = (await rl.question("Enter Admin name: ")).trim();

    const email = normalizeEmail(await rl.question("Enter Admin email: "));

    const password = await askPassword("Enter Admin password (hidden): ");

    const confirmPassword = await askPassword("Confirm password (hidden): ");

    if (!name || !email) {
      throw new Error("Valid name and email are required");
    }

    const passwordError = validatePassword(password);

    if (passwordError) {
      throw new Error(passwordError);
    }

    if (password !== confirmPassword) {
      throw new Error("Passwords do not match");
    }

    const confirmation = await rl.question("Type CREATE to confirm: ");

    if (confirmation !== "CREATE") {
      console.log("Cancelled");
      return;
    }

    const hashedPassword = await hashPassword(password);

    const admin = await prisma.$transaction(
      async (tx) => {
        const count = await tx.user.count({
          where: {
            role: "ADMIN",
          },
        });

        if (count > 0) {
          throw new Error("Admin already exists");
        }

        return tx.user.create({
          data: {
            name,
            email,
            password: hashedPassword,
            role: "ADMIN",
            isActive: true,
            registrationSource: "ORGANISATION",
            mustChangePassword: false,

            staff: {
              create: {
                employeeId: "DF-ADMIN-001",
                designation: "Admin",
              },
            },
          },
          select: {
            name: true,
            email: true,
            role: true,
            isActive: true,
          },
        });
      },
      {
        isolationLevel: "Serializable",
      },
    );

    console.log("First Admin created successfully");
    console.table([admin]);
  } catch (error) {
    console.error("Failed:", error.message);
    process.exitCode = 1;
  } finally {
    rl.close();
    await prisma.$disconnect();
  }
}

createAdmin();
