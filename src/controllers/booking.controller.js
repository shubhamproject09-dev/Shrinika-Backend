import mongoose from "mongoose";
import asyncHandler from "express-async-handler";
import cloudinary from "../config/cloudinary.js";

import Booking from "../models/Booking.js";
import BookingCounter from "../models/BookingCounter.js";
import Station from "../models/Station.js";
import Party from "../models/party.model.js";
import Notification from "../models/Notification.js";
import User from "../models/User.js";

const fail = (statusCode, message) => {
    const error = new Error(message);
    error.status = statusCode;
    error.statusCode = statusCode;
    throw error;
};

const isAdmin = (user) => user?.role === "admin";


const checkPermission = (req, action) => {
    if (isAdmin(req.user)) return;

    if (req.user?.role !== "supervisor") {
        fail(403, "You are not allowed to access bookings.");
    }

    if (req.user?.permissions?.booking?.[action] !== true) {
        console.error("Booking permission denied:", {
            userId: String(req.user?._id || ""),
            role: req.user?.role,
            action,
            bookingPermissions: req.user?.permissions?.booking,
        });

        fail(403, `You do not have permission to ${action} bookings.`);
    }
};


const validObjectId = (value) =>
    typeof value === "string" && mongoose.isValidObjectId(value);

const getBookingScope = (user, includeDeleted = false) => {
    const filter = {
        isDeleted: includeDeleted,
    };

    // Admin can access all bookings.
    if (isAdmin(user)) return filter;

    // Supervisor can only access bookings created by them.
    filter.createdBy = user._id;

    return filter;
};

const getBookingForUser = async (req, includeDeleted = false) => {
    if (!validObjectId(req.params.id)) {
        fail(400, "Invalid booking ID.");
    }

    const booking = await Booking.findOne({
        _id: req.params.id,
        ...getBookingScope(req.user, includeDeleted),
    });

    if (!booking) {
        fail(404, "Booking not found.");
    }

    return booking;
};

const getBookingForDestinationSupervisor = async (req) => {
    if (!validObjectId(req.params.id)) {
        fail(400, "Invalid booking ID.");
    }

    if (isAdmin(req.user)) {
        return getBookingForUser(req, false);
    }

    const assignedStation = await resolveAssignedStation(req.user);

    const booking = await Booking.findOne({
        _id: req.params.id,
        isDeleted: false,
        toStation: assignedStation._id,
    });

    if (!booking) {
        fail(404, "Incoming booking not found for your station.");
    }

    return booking;
};

const resolveAssignedStation = async (user) => {
    const assigned = String(user?.assignedStation || "").trim();

    if (!assigned) {
        fail(400, "No station is assigned to your account.");
    }

    let station = null;

    if (validObjectId(assigned)) {
        station = await Station.findById(assigned);
    }

    if (!station) {
        station = await Station.findOne({
            $or: [
                { stationCode: assigned.toUpperCase() },
                { stationName: assigned },
            ],
        });
    }

    if (!station) {
        fail(
            400,
            "Your assigned station could not be matched with a Station record."
        );
    }

    return station;
};

const getSupervisorsForStation = async (station) => {
    const users = await User.find({
        role: "supervisor",
        isActive: true,
        assignedStation: { $ne: "" },
    }).select("_id assignedStation");

    const stationId = String(station._id);
    const stationCode = String(station.stationCode || "").trim().toUpperCase();
    const stationName = String(station.stationName || "").trim().toLowerCase();

    return users.filter((user) => {
        const assigned = String(user.assignedStation || "").trim();

        return (
            assigned === stationId ||
            assigned.toUpperCase() === stationCode ||
            assigned.toLowerCase() === stationName
        );
    });
};

const getStationForBooking = async (req, fromStationId) => {
    if (isAdmin(req.user)) {
        return Station.findById(fromStationId);
    }

    const assignedStation = await resolveAssignedStation(req.user);

    // Supervisor's From Station must be their assigned station.
    if (
        String(assignedStation._id) !== String(fromStationId)
    ) {
        fail(
            403,
            "You can create bookings only from your assigned station."
        );
    }

    return assignedStation;
};

const generateBookingId = async (stationCode) => {
    const code = String(stationCode || "").trim().toUpperCase();

    if (!code) {
        fail(400, "Station code is missing.");
    }

    let counter;

    try {
        counter = await BookingCounter.findOneAndUpdate(
            { stationCode: code },
            { $inc: { sequence: 1 } },
            {
                new: true,
                upsert: true,
                setDefaultsOnInsert: true,
            }
        );
    } catch (error) {
        // Handle two simultaneous first requests for a new station.
        if (error?.code !== 11000) throw error;

        counter = await BookingCounter.findOneAndUpdate(
            { stationCode: code },
            { $inc: { sequence: 1 } },
            { new: true }
        );
    }

    return `BOOK-${code}-${String(counter.sequence).padStart(3, "0")}`;
};

const validateStationAndParty = async (body) => {
    const {
        fromStation,
        toStation,
        senderParty,
        receiverParty,
    } = body;

    if (
        !validObjectId(String(fromStation || "")) ||
        !validObjectId(String(toStation || "")) ||
        !validObjectId(String(senderParty || "")) ||
        !validObjectId(String(receiverParty || ""))
    ) {
        fail(
            400,
            "Valid From Station, To Station, Sender Party and Receiver Party are required."
        );
    }

    const [from, to, sender, receiver] = await Promise.all([
        Station.findById(fromStation),
        Station.findById(toStation),
        Party.findById(senderParty),
        Party.findById(receiverParty),
    ]);

    if (!from || !to) {
        fail(400, "From Station or To Station was not found.");
    }

    if (!sender || !receiver) {
        fail(400, "Sender Party or Receiver Party was not found.");
    }

    return { from, to, sender, receiver };
};

const parseBookingFields = (body) => {
    const amount =
        body.amount === undefined || body.amount === ""
            ? NaN
            : Number(body.amount);

    const commission =
        body.commission === undefined || body.commission === ""
            ? 0
            : Number(body.commission);

    if (!Number.isFinite(amount) || amount < 0) {
        fail(400, "Amount must be a valid non-negative number.");
    }

    if (!Number.isFinite(commission) || commission < 0) {
        fail(400, "Commission must be a valid non-negative number.");
    }

    const tokenNumber = String(body.tokenNumber || "").trim();
    const receiverContactNumber = String(
        body.receiverContactNumber || ""
    ).trim();

    if (!tokenNumber) {
        fail(400, "Token Number is required.");
    }

    if (
        receiverContactNumber &&
        !/^[0-9+\-().\s]{7,20}$/.test(receiverContactNumber)
    ) {
        fail(400, "Please enter a valid receiver contact number.");
    }

    let bookingDate = new Date();

    if (body.bookingDate !== undefined && body.bookingDate !== "") {
        bookingDate = new Date(body.bookingDate);

        if (Number.isNaN(bookingDate.getTime())) {
            fail(400, "Please provide a valid Booking Date.");
        }
    }

    return {
        bookingDate,
        tokenNumber,
        amount,
        commission,
        noteNumber: String(body.noteNumber || "").trim(),
        receiverContactNumber,
    };
};

const uploadNoteImage = async (file) => {
    if (!file) return null;

    return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            {
                folder: "shrinika/bookings",
                resource_type: "image",
            },
            (error, result) => {
                if (error) return reject(error);

                resolve({
                    url: result.secure_url,
                    publicId: result.public_id,
                });
            }
        );

        stream.end(file.buffer);
    });
};

const populateBooking = (query) =>
    query
        .populate("fromStation", "stationName stationCode")
        .populate("toStation", "stationName stationCode")
        .populate("senderParty", "partyName contactNumber city")
        .populate("receiverParty", "partyName contactNumber city")
        .populate("createdBy", "name email role assignedStation")
        .populate("finalizedBy", "name email")
        .populate("cancelledBy", "name email")
        .populate("deletedBy", "name email")
        .populate("restoredBy", "name email");

const escapeRegex = (value) =>
    String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// POST /api/v1/bookings
export const createBooking = asyncHandler(async (req, res) => {
    checkPermission(req, "create");

    const { from, to } = await validateStationAndParty(req.body);

    const authorizedFromStation = await getStationForBooking(
        req,
        String(from._id)
    );

    if (!authorizedFromStation) {
        fail(400, "From Station was not found.");
    }

    const fields = parseBookingFields(req.body);

    let noteImage = { url: "", publicId: "" };

    console.log("📷 Booking image received:", {
        hasFile: !!req.file,
        fieldName: req.file?.fieldname,
        mimeType: req.file?.mimetype,
        size: req.file?.size,
    });

    if (req.file) {
        try {
            noteImage = await uploadNoteImage(req.file);

            console.log("☁️ Cloudinary upload result:", {
                url: noteImage?.url,
                publicId: noteImage?.publicId,
            });
        } catch (error) {
            console.error("❌ Cloudinary upload failed:", error);
            throw error;
        }
    }

    const stationCode = authorizedFromStation.stationCode;

    const bookingId = await generateBookingId(
        isAdmin(req.user) ? "ADMN" : stationCode
    );

    try {
        const booking = await Booking.create({
            bookingId,
            stationCode,
            ...fields,
            fromStation: from._id,
            toStation: to._id,
            senderParty: req.body.senderParty,
            receiverParty: req.body.receiverParty,
            noteImage,
            createdBy: req.user._id,
            createdByRole: req.user.role,
            status: "pending",
            isDeleted: false,
        });

        // Notify active supervisors assigned to the destination station.
        const destinationSupervisors = await getSupervisorsForStation(to);

        if (destinationSupervisors.length > 0) {
            await Notification.bulkWrite(
                destinationSupervisors.map((supervisor) => ({
                    updateOne: {
                        filter: {
                            recipient: supervisor._id,
                            booking: booking._id,
                            type: "incoming_booking",
                        },
                        update: {
                            $setOnInsert: {
                                recipient: supervisor._id,
                                booking: booking._id,
                                type: "incoming_booking",
                                title: "New Incoming Booking",
                                message: `Booking ${booking.bookingId} received from ${from.stationName}.`,
                                isRead: false,
                                readAt: null,
                            },
                        },
                        upsert: true,
                    },
                }))
            );
        }

        const result = await populateBooking(
            Booking.findById(booking._id)
        );

        res.status(201).json({
            success: true,
            message: "Booking created successfully.",
            data: result,
        });
    } catch (error) {
        // The counter number is not reused if the database insert fails.
        throw error;
    }
});

// GET /api/v1/bookings
export const getBookings = asyncHandler(async (req, res) => {
    checkPermission(req, "view");

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
        100,
        Math.max(1, Number.parseInt(req.query.limit, 10) || 20)
    );

    const filter = getBookingScope(req.user, false);


    if (req.query.bookingId) {
        filter.bookingId = {
            $regex: escapeRegex(req.query.bookingId),
            $options: "i",
        };
    }

    if (req.query.search) {
        const searchTerm = escapeRegex(
            String(req.query.search).trim()
        );

        const matchingParties = await Party.find({
            partyName: {
                $regex: searchTerm,
                $options: "i",
            },
        }).select("_id");

        const partyIds = matchingParties.map((party) => party._id);

        filter.$or = [
            {
                bookingId: {
                    $regex: searchTerm,
                    $options: "i",
                },
            },
            {
                "senderParty": { $in: partyIds },
            },
            {
                "receiverParty": { $in: partyIds },
            },
        ];
    }

    if (req.query.stationCode) {
        const requestedCode = String(req.query.stationCode)
            .trim()
            .toUpperCase();

        if (!isAdmin(req.user)) {
            const station = await resolveAssignedStation(req.user);

            if (requestedCode !== station.stationCode) {
                fail(403, "You cannot view another station's bookings.");
            }

            filter.stationCode = station.stationCode;
        } else {
            filter.stationCode = requestedCode;
        }
    }

    if (req.query.status) {
        const allowedStatuses = ["pending", "final", "cancelled"];

        if (!allowedStatuses.includes(String(req.query.status))) {
            fail(400, "Invalid booking status filter.");
        }

        filter.status = String(req.query.status);
    }

    if (req.query.fromDate || req.query.toDate) {
        filter.bookingDate = {};

        if (req.query.fromDate) {
            const fromDate = new Date(req.query.fromDate);

            if (Number.isNaN(fromDate.getTime())) {
                fail(400, "Invalid fromDate.");
            }

            filter.bookingDate.$gte = fromDate;
        }

        if (req.query.toDate) {
            const toDate = new Date(req.query.toDate);

            if (Number.isNaN(toDate.getTime())) {
                fail(400, "Invalid toDate.");
            }

            toDate.setHours(23, 59, 59, 999);
            filter.bookingDate.$lte = toDate;
        }

        if (
            filter.bookingDate.$gte &&
            filter.bookingDate.$lte &&
            filter.bookingDate.$gte > filter.bookingDate.$lte
        ) {
            fail(400, "fromDate cannot be after toDate.");
        }
    }

    const [bookings, total] = await Promise.all([
        populateBooking(
            Booking.find(filter)
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
        ).lean(),

        Booking.countDocuments(filter),
    ]);

    res.json({
        success: true,
        data: bookings,
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        },
    });
});

// GET /api/v1/bookings/:id
export const getBookingById = asyncHandler(async (req, res) => {
    checkPermission(req, "view");

    const booking = await populateBooking(
        Booking.findOne({
            _id: req.params.id,
            ...getBookingScope(req.user, false),
        })
    );

    if (!booking) {
        fail(404, "Booking not found.");
    }

    res.json({ success: true, data: booking });
});

// PATCH /api/v1/bookings/:id
export const updateBooking = asyncHandler(async (req, res) => {
    checkPermission(req, "update");

    const booking = await getBookingForUser(req, false);

    if (booking.status !== "pending") {
        fail(400, "Only pending bookings can be edited.");
    }

    const allowedFields = [
        "bookingDate",
        "fromStation",
        "toStation",
        "senderParty",
        "receiverParty",
        "tokenNumber",
        "amount",
        "commission",
        "noteNumber",
        "receiverContactNumber",
    ];

    for (const key of Object.keys(req.body)) {
        if (!allowedFields.includes(key)) {
            fail(400, `Field '${key}' cannot be updated.`);
        }
    }

    const nextBody = {
        bookingDate: req.body.bookingDate ?? booking.bookingDate,
        fromStation: req.body.fromStation ?? String(booking.fromStation),
        toStation: req.body.toStation ?? String(booking.toStation),
        senderParty: req.body.senderParty ?? String(booking.senderParty),
        receiverParty:
            req.body.receiverParty ?? String(booking.receiverParty),
        tokenNumber: req.body.tokenNumber ?? booking.tokenNumber,
        amount: req.body.amount ?? booking.amount,
        commission: req.body.commission ?? booking.commission,
        noteNumber: req.body.noteNumber ?? booking.noteNumber,
        receiverContactNumber:
            req.body.receiverContactNumber !== undefined
                ? req.body.receiverContactNumber
                : booking.receiverContactNumber,
    };

    const { from, to } = await validateStationAndParty(nextBody);

    const authorizedFromStation = await getStationForBooking(
        req,
        String(from._id)
    );

    if (!authorizedFromStation) {
        fail(400, "From Station was not found.");
    }

    // Station code and booking ID remain unchanged.
    if (
        String(authorizedFromStation.stationCode).toUpperCase() !==
        String(booking.stationCode).toUpperCase()
    ) {
        fail(400, "The booking's original station cannot be changed.");
    }

    const fields = parseBookingFields(nextBody);

    let newImage = null;

    if (req.file) {
        newImage = await uploadNoteImage(req.file);
    }

    const oldPublicId = booking.noteImage?.publicId;

    Object.assign(booking, {
        ...fields,
        fromStation: from._id,
        toStation: to._id,
        senderParty: nextBody.senderParty,
        receiverParty: nextBody.receiverParty,
    });

    if (newImage) {
        booking.noteImage = newImage;
    }

    await booking.save();

    // Delete the old Cloudinary image only after the database save succeeds.
    if (newImage && oldPublicId) {
        try {
            await cloudinary.uploader.destroy(oldPublicId);
        } catch (error) {
            console.error(
                "Old booking image cleanup failed:",
                error.message
            );
        }
    }

    const result = await populateBooking(
        Booking.findById(booking._id)
    );

    res.json({
        success: true,
        message: "Booking updated successfully.",
        data: result,
    });
});

export const finalizeBooking = asyncHandler(async (req, res) => {
    const booking = await getBookingForDestinationSupervisor(req);

    if (booking.status !== "pending") {
        fail(400, "Only pending bookings can be marked as paid.");
    }

    booking.status = "final";
    booking.finalizedAt = new Date();
    booking.finalizedBy = req.user._id;

    await booking.save();

    res.json({
        success: true,
        message: "Booking marked as paid successfully.",
        data: booking,
    });
});


// PATCH /api/v1/bookings/:id/cancel
export const cancelBooking = asyncHandler(async (req, res) => {
    checkPermission(req, "update");

    const reason = String(req.body.reason || "").trim();

    if (!reason) {
        fail(400, "Cancellation reason is required.");
    }

    if (reason.length > 500) {
        fail(400, "Cancellation reason cannot exceed 500 characters.");
    }

    const booking = await getBookingForUser(req, false);

    if (booking.status === "cancelled") {
        fail(400, "This booking is already cancelled.");
    }

    booking.status = "cancelled";
    booking.cancelledAt = new Date();
    booking.cancelledBy = req.user._id;
    booking.cancellationReason = reason;

    await booking.save();

    await Notification.deleteMany({
        booking: booking._id,
        type: "incoming_booking",
    });

    res.json({
        success: true,
        message: "Booking cancelled successfully.",
        data: booking,
    });
});

// DELETE /api/v1/bookings/:id
// Soft delete: booking record and image are retained.
export const moveBookingToBin = asyncHandler(async (req, res) => {
    checkPermission(req, "delete");

    const booking = await getBookingForUser(req, false);

    booking.isDeleted = true;
    booking.deletedAt = new Date();
    booking.deletedBy = req.user._id;

    await booking.save();

    res.json({
        success: true,
        message: "Booking moved to Bin successfully.",
    });
});

// GET /api/v1/bookings/bin
export const getDeletedBookings = asyncHandler(async (req, res) => {
    checkPermission(req, "view");

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
        100,
        Math.max(1, Number.parseInt(req.query.limit, 10) || 20)
    );

    const filter = getBookingScope(req.user, true);

    const [bookings, total] = await Promise.all([
        populateBooking(
            Booking.find(filter)
                .sort({ deletedAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
        ).lean(),

        Booking.countDocuments(filter),
    ]);

    res.json({
        success: true,
        data: bookings,
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        },
    });
});

// PATCH /api/v1/bookings/:id/restore
export const restoreBooking = asyncHandler(async (req, res) => {
    checkPermission(req, "update");

    const booking = await getBookingForUser(req, true);

    booking.isDeleted = false;
    booking.deletedAt = null;
    booking.deletedBy = null;
    booking.restoredAt = new Date();
    booking.restoredBy = req.user._id;

    await booking.save();

    res.json({
        success: true,
        message: "Booking restored successfully.",
        data: booking,
    });
});

/**
 * Convert DD-MM-YYYY into an exact date range in India timezone.
 * Example: 1-12-2026
 */
const parseSummaryDate = (value, endOfDay = false) => {
    const input = String(value || "").trim();

    const match = input.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);

    if (!match) {
        fail(400, "Date must be in DD-MM-YYYY format. Example: 1-12-2026");
    }

    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);

    // Validate the actual calendar date.
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

    if (
        year < 1000 ||
        month < 1 ||
        month > 12 ||
        day < 1 ||
        day > daysInMonth
    ) {
        fail(400, `Invalid date: ${input}`);
    }

    // India timezone is UTC+05:30.
    const time = endOfDay
        ? "T23:59:59.999+05:30"
        : "T00:00:00.000+05:30";

    return new Date(
        `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}${time}`
    );
};

/**
 * Format a date as D-M-YYYY.
 * Example: 1-12-2026 (not 01-12-2026).
 */
const formatSummaryDate = (value) => {
    if (!value) return "";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return "";

    return new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "numeric",
        year: "numeric",
    }).format(date);
};

// GET /api/v1/bookings/summary

export const getBookingSummary = asyncHandler(async (req, res) => {
    checkPermission(req, "view");

    const page = Math.max(
        1,
        Number.parseInt(req.query.page, 10) || 1
    );

    const limit = Math.min(
        100,
        Math.max(1, Number.parseInt(req.query.limit, 10) || 20)
    );

    // Default behavior: cancelled bookings excluded.
    const filter = {
        ...getBookingScope(req.user, false),
        status: { $in: ["pending", "final"] },
    };

    // Admin supervisor filter.
    // Booking.createdBy contains the supervisor's user ID.
    if (isAdmin(req.user) && req.query.supervisorId) {
        const supervisorId = String(req.query.supervisorId).trim();

        if (!validObjectId(supervisorId)) {
            fail(400, "Invalid supervisorId.");
        }

        filter.createdBy = new mongoose.Types.ObjectId(supervisorId);
    }

    // Booking ID filter.
    if (req.query.bookingId) {
        filter.bookingId = {
            $regex: escapeRegex(String(req.query.bookingId).trim()),
            $options: "i",
        };
    }

    // Search by booking ID or party name.
    if (req.query.search) {
        const searchTerm = escapeRegex(
            String(req.query.search).trim()
        );

        const matchingParties = await Party.find({
            partyName: {
                $regex: searchTerm,
                $options: "i",
            },
        }).select("_id");

        const partyIds = matchingParties.map((party) => party._id);

        filter.$or = [
            {
                bookingId: {
                    $regex: searchTerm,
                    $options: "i",
                },
            },
            { senderParty: { $in: partyIds } },
            { receiverParty: { $in: partyIds } },
        ];
    }

    // Existing stationCode filter.
    if (req.query.stationCode) {
        const requestedCode = String(req.query.stationCode)
            .trim()
            .toUpperCase();

        if (!isAdmin(req.user)) {
            const station = await resolveAssignedStation(req.user);

            if (requestedCode !== station.stationCode) {
                fail(403, "You cannot view another station's bookings.");
            }

            filter.stationCode = station.stationCode;
        } else {
            filter.stationCode = requestedCode;
        }
    }

    // From Station filter.
    if (req.query.fromStation) {
        const stationId = String(req.query.fromStation).trim();

        if (!validObjectId(stationId)) {
            fail(400, "Invalid fromStation ID.");
        }

        filter.fromStation = new mongoose.Types.ObjectId(stationId);
    }

    // To Station filter.
    if (req.query.toStation) {
        const stationId = String(req.query.toStation).trim();

        if (!validObjectId(stationId)) {
            fail(400, "Invalid toStation ID.");
        }

        filter.toStation = new mongoose.Types.ObjectId(stationId);
    }

    // Status filter.
    // Accept "cancel" as well as "cancelled".
    if (req.query.status) {
        const requestedStatus = String(req.query.status)
            .trim()
            .toLowerCase();

        const normalizedStatus =
            requestedStatus === "cancel"
                ? "cancelled"
                : requestedStatus;

        if (!["pending", "final", "cancelled"].includes(normalizedStatus)) {
            fail(
                400,
                "Status must be pending, final, or cancelled."
            );
        }

        filter.status = normalizedStatus;
    }

    // Inclusive date filtering: DD-MM-YYYY.
    if (req.query.fromDate || req.query.toDate) {
        filter.bookingDate = {};

        if (req.query.fromDate) {
            filter.bookingDate.$gte = parseSummaryDate(
                req.query.fromDate
            );
        }

        if (req.query.toDate) {
            filter.bookingDate.$lte = parseSummaryDate(
                req.query.toDate,
                true
            );
        }

        if (
            filter.bookingDate.$gte &&
            filter.bookingDate.$lte &&
            filter.bookingDate.$gte > filter.bookingDate.$lte
        ) {
            fail(400, "fromDate cannot be after toDate.");
        }
    }

    // Sender party filter.
    if (req.query.senderParty) {
        const partyId = String(req.query.senderParty).trim();

        if (!validObjectId(partyId)) {
            fail(400, "Invalid senderParty ID.");
        }

        filter.senderParty = new mongoose.Types.ObjectId(partyId);
    }

    // Receiver party filter.
    if (req.query.receiverParty) {
        const partyId = String(req.query.receiverParty).trim();

        if (!validObjectId(partyId)) {
            fail(400, "Invalid receiverParty ID.");
        }

        filter.receiverParty = new mongoose.Types.ObjectId(partyId);
    }

    // Calculate totals across ALL matching records.
    const [summaryResult, bookings, total] = await Promise.all([
        Booking.aggregate([
            { $match: filter },
            {
                $group: {
                    _id: null,
                    totalBookings: { $sum: 1 },
                    totalAmount: { $sum: "$amount" },
                    totalCommission: { $sum: "$commission" },
                    pendingBookings: {
                        $sum: {
                            $cond: [
                                { $eq: ["$status", "pending"] },
                                1,
                                0,
                            ],
                        },
                    },
                    finalBookings: {
                        $sum: {
                            $cond: [
                                { $eq: ["$status", "final"] },
                                1,
                                0,
                            ],
                        },
                    },
                },
            },
            {
                $project: {
                    _id: 0,
                    totalBookings: 1,
                    totalAmount: 1,
                    totalCommission: 1,
                    pendingBookings: 1,
                    finalBookings: 1,
                },
            },
        ]),

        populateBooking(
            Booking.find(filter)
                .sort({ bookingDate: -1, createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
        ).lean(),

        Booking.countDocuments(filter),
    ]);

    const summary = summaryResult[0] || {
        totalBookings: 0,
        totalAmount: 0,
        totalCommission: 0,
        pendingBookings: 0,
        finalBookings: 0,
    };

    const formattedBookings = bookings.map((booking) => ({
        ...booking,
        bookingDateFormatted: formatSummaryDate(booking.bookingDate),
    }));

    res.json({
        success: true,
        filters: {
            fromDate: req.query.fromDate || null,
            toDate: req.query.toDate || null,
            stationCode: req.query.stationCode || null,
            fromStation: req.query.fromStation || null,
            toStation: req.query.toStation || null,
            bookingId: req.query.bookingId || null,
            search: req.query.search || null,
            senderParty: req.query.senderParty || null,
            receiverParty: req.query.receiverParty || null,
            status: req.query.status || null,
        },
        summary,
        data: formattedBookings,
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        },
    });
});

export const getReceivingBookingSummary = asyncHandler(async (req, res) => {
    checkPermission(req, "view");

    const match = {
        isDeleted: false,
        status: { $in: ["pending", "final"] },
    };

    if (req.user.role !== "admin") {
        const station = await resolveAssignedStation(req.user);

        if (!station) {
            fail(400, "No station is assigned to this supervisor.");
        }

        match.toStation = station._id;
    } else {
        if (req.query.toStation) {
            match.toStation = req.query.toStation;
        }

        if (req.query.fromStation) {
            match.fromStation = req.query.fromStation;
        }
    }

    if (req.query.from) {
        const fromDate = new Date(req.query.from);
        if (Number.isNaN(fromDate.getTime())) {
            fail(400, "Invalid from date.");
        }

        match.createdAt = {
            ...(match.createdAt || {}),
            $gte: fromDate,
        };
    }

    if (req.query.to) {
        const toDate = new Date(req.query.to);
        if (Number.isNaN(toDate.getTime())) {
            fail(400, "Invalid to date.");
        }

        match.createdAt = {
            ...(match.createdAt || {}),
            $lte: toDate,
        };
    }

    const [summary] = await Booking.aggregate([
        { $match: match },
        {
            $group: {
                _id: null,
                totalBookings: { $sum: 1 },
                totalAmount: { $sum: "$amount" },
                totalCommission: { $sum: "$commission" },
                pendingBookings: {
                    $sum: {
                        $cond: [{ $eq: ["$status", "pending"] }, 1, 0],
                    },
                },
                finalBookings: {
                    $sum: {
                        $cond: [{ $eq: ["$status", "final"] }, 1, 0],
                    },
                },
            },
        },
    ]);

    res.json({
        success: true,
        data: summary || {
            totalBookings: 0,
            totalAmount: 0,
            totalCommission: 0,
            pendingBookings: 0,
            finalBookings: 0,
        },
    });
});


export const getStationBalanceSummary = asyncHandler(async (req, res) => {
    checkPermission(req, "view");

    const isAdminUser = req.user?.role === "admin";

    let assignedStation = null;

    // Supervisor can see only their assigned station's entries.
    if (!isAdminUser) {
        assignedStation = await resolveAssignedStation(req.user);
    }

    const filter = {
        isDeleted: false,
        status: { $in: ["pending", "final", "cancelled"] },
    };

    // Fetch bookings involving the supervisor's station.
    if (!isAdminUser) {
        filter.$or = [
            { fromStation: assignedStation._id },
            { toStation: assignedStation._id },
        ];
    }

    // Optional date filters use bookingDate.
    if (req.query.fromDate || req.query.toDate) {
        filter.bookingDate = {};

        if (req.query.fromDate) {
            const fromDate = new Date(req.query.fromDate);

            if (Number.isNaN(fromDate.getTime())) {
                fail(400, "Invalid fromDate.");
            }

            fromDate.setHours(0, 0, 0, 0);
            filter.bookingDate.$gte = fromDate;
        }

        if (req.query.toDate) {
            const toDate = new Date(req.query.toDate);

            if (Number.isNaN(toDate.getTime())) {
                fail(400, "Invalid toDate.");
            }

            toDate.setHours(23, 59, 59, 999);
            filter.bookingDate.$lte = toDate;
        }

        if (
            filter.bookingDate.$gte &&
            filter.bookingDate.$lte &&
            filter.bookingDate.$gte > filter.bookingDate.$lte
        ) {
            fail(400, "fromDate cannot be after toDate.");
        }
    }

    // Admin can optionally filter by a station.
    if (isAdminUser && req.query.stationId) {
        if (!validObjectId(String(req.query.stationId))) {
            fail(400, "Invalid stationId.");
        }

        const stationId = new mongoose.Types.ObjectId(
            String(req.query.stationId)
        );

        filter.$or = [
            { fromStation: stationId },
            { toStation: stationId },
        ];
    }

    const [bookings, allStations] = await Promise.all([
        Booking.find(filter)
            .select(
                "bookingId bookingDate amount commission status fromStation toStation"
            )
            .populate("fromStation", "stationName stationCode")
            .populate("toStation", "stationName stationCode")
            .sort({ bookingDate: -1, createdAt: -1 })
            .lean(),

        isAdminUser
            ? Station.find({})
                .select("stationName stationCode")
                .lean()
            : Promise.resolve([assignedStation.toObject
                ? assignedStation.toObject()
                : assignedStation]),
    ]);

    const stationMap = new Map();

    for (const station of allStations) {
        const id = String(station._id);

        stationMap.set(id, {
            stationId: id,
            stationName: station.stationName || "Unknown Station",
            stationCode: station.stationCode || "",
            outgoingAmount: 0,
            incomingAmount: 0,
            balance: 0,
            outgoingBookings: 0,
            incomingBookings: 0,
            cancelledOutgoingAmount: 0,
            cancelledIncomingAmount: 0,
        });
    }

    const totals = {
        totalBookings: 0,
        totalAmount: 0,
        paidBookings: 0,
        paidAmount: 0,
        pendingBookings: 0,
        pendingAmount: 0,
        cancelledBookings: 0,
        cancelledAmount: 0,
        activeBookings: 0,
        activeAmount: 0,
        totalCommission: 0,
    };

    for (const booking of bookings) {
        const amount = Number(booking.amount) || 0;
        const commission = Number(booking.commission) || 0;
        const from = booking.fromStation;
        const to = booking.toStation;
        const isCancelled = booking.status === "cancelled";

        totals.totalBookings += 1;
        totals.totalAmount += amount;
        totals.totalCommission += commission;

        if (booking.status === "final") {
            totals.paidBookings += 1;
            totals.paidAmount += amount;
        } else if (booking.status === "pending") {
            totals.pendingBookings += 1;
            totals.pendingAmount += amount;
        } else if (isCancelled) {
            totals.cancelledBookings += 1;
            totals.cancelledAmount += amount;
        }

        if (!isCancelled) {
            totals.activeBookings += 1;
            totals.activeAmount += amount;
        }

        const fromId = from?._id ? String(from._id) : null;
        const toId = to?._id ? String(to._id) : null;

        if (fromId && !stationMap.has(fromId)) {
            stationMap.set(fromId, {
                stationId: fromId,
                stationName: from.stationName || "Unknown Station",
                stationCode: from.stationCode || "",
                outgoingAmount: 0,
                incomingAmount: 0,
                balance: 0,
                outgoingBookings: 0,
                incomingBookings: 0,
                cancelledOutgoingAmount: 0,
                cancelledIncomingAmount: 0,
            });
        }

        if (toId && !stationMap.has(toId)) {
            stationMap.set(toId, {
                stationId: toId,
                stationName: to.stationName || "Unknown Station",
                stationCode: to.stationCode || "",
                outgoingAmount: 0,
                incomingAmount: 0,
                balance: 0,
                outgoingBookings: 0,
                incomingBookings: 0,
                cancelledOutgoingAmount: 0,
                cancelledIncomingAmount: 0,
            });
        }

        // Cancelled bookings stay visible in totals/history,
        // but do not affect the active station balance.
        if (isCancelled) {
            if (fromId && stationMap.has(fromId)) {
                stationMap.get(fromId).cancelledOutgoingAmount += amount;
            }

            if (toId && stationMap.has(toId)) {
                stationMap.get(toId).cancelledIncomingAmount += amount;
            }

            continue;
        }

        // Outgoing: positive; incoming: negative.
        if (fromId && stationMap.has(fromId)) {
            const row = stationMap.get(fromId);
            row.outgoingAmount += amount;
            row.balance += amount;
            row.outgoingBookings += 1;
        }

        if (toId && stationMap.has(toId)) {
            const row = stationMap.get(toId);
            row.incomingAmount += amount;
            row.balance -= amount;
            row.incomingBookings += 1;
        }
    }

    const money = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

    for (const key of Object.keys(totals)) {
        if (key.endsWith("Amount") || key === "totalCommission") {
            totals[key] = money(totals[key]);
        }
    }

    const stationSummary = [...stationMap.values()]
        .map((row) => ({
            ...row,
            outgoingAmount: money(row.outgoingAmount),
            incomingAmount: money(row.incomingAmount),
            balance: money(row.balance),
            cancelledOutgoingAmount: money(row.cancelledOutgoingAmount),
            cancelledIncomingAmount: money(row.cancelledIncomingAmount),
        }))
        .sort((a, b) => a.stationName.localeCompare(b.stationName));

    res.json({
        success: true,
        data: {
            totals,
            stations: stationSummary,
            balanceRule:
                "Pending and paid bookings affect balance; cancelled bookings do not.",
            commissionRule:
                "Commission is reported separately and is not deducted from balance.",
        },
    });
});



/**
 * GET /api/v1/bookings/notifications
 * Get notifications belonging to the logged-in user,
 * with complete booking details for the incoming bookings table.
 */
export const getNotifications = asyncHandler(async (req, res) => {
    const page = Math.max(
        1,
        Number.parseInt(req.query.page, 10) || 1
    );

    const limit = Math.min(
        100,
        Math.max(1, Number.parseInt(req.query.limit, 10) || 20)
    );

    const skip = (page - 1) * limit;

    const allowedStatuses = ["pending", "final", "cancelled"];
    const requestedStatus = String(req.query.status || "").toLowerCase();

    const populateBooking = [
        {
            path: "fromStation",
            select: "stationName stationCode name",
        },
        {
            path: "toStation",
            select: "stationName stationCode name",
        },
        {
            path: "senderParty",
            select: "partyName name",
        },
        {
            path: "receiverParty",
            select: "partyName name",
        },
    ];

    /*
     * ADMIN:
     * Notification collection par depend nahi karna.
     * Booking collection se sabhi non-deleted bookings laani hain.
     */
    if (req.user?.role === "admin") {
        const bookingFilter = {
            isDeleted: { $ne: true },
        };

        if (allowedStatuses.includes(requestedStatus)) {
            bookingFilter.status = requestedStatus;
        }

        const [bookings, total] = await Promise.all([
            Booking.find(bookingFilter)
                .populate(populateBooking)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),

            Booking.countDocuments(bookingFilter),
        ]);

        // Frontend ko existing notification response structure hi milega.
        const notifications = bookings.map((booking) => ({
            _id: booking._id,
            booking,
            isRead: true,
            createdAt: booking.createdAt,
        }));

        return res.status(200).json({
            success: true,
            data: notifications,
            unreadCount: 0,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
            },
        });
    }

    /*
     * SUPERVISOR:
     * Existing notification-based behavior preserve rahega.
     */
    const notificationFilter = {
        recipient: req.user._id,
    };

    if (req.query.unread === "true") {
        notificationFilter.isRead = false;
    }

    const [notifications, total, unreadCount] = await Promise.all([
        Notification.find(notificationFilter)
            .populate({
                path: "booking",
                select: [
                    "bookingId",
                    "status",
                    "bookingDate",
                    "fromStation",
                    "toStation",
                    "senderParty",
                    "receiverParty",
                    "tokenNumber",
                    "noteNumber",
                    "noteImage",
                    "receiverContactNumber",
                    "amount",
                    "commission",
                    "isDeleted",
                    "createdAt",
                ].join(" "),
                populate: populateBooking,
            })
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),

        Notification.countDocuments(notificationFilter),

        Notification.countDocuments({
            recipient: req.user._id,
            isRead: false,
        }),
    ]);

    const validNotifications = notifications.filter(
        (notification) =>
            notification.booking &&
            notification.booking.isDeleted !== true
    );

    return res.status(200).json({
        success: true,
        data: validNotifications,
        unreadCount,
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        },
    });
});


/**
 * PATCH /api/v1/bookings/notifications/:id/read
 * Mark the logged-in user's notification as read.
 */
export const markNotificationRead = asyncHandler(async (req, res) => {
    if (!validObjectId(req.params.id)) {
        fail(400, "Invalid notification ID.");
    }

    const notification = await Notification.findOneAndUpdate(
        {
            _id: req.params.id,
            recipient: req.user._id,
        },
        {
            $set: {
                isRead: true,
                readAt: new Date(),
            },
        },
        {
            new: true,
            runValidators: true,
        }
    );

    if (!notification) {
        fail(404, "Notification not found.");
    }

    res.json({
        success: true,
        message: "Notification marked as read.",
        data: notification,
    });
});
