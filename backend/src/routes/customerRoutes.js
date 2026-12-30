const express = require("express");

const authMiddleware = require("../middleware/authMiddleware");

const roleMiddleware = require("../middleware/roleMiddleware");

const {
  createCustomer,
  getAllCustomers,
  getCustomerById,
  updateCustomer,
  deleteCustomer,
} = require("../controllers/customerController");

const router = express.Router();

// ALL CUSTOMER MANAGEMENT APIS REQUIRE LOGIN
router.use(authMiddleware);

// VIEW CUSTOMERS
router.get("/", roleMiddleware("ADMIN", "MANAGER", "STAFF"), getAllCustomers);

router.get(
  "/:id",
  roleMiddleware("ADMIN", "MANAGER", "STAFF"),
  getCustomerById,
);

// STAFF ONLY - WALK-IN CUSTOMER CREATION
router.post("/", roleMiddleware("STAFF"), createCustomer);

// UPDATE CUSTOMER BUSINESS DETAILS
router.put("/:id", roleMiddleware("ADMIN", "MANAGER", "STAFF"), updateCustomer);

// ADMIN ONLY - DELETE CUSTOMER
router.delete("/:id", roleMiddleware("ADMIN"), deleteCustomer);

module.exports = router;
