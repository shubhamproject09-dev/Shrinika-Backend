import mongoose from "mongoose";
import asyncHandler from "express-async-handler";
import cloudinary from "../config/cloudinary.js";

import Booking from "../models/Booking.js";
import BookingCounter from "../models/BookingCounter.js";
import Station from "../models/Station.js";
import Party from "../models/party.model.js";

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

// PATCH /api/v1/bookings/:id/finalize
export const finalizeBooking = asyncHandler(async (req, res) => {
    checkPermission(req, "update");

    const booking = await getBookingForUser(req, false);

    if (booking.status !== "pending") {
        fail(400, "Only pending bookings can be finalized.");
    }

    booking.status = "final";
    booking.finalizedAt = new Date();
    booking.finalizedBy = req.user._id;

    await booking.save();

    res.json({
        success: true,
        message: "Booking finalized successfully.",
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
