const express = require("express");
const requireAuth = require("../middleware/auth");
const sceneController = require("../controllers/sceneController");
const workspaceController = require("../controllers/workspaceController");
const router = express.Router();

router.use(requireAuth);
router.get("/project/:projectId", sceneController.listScenes);
router.get("/project/:projectId/storyboard", sceneController.getStoryboard);
router.post("/project/:projectId", sceneController.createScene);
router.post("/:sceneId/regenerate-image", workspaceController.enqueueSceneRegeneration);
router.route("/:sceneId").get(sceneController.getScene).patch(sceneController.updateScene).delete(sceneController.deleteScene);
module.exports = router;
