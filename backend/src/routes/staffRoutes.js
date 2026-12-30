const express = require("express");

const authMiddleware = require(
"../middleware/authMiddleware"
);

const roleMiddleware = require(
"../middleware/roleMiddleware"
);

const {
createStaff,
getAllStaff,
getStaffById,
updateStaff,
deleteStaff,
} = require("../controllers/staffController");

const router = express.Router();

// ADMIN-ONLY STAFF MANAGEMENT
router.use(
authMiddleware,
roleMiddleware("ADMIN")
);

router.get("/", getAllStaff);

router.get("/:id", getStaffById);

router.post("/", createStaff);

router.put("/:id", updateStaff);

router.delete("/:id", deleteStaff);

module.exports = router;