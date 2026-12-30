const prisma = require("../config/prisma");

const {
  normalizeEmail,
  hashPassword,
  generateTemporaryPassword,
} = require("../utils/authUtils");

// DESIGNATION TO ROLE MAPPING
const ROLE_MAP = new Map([
  ["admin", "ADMIN"],
  ["manager", "MANAGER"],
  ["staff", "STAFF"],
  ["accountant", "ACCOUNTANT"],
]);

const DESIGNATION_MAP = {
  ADMIN: "Admin",
  MANAGER: "Manager",
  STAFF: "Staff",
  ACCOUNTANT: "Accountant",
};

const STAFF_INCLUDE = {
  user: {
    select: {
      name: true,
      email: true,
      role: true,
      isActive: true,
      registrationSource: true,
      mustChangePassword: true,
    },
  },
};

// VALIDATION ERROR
class StaffError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

// VALIDATE TEXT
const cleanText = (value, field, max = 100) => {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value !== "string") {
    throw new StaffError(`Invalid ${field}`);
  }

  const text = value.trim();

  if (text.length > max) {
    throw new StaffError(`${field} is too long`);
  }

  return text || null;
};

// FORMAT STAFF RESPONSE
const formatStaff = (staff) => ({
  id: staff.id,
  userId: staff.userId,
  name: staff.user.name,
  email: staff.user.email,
  employeeId: staff.employeeId,
  designation: staff.designation,
  role: staff.user.role,
  phone: staff.phone,
  status: staff.user.isActive ? "Active" : "Inactive",
  registrationSource: staff.user.registrationSource,
  mustChangePassword: staff.user.mustChangePassword,
  createdAt: staff.createdAt,
});

// COMMON ERROR HANDLER
const handleError = (res, error) => {
  if (error instanceof StaffError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }

  if (error.code === "P2002") {
    return res.status(409).json({
      success: false,
      message: "Email or employee ID already exists",
    });
  }

  if (error.code === "P2025") {
    return res.status(404).json({
      success: false,
      message: "Organisation account not found",
    });
  }

  console.error("Staff operation error:", error.code || error.name);

  return res.status(500).json({
    success: false,
    message: "Organisation account operation failed",
  });
};

// CREATE ORGANISATION ACCOUNT
const createStaff = async (req, res) => {
  try {
    if (req.user?.role !== "ADMIN") {
      throw new StaffError("Only Admin can create organisation accounts", 403);
    }

    const {
      name,
      email,
      employeeId,
      designation,
      phone,
      status = "Active",
    } = req.body || {};

    const normalizedName = cleanText(name, "Name");

    const normalizedEmail = normalizeEmail(email);

    const normalizedEmployeeId = cleanText(
      employeeId,
      "Employee ID",
    )?.toUpperCase();

    const selectedDesignation = cleanText(
      designation,
      "Designation",
    )?.toLowerCase();

    const role = ROLE_MAP.get(selectedDesignation);

    if (
      !normalizedName ||
      normalizedName.length < 2 ||
      !normalizedEmail ||
      !normalizedEmployeeId ||
      !role
    ) {
      throw new StaffError(
        "Valid name, email, employee ID and designation are required",
      );
    }

    if (!["Active", "Inactive"].includes(status)) {
      throw new StaffError("Invalid account status");
    }

    // GENERATE TEMPORARY PASSWORD
    const temporaryPassword = generateTemporaryPassword();

    const hashedPassword = await hashPassword(temporaryPassword);

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    // CREATE USER AND STAFF PROFILE
    const staff = await prisma.staff.create({
      data: {
        employeeId: normalizedEmployeeId,

        designation: DESIGNATION_MAP[role],

        phone: cleanText(phone, "Phone", 40),

        user: {
          create: {
            name: normalizedName,
            email: normalizedEmail,

            password: hashedPassword,

            role,

            isActive: status === "Active",

            registrationSource: "ORGANISATION",

            createdById: req.user.id,

            mustChangePassword: true,

            temporaryPasswordExpiresAt: expiresAt,
          },
        },
      },
      include: STAFF_INCLUDE,
    });

    res.set("Cache-Control", "no-store");

    return res.status(201).json({
      success: true,
      message: "Organisation account created successfully",

      data: formatStaff(staff),

      credentials: {
        email: normalizedEmail,
        temporaryPassword,
        expiresAt,
        mustChangePassword: true,
      },
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// GET ALL STAFF
const getAllStaff = async (req, res) => {
  try {
    const staff = await prisma.staff.findMany({
      include: STAFF_INCLUDE,
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.status(200).json({
      success: true,
      data: staff.map(formatStaff),
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// GET STAFF BY ID
const getStaffById = async (req, res) => {
  try {
    const staff = await prisma.staff.findUnique({
      where: {
        id: req.params.id,
      },
      include: STAFF_INCLUDE,
    });

    if (!staff) {
      throw new StaffError("Staff not found", 404);
    }

    return res.status(200).json({
      success: true,
      data: formatStaff(staff),
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// UPDATE STAFF PROFILE
const updateStaff = async (req, res) => {
  try {
    const { id } = req.params;

    const { name, email, password, employeeId, designation, phone, status } =
      req.body || {};

    const existing = await prisma.staff.findUnique({
      where: {
        id,
      },
      include: STAFF_INCLUDE,
    });

    if (!existing) {
      throw new StaffError("Staff not found", 404);
    }

    const userData = {};
    const staffData = {};

    if (name !== undefined) {
      const value = cleanText(name, "Name");

      if (!value || value.length < 2) {
        throw new StaffError("Invalid staff name");
      }

      userData.name = value;
    }

    // PROTECT LOGIN EMAIL
    if (email !== undefined && normalizeEmail(email) !== existing.user.email) {
      throw new StaffError(
        "Email changes require a secure account update process",
        403,
      );
    }

    // PROTECT PASSWORD
    if (password !== undefined && password !== null && password !== "") {
      throw new StaffError("Use the secure password reset process", 403);
    }

    if (employeeId !== undefined) {
      const value = cleanText(employeeId, "Employee ID");

      if (!value) {
        throw new StaffError("Employee ID cannot be empty");
      }

      staffData.employeeId = value.toUpperCase();
    }

    // DO NOT CHANGE PRIVILEGES THROUGH PROFILE EDIT
    if (designation !== undefined) {
      const value = cleanText(designation, "Designation");

      if (!value) {
        throw new StaffError("Invalid designation");
      }

      if (value !== existing.designation) {
        const role = ROLE_MAP.get(value.toLowerCase());

        if (role !== existing.user.role) {
          throw new StaffError(
            "Role changes require a separate permission update process",
            403,
          );
        }

        staffData.designation = DESIGNATION_MAP[role];
      }
    }

    if (phone !== undefined) {
      staffData.phone = cleanText(phone, "Phone", 40);
    }

    // ACCOUNT STATUS
    if (status !== undefined) {
      if (!["Active", "Inactive"].includes(status)) {
        throw new StaffError("Invalid status");
      }

      const newActive = status === "Active";

      if (newActive !== existing.user.isActive) {
        if (existing.user.role === "ADMIN") {
          throw new StaffError("Admin status cannot be changed here", 403);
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

      if (userData.isActive === false) {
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

      return tx.staff.update({
        where: {
          id,
        },
        data: staffData,
        include: STAFF_INCLUDE,
      });
    });

    return res.status(200).json({
      success: true,
      message: "Staff updated successfully",
      data: formatStaff(updated),
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// DELETE STAFF
const deleteStaff = async (req, res) => {
  try {
    const staff = await prisma.staff.findUnique({
      where: {
        id: req.params.id,
      },
      include: STAFF_INCLUDE,
    });

    if (!staff) {
      throw new StaffError("Staff not found", 404);
    }

    // PROTECT ADMIN ACCOUNTS
    if (staff.user.role === "ADMIN" || staff.userId === req.user.id) {
      throw new StaffError("Admin accounts cannot be deleted here", 403);
    }

    await prisma.$transaction(async (tx) => {
      await tx.staff.delete({
        where: {
          id: staff.id,
        },
      });

      await tx.user.delete({
        where: {
          id: staff.userId,
        },
      });
    });

    return res.status(200).json({
      success: true,
      message: "Organisation account deleted",
    });
  } catch (error) {
    return handleError(res, error);
  }
};

module.exports = {
  createStaff,
  getAllStaff,
  getStaffById,
  updateStaff,
  deleteStaff,
};
