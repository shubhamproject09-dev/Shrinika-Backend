
import { Router } from "express";

import authenticate from "../middleware/authenticate.js";
import upload from "../middleware/upload.middleware.js";

import {
    createBooking,
    getBookings,
    getBookingSummary,
    getBookingById,
    updateBooking,
    finalizeBooking,
    cancelBooking,
    moveBookingToBin,
    getDeletedBookings,
    restoreBooking,
} from "../controllers/booking.controller.js";

const router = Router();

// All booking routes require login.
router.use(authenticate);

// Summary and Bin routes must come before /:id.
router.get("/summary", getBookingSummary);
router.get("/bin", getDeletedBookings);

// Booking list and create.
router.get("/", getBookings);
router.post("/", upload.single("noteImage"), createBooking);

// Status actions.
router.patch("/:id/finalize", finalizeBooking);
router.patch("/:id/cancel", cancelBooking);

// Restore a soft-deleted booking.
router.patch("/:id/restore", restoreBooking);

// Individual booking.
router.get("/:id", getBookingById);
router.patch("/:id", upload.single("noteImage"), updateBooking);

// Soft delete: record is moved to Bin.
router.delete("/:id", moveBookingToBin);

export default router;
