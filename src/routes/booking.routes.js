
import { Router } from "express";

import authenticate from "../middleware/authenticate.js";
import upload from "../middleware/upload.middleware.js";

import {
    createBooking,
    getBookings,
    getBookingSummary,
    getReceivingBookingSummary,
    getStationBalanceSummary,
    getBookingById,
    updateBooking,
    finalizeBooking,
    cancelBooking,
    moveBookingToBin,
    getDeletedBookings,
    restoreBooking,
    getNotifications,
    markNotificationRead,
} from "../controllers/booking.controller.js";

const router = Router();

router.use(authenticate);

// Summary, Bin and notification routes before /:id.
router.get("/summary", getBookingSummary);
router.get("/receiving-summary", getReceivingBookingSummary);
router.get("/station-balance-summary", getStationBalanceSummary);
router.get("/bin", getDeletedBookings);
router.get("/notifications", getNotifications);
router.patch("/notifications/:id/read", markNotificationRead);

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

// Soft delete.
router.delete("/:id", moveBookingToBin);

export default router;
