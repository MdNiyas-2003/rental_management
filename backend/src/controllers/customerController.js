const prisma = require("../config/prisma");

const {
  normalizeEmail,
  normalizeUsername,
  normalizePhone,
  hashPassword,
  generateTemporaryPassword,
} = require("../utils/authUtils");

const CUSTOMER_INCLUDE = {
  user: {
    select: {
      name: true,
      email: true,
      username: true,
      phone: true,
      isActive: true,
      registrationSource: true,
      mustChangePassword: true,
      emailVerifiedAt: true,
      phoneVerifiedAt: true,
    },
  },
};

// VALIDATION ERROR
class ValidationError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

// OPTIONAL TEXT VALIDATION
const optionalText = (value, field, max = 250) => {
  if (value === undefined || value === null) {
    return null;
  }

  if (typeof value !== "string") {
    throw new ValidationError(`Invalid ${field}`);
  }

  const text = value.trim();

  if (text.length > max) {
    throw new ValidationError(`${field} is too long`);
  }

  return text || null;
};

// FORMAT RESPONSE
const formatCustomer = (customer) => ({
  id: customer.id,
  userId: customer.userId,
  name: customer.user.name,
  email: customer.user.email,
  username: customer.user.username,
  phone: customer.phone,
  licenseNumber: customer.licenseNumber,
  address: customer.address,
  city: customer.city,
  state: customer.state,
  status: customer.user.isActive ? "Active" : "Inactive",

  registrationSource: customer.user.registrationSource,
  mustChangePassword: customer.user.mustChangePassword,

  emailVerified: Boolean(customer.user.emailVerifiedAt),

  phoneVerified: Boolean(customer.user.phoneVerifiedAt),

  createdAt: customer.createdAt,
});

// HANDLE ERRORS
const handleError = (res, error) => {
  if (error instanceof ValidationError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }

  if (error.code === "P2002") {
    return res.status(409).json({
      success: false,
      message: "Email, username, phone or licence number already exists",
    });
  }

  if (error.code === "P2003") {
    return res.status(409).json({
      success: false,
      message: "This customer has existing related records",
    });
  }

  if (error.code === "P2025") {
    return res.status(404).json({
      success: false,
      message: "Customer not found",
    });
  }

  console.error("Customer operation failed:", error.code || error.name);

  return res.status(500).json({
    success: false,
    message: "Customer operation failed",
  });
};

// CREATE WALK-IN CUSTOMER
const createCustomer = async (req, res) => {
  try {
    if (req.user?.role !== "STAFF") {
      throw new ValidationError("Only staff can create walk-in customers", 403);
    }

    const staff = await prisma.staff.findUnique({
      where: {
        userId: req.user.id,
      },
      select: {
        id: true,
      },
    });

    if (!staff) {
      throw new ValidationError("Staff profile not found", 403);
    }

    const {
      name,
      username,
      email,
      phone,
      licenseNumber,
      address,
      city,
      state,
    } = req.body || {};

    const normalizedName = optionalText(name, "Name", 100);

    if (!normalizedName || normalizedName.length < 2) {
      throw new ValidationError("Enter a valid customer name");
    }

    const normalizedUsername = normalizeUsername(username);

    const normalizedEmail = normalizeEmail(email);

    const normalizedPhone = normalizePhone(phone);

    if (!normalizedUsername || !normalizedEmail || !normalizedPhone) {
      throw new ValidationError(
        "Valid username, email and phone number are required",
      );
    }

    // GENERATE TEMPORARY CREDENTIALS
    const temporaryPassword = generateTemporaryPassword();

    const hashedPassword = await hashPassword(temporaryPassword);

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    // CREATE USER AND CUSTOMER
    const customer = await prisma.customer.create({
      data: {
        phone: normalizedPhone,

        licenseNumber:
          optionalText(licenseNumber, "Licence number", 100)?.toUpperCase() ||
          null,

        address: optionalText(address, "Address", 500),
        city: optionalText(city, "City", 100),
        state: optionalText(state, "State", 100),

        user: {
          create: {
            name: normalizedName,
            username: normalizedUsername,
            email: normalizedEmail,
            phone: normalizedPhone,
            password: hashedPassword,

            role: "CUSTOMER",
            isActive: true,

            registrationSource: "STAFF_CREATED",

            createdById: req.user.id,

            mustChangePassword: true,
            temporaryPasswordExpiresAt: expiresAt,
          },
        },
      },
      include: CUSTOMER_INCLUDE,
    });

    res.set("Cache-Control", "no-store");

    return res.status(201).json({
      success: true,
      message: "Walk-in customer created successfully",

      data: formatCustomer(customer),

      credentials: {
        username: normalizedUsername,
        temporaryPassword,
        expiresAt,
        mustChangePassword: true,
      },
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// GET ALL CUSTOMERS
const getAllCustomers = async (req, res) => {
  try {
    const customers = await prisma.customer.findMany({
      include: CUSTOMER_INCLUDE,
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.status(200).json({
      success: true,
      data: customers.map(formatCustomer),
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// GET CUSTOMER BY ID
const getCustomerById = async (req, res) => {
  try {
    const customer = await prisma.customer.findUnique({
      where: {
        id: req.params.id,
      },
      include: CUSTOMER_INCLUDE,
    });

    if (!customer) {
      return res.status(404).json({
        success: false,
        message: "Customer not found",
      });
    }

    return res.status(200).json({
      success: true,
      data: formatCustomer(customer),
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// UPDATE CUSTOMER
const updateCustomer = async (req, res) => {
  try {
    const { id } = req.params;

    const {
      name,
      email,
      username,
      password,
      phone,
      licenseNumber,
      address,
      city,
      state,
      status,
    } = req.body || {};

    const existing = await prisma.customer.findUnique({
      where: {
        id,
      },
      include: CUSTOMER_INCLUDE,
    });

    if (!existing) {
      throw new ValidationError("Customer not found", 404);
    }

    const userData = {};
    const customerData = {};

    if (name !== undefined) {
      const value = optionalText(name, "Name", 100);

      if (!value || value.length < 2) {
        throw new ValidationError("Invalid customer name");
      }

      userData.name = value;
    }

    // PROTECT LOGIN EMAIL
    if (email !== undefined) {
      const value = normalizeEmail(email);

      if (!value) {
        throw new ValidationError("Invalid email address");
      }

      if (value !== existing.user.email) {
        if (
          existing.user.registrationSource !== "LEGACY" ||
          req.user.role !== "ADMIN"
        ) {
          throw new ValidationError(
            "Email changes require a secure verification process",
            403,
          );
        }

        userData.email = value;
        userData.emailVerifiedAt = null;
      }
    }

    // PROTECT USERNAME
    if (
      username !== undefined &&
      normalizeUsername(username) !== existing.user.username
    ) {
      throw new ValidationError("Username cannot be changed here", 403);
    }

    // PROTECT PASSWORD
    if (password !== undefined && password !== null && password !== "") {
      throw new ValidationError("Use the secure password change process", 403);
    }

    // UPDATE CONTACT PHONE
    if (phone !== undefined) {
      if (existing.user.registrationSource === "LEGACY") {
        customerData.phone = optionalText(phone, "Phone", 40);
      } else if (normalizePhone(phone) !== existing.user.phone) {
        throw new ValidationError("Phone changes require verification", 403);
      }
    }

    // UPDATE BUSINESS DETAILS
    if (licenseNumber !== undefined) {
      customerData.licenseNumber =
        optionalText(licenseNumber, "Licence number", 100)?.toUpperCase() ||
        null;
    }

    if (address !== undefined) {
      customerData.address = optionalText(address, "Address", 500);
    }

    if (city !== undefined) {
      customerData.city = optionalText(city, "City", 100);
    }

    if (state !== undefined) {
      customerData.state = optionalText(state, "State", 100);
    }

    // ADMIN-ONLY ACCOUNT STATUS CHANGE
    if (status !== undefined) {
      if (!["Active", "Inactive"].includes(status)) {
        throw new ValidationError("Invalid status");
      }

      const newActive = status === "Active";

      if (newActive !== existing.user.isActive) {
        if (req.user.role !== "ADMIN") {
          throw new ValidationError(
            "Only Admin can change account status",
            403,
          );
        }

        if (
          newActive &&
          existing.user.registrationSource === "SELF_REGISTERED" &&
          !existing.user.emailVerifiedAt &&
          !existing.user.phoneVerifiedAt
        ) {
          throw new ValidationError("Customer verification is required");
        }

        userData.isActive = newActive;
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (Object.keys(userData).length > 0) {
        await tx.user.update({
          where: {
            id: existing.userId,
          },
          data: userData,
        });
      }

      if (userData.isActive === false || userData.email !== undefined) {
        await tx.refreshToken.updateMany({
          where: {
            userId: existing.userId,
            revokedAt: null,
          },
          data: {
            revokedAt: new Date(),
          },
        });
      }

      return tx.customer.update({
        where: {
          id,
        },
        data: customerData,
        include: CUSTOMER_INCLUDE,
      });
    });

    return res.status(200).json({
      success: true,
      message: "Customer updated successfully",
      data: formatCustomer(updated),
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// DELETE CUSTOMER
const deleteCustomer = async (req, res) => {
  try {
    const customer = await prisma.customer.findUnique({
      where: {
        id: req.params.id,
      },
    });

    if (!customer) {
      throw new ValidationError("Customer not found", 404);
    }

    await prisma.$transaction(async (tx) => {
      await tx.customer.delete({
        where: {
          id: customer.id,
        },
      });

      await tx.user.delete({
        where: {
          id: customer.userId,
        },
      });
    });

    return res.status(200).json({
      success: true,
      message: "Customer deleted successfully",
    });
  } catch (error) {
    return handleError(res, error);
  }
};

module.exports = {
  createCustomer,
  getAllCustomers,
  getCustomerById,
  updateCustomer,
  deleteCustomer,
};
