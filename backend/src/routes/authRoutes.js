const express = require("express");
const { register, login, googleLogin, getMe, updateProfile, logout } = require("../controllers/authController");
const requireAuth = require("../middleware/auth");
const router = express.Router();

router.post("/register", register);
router.post("/login", login);
router.post("/google", googleLogin);
router.get("/me", requireAuth, getMe);
router.patch("/me", requireAuth, updateProfile);
router.post("/logout", requireAuth, logout);
module.exports = router;
