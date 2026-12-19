
import express from "express";

import authenticate from "../middleware/authenticate.js";
import adminOnly from "../middleware/adminOnly.js";

import {
    createSupervisor,
    listSupervisors,
    getSupervisor,
    updateSupervisor,
    updateSupervisorPermissions,
    updateSupervisorStatus,
    resetSupervisorPassword
} from "../controllers/adminController.js";

const router = express.Router();

router.use(authenticate, adminOnly);

router.post("/supervisors", createSupervisor);
router.get("/supervisors", listSupervisors);
router.get("/supervisors/:id", getSupervisor);

router.patch("/supervisors/:id", updateSupervisor);

router.patch(
    "/supervisors/:id/permissions",
    updateSupervisorPermissions
);

router.patch(
    "/supervisors/:id/password",
    resetSupervisorPassword
);

router.patch(
    "/supervisors/:id/status",
    updateSupervisorStatus
);

export default router;
