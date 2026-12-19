// Backend/controllers/party.controller.js

import mongoose from "mongoose";
import Party from "../models/party.model.js";

// Escape special regex characters from user input.
const escapeRegex = (value) =>
    value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Consistent API error response.
const sendError = (res, statusCode, message, errors) => {
    const response = {
        success: false,
        message,
    };

    if (errors) {
        response.errors = errors;
    }

    return res.status(statusCode).json(response);
};

// Validate MongoDB ObjectId.
const isValidId = (id) => mongoose.isValidObjectId(id);

// Normalize and validate party fields.
const validatePartyInput = (body, { partial = false } = {}) => {
    const errors = {};
    const data = {};

    const fields = ["partyName", "city", "address", "contactNumber"];

    for (const field of fields) {
        if (!Object.prototype.hasOwnProperty.call(body, field)) {
            if (!partial && field !== "contactNumber") {
                errors[field] = `${field} is required`;
            }
            continue;
        }

        if (typeof body[field] !== "string") {
            errors[field] = `${field} must be a string`;
            continue;
        }

        data[field] = body[field].trim();
    }

    if (partial) {
        if (Object.keys(data).length === 0 && Object.keys(errors).length === 0) {
            errors.body = "Provide at least one field to update";
        }
    }

    if (
        Object.prototype.hasOwnProperty.call(data, "partyName") &&
        !data.partyName
    ) {
        errors.partyName = "Party name is required";
    }

    if (
        Object.prototype.hasOwnProperty.call(data, "partyName") &&
        data.partyName.length < 2
    ) {
        errors.partyName = "Party name must contain at least 2 characters";
    }

    if (
        Object.prototype.hasOwnProperty.call(data, "partyName") &&
        data.partyName.length > 150
    ) {
        errors.partyName = "Party name cannot exceed 150 characters";
    }

    if (
        Object.prototype.hasOwnProperty.call(data, "city") &&
        !data.city
    ) {
        errors.city = "City is required";
    }

    if (
        Object.prototype.hasOwnProperty.call(data, "city") &&
        data.city.length > 100
    ) {
        errors.city = "City cannot exceed 100 characters";
    }

    if (
        Object.prototype.hasOwnProperty.call(data, "address") &&
        !data.address
    ) {
        errors.address = "Address is required";
    }

    if (
        Object.prototype.hasOwnProperty.call(data, "address") &&
        data.address.length > 500
    ) {
        errors.address = "Address cannot exceed 500 characters";
    }

    if (
        Object.prototype.hasOwnProperty.call(data, "contactNumber") &&
        data.contactNumber.length > 20
    ) {
        errors.contactNumber =
            "Contact number cannot exceed 20 characters";
    }

    if (
        Object.prototype.hasOwnProperty.call(data, "contactNumber") &&
        data.contactNumber &&
        !/^[0-9+\-().\s]+$/.test(data.contactNumber)
    ) {
        errors.contactNumber = "Please enter a valid contact number";
    }

    // During partial updates, an explicitly empty required field is invalid.
    // Omitted required fields remain unchanged.
    return { data, errors };
};

// CREATE PARTY
export const createParty = async (req, res) => {
    try {
        const { data, errors } = validatePartyInput(req.body);

        if (Object.keys(errors).length > 0) {
            return sendError(res, 400, "Please correct the party details", errors);
        }

        const party = await Party.create({
            partyName: data.partyName,
            city: data.city,
            address: data.address,
            contactNumber: data.contactNumber ?? "",
        });

        return res.status(201).json({
            success: true,
            message: "Party created successfully",
            data: party,
        });
    } catch (error) {
        console.error("Create party error:", error);

        if (error.name === "ValidationError") {
            return sendError(res, 400, "Party validation failed", error.errors);
        }

        return sendError(res, 500, "Unable to create party");
    }
};

// GET ALL PARTIES
// Supports:
// ?page=1&limit=10&search=delhi&sortBy=partyName&order=asc
export const getAllParties = async (req, res) => {
    try {
        const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);

        const requestedLimit =
            Number.parseInt(req.query.limit, 10) || 10;

        const limit = Math.min(100, Math.max(1, requestedLimit));

        const search =
            typeof req.query.search === "string"
                ? req.query.search.trim()
                : "";

        const allowedSortFields = [
            "partyName",
            "city",
            "createdAt",
            "updatedAt",
        ];

        const sortBy = allowedSortFields.includes(req.query.sortBy)
            ? req.query.sortBy
            : "createdAt";

        const order = req.query.order === "asc" ? 1 : -1;

        const filter = {};

        if (search) {
            const safeSearch = new RegExp(escapeRegex(search), "i");

            filter.$or = [
                { partyName: safeSearch },
                { city: safeSearch },
                { address: safeSearch },
                { contactNumber: safeSearch },
            ];
        }

        const total = await Party.countDocuments(filter);
        const totalPages = Math.ceil(total / limit);

        const parties = await Party.find(filter)
            .sort({ [sortBy]: order, _id: 1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .lean();

        return res.status(200).json({
            success: true,
            message: "Parties fetched successfully",
            data: parties,
            pagination: {
                total,
                page,
                limit,
                totalPages,
                hasNextPage: page < totalPages,
                hasPrevPage: page > 1 && totalPages > 0,
            },
        });
    } catch (error) {
        console.error("Get parties error:", error);

        return sendError(res, 500, "Unable to fetch parties");
    }
};

// GET PARTY BY ID
export const getPartyById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return sendError(res, 400, "Invalid party ID");
        }

        const party = await Party.findById(id).lean();

        if (!party) {
            return sendError(res, 404, "Party not found");
        }

        return res.status(200).json({
            success: true,
            message: "Party fetched successfully",
            data: party,
        });
    } catch (error) {
        console.error("Get party by ID error:", error);

        return sendError(res, 500, "Unable to fetch party");
    }
};

// UPDATE PARTY
export const updateParty = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return sendError(res, 400, "Invalid party ID");
        }

        const { data, errors } = validatePartyInput(req.body, {
            partial: true,
        });

        if (Object.keys(errors).length > 0) {
            return sendError(res, 400, "Please correct the party details", errors);
        }

        const party = await Party.findByIdAndUpdate(
            id,
            { $set: data },
            {
                new: true,
                runValidators: true,
                context: "query",
            }
        );

        if (!party) {
            return sendError(res, 404, "Party not found");
        }

        return res.status(200).json({
            success: true,
            message: "Party updated successfully",
            data: party,
        });
    } catch (error) {
        console.error("Update party error:", error);

        if (error.name === "ValidationError") {
            return sendError(res, 400, "Party validation failed", error.errors);
        }

        return sendError(res, 500, "Unable to update party");
    }
};

// DELETE PARTY
export const deleteParty = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return sendError(res, 400, "Invalid party ID");
        }

        const party = await Party.findByIdAndDelete(id);

        if (!party) {
            return sendError(res, 404, "Party not found");
        }

        return res.status(200).json({
            success: true,
            message: "Party deleted successfully",
            data: {
                _id: party._id,
            },
        });
    } catch (error) {
        console.error("Delete party error:", error);

        return sendError(res, 500, "Unable to delete party");
    }
};