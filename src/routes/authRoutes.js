import express from "express";

import {
    login,
    refresh,
    logout,
    getMe,
    changePassword,
} from "../controllers/authController.js";

import authenticate from "../middleware/authenticate.js";

const router = express.Router();

router.post("/login", login);
router.post("/refresh", refresh);
router.post("/logout", logout);

router.get("/me", authenticate, getMe);
router.patch("/change-password", authenticate, changePassword);

export default router;