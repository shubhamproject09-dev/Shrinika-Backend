
import express from "express";

import authenticate from "../middleware/authenticate.js";
import upload from "../middleware/upload.middleware.js";

import {
    getMyProfile,
    updateMyProfile,
    updateProfileImage,
} from "../controllers/profileController.js";

const router = express.Router();

router.use(authenticate);

router.get("/", getMyProfile);
router.patch("/", updateMyProfile);

router.patch(
    "/image",
    upload.single("profileImage"),
    updateProfileImage
);

export default router;
