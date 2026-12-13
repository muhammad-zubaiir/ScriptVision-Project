const express = require("express");
const requireAuth = require("../middleware/auth");
const { listProjects, createProject, getProject, getProjectScript, updateProject, deleteProject } = require("../controllers/projectController");
const router = express.Router();

router.use(requireAuth);
router.route("/").get(listProjects).post(createProject);
router.get("/:projectId/script", getProjectScript);
router.route("/:projectId").get(getProject).patch(updateProject).delete(deleteProject);
module.exports = router;
