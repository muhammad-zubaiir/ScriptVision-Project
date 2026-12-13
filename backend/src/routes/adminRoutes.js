const express = require("express");
const requireAuth = require("../middleware/auth");
const requireAdmin = require("../middleware/requireAdmin");
const { status } = require("../controllers/adminController");

const router = express.Router();

router.get("/status", requireAuth, requireAdmin, status);

module.exports = router;
