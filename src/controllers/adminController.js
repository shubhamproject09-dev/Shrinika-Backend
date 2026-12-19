
import mongoose from "mongoose";
import User from "../models/User.js";
import RefreshToken from "../models/RefreshToken.js";
import asyncHandler from "express-async-handler";

const MODULES = [
    "dashboard",
    "booking",
    "party",
    "station",
    "summaryRecord",
    "ledger",
    "upload",
    "reports",
    "userManagement",
];

const ACTIONS = ["view", "create", "update", "delete"];

const isValidObjectId = (id) =>
    mongoose.Types.ObjectId.isValid(id);

const validatePermissions = (permissions) => {
    if (
        !permissions ||
        typeof permissions !== "object" ||
        Array.isArray(permissions)
    ) {
        return "Permissions must be an object";
    }

    for (const [moduleName, actions] of Object.entries(permissions)) {
        if (!MODULES.includes(moduleName)) {
            return `Unknown module: ${moduleName}`;
        }

        if (
            !actions ||
            typeof actions !== "object" ||
            Array.isArray(actions)
        ) {
            return `Invalid permissions for ${moduleName}`;
        }

        for (const [action, value] of Object.entries(actions)) {
            if (!ACTIONS.includes(action)) {
                return `Unknown action: ${action}`;
            }

            if (typeof value !== "boolean") {
                return `${moduleName}.${action} must be true or false`;
            }
        }
    }

    return null;
};

const getDefaultPermissions = () => ({
    dashboard: {
        view: true,
    },
    booking: {
        view: true,
        create: true,
        update: true,
        delete: true,
    },
});

const createSupervisor = async (req, res, next) => {
    try {
        const {
            name,
            email,
            password,
            phone = "",
            address = "",
            assignedStation = "",
            permissions,
        } = req.body;

        if (
            typeof name !== "string" ||
            name.trim().length < 2 ||
            name.trim().length > 100
        ) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid full name",
            });
        }

        if (
            typeof email !== "string" ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
        ) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid email address",
            });
        }

        if (
            typeof password !== "string" ||
            password.length < 10 ||
            password.length > 128
        ) {
            return res.status(400).json({
                success: false,
                message: "Password must be 10 to 128 characters long",
            });
        }

        if (
            typeof phone !== "string" ||
            phone.length > 20 ||
            typeof address !== "string" ||
            address.length > 500 ||
            typeof assignedStation !== "string" ||
            assignedStation.length > 100
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid phone, address, or station",
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        const existingUser = await User.findOne({
            email: normalizedEmail,
        }).lean();

        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: "An account with this email already exists",
            });
        }

        if (permissions !== undefined) {
            const permissionError = validatePermissions(permissions);

            if (permissionError) {
                return res.status(400).json({
                    success: false,
                    message: permissionError,
                });
            }
        }

        const supervisor = await User.create({
            name: name.trim(),
            email: normalizedEmail,
            password,
            phone: phone.trim(),
            address: address.trim(),
            assignedStation: assignedStation.trim(),
            role: "supervisor",
            permissions: permissions ?? getDefaultPermissions(),
            isActive: true,
        });

        return res.status(201).json({
            success: true,
            message: "Supervisor created successfully",
            user: supervisor.toSafeObject(),
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "An account with this email already exists",
            });
        }

        next(error);
    }
};

const listSupervisors = async (req, res, next) => {
    try {
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(
            100,
            Math.max(1, Number(req.query.limit) || 20)
        );

        const filter = { role: "supervisor" };

        if (["true", "false"].includes(req.query.isActive)) {
            filter.isActive = req.query.isActive === "true";
        }

        if (typeof req.query.search === "string") {
            const search = req.query.search.trim().slice(0, 100);

            if (search) {
                const escaped = search.replace(
                    /[.*+?^${}()|[\]\\]/g,
                    "\\$&"
                );

                filter.$or = [
                    { name: { $regex: escaped, $options: "i" } },
                    { email: { $regex: escaped, $options: "i" } },
                    {
                        assignedStation: {
                            $regex: escaped,
                            $options: "i",
                        },
                    },
                ];
            }
        }

        const [users, total] = await Promise.all([
            User.find(filter)
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit),
            User.countDocuments(filter),
        ]);

        return res.json({
            success: true,
            users: users.map((user) => user.toSafeObject()),
            pagination: {
                page,
                limit,
                total,
                pages: Math.ceil(total / limit),
            },
        });
    } catch (error) {
        next(error);
    }
};

const getSupervisor = async (req, res, next) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid supervisor ID",
            });
        }

        const user = await User.findOne({
            _id: req.params.id,
            role: "supervisor",
        });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "Supervisor not found",
            });
        }

        return res.json({
            success: true,
            user: user.toSafeObject(),
        });
    } catch (error) {
        next(error);
    }
};

const updateSupervisor = async (req, res, next) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid supervisor ID",
            });
        }

        const allowedFields = [
            "name",
            "phone",
            "address",
            "assignedStation",
        ];

        const updates = {};

        for (const field of allowedFields) {
            if (req.body[field] !== undefined) {
                if (typeof req.body[field] !== "string") {
                    return res.status(400).json({
                        success: false,
                        message: `${field} must be a string`,
                    });
                }

                updates[field] = req.body[field].trim();
            }
        }

        if (
            updates.name !== undefined &&
            (updates.name.length < 2 || updates.name.length > 100)
        ) {
            return res.status(400).json({
                success: false,
                message: "Name must be 2 to 100 characters long",
            });
        }

        if (
            updates.phone !== undefined &&
            updates.phone.length > 20
        ) {
            return res.status(400).json({
                success: false,
                message: "Phone cannot exceed 20 characters",
            });
        }

        if (
            updates.address !== undefined &&
            updates.address.length > 500
        ) {
            return res.status(400).json({
                success: false,
                message: "Address cannot exceed 500 characters",
            });
        }

        if (
            updates.assignedStation !== undefined &&
            updates.assignedStation.length > 100
        ) {
            return res.status(400).json({
                success: false,
                message: "Station cannot exceed 100 characters",
            });
        }

        const user = await User.findOneAndUpdate(
            {
                _id: req.params.id,
                role: "supervisor",
            },
            { $set: updates },
            { new: true, runValidators: true }
        );

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "Supervisor not found",
            });
        }

        return res.json({
            success: true,
            message: "Supervisor updated successfully",
            user: user.toSafeObject(),
        });
    } catch (error) {
        next(error);
    }
};

const updateSupervisorPermissions = async (req, res, next) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid supervisor ID",
            });
        }

        const permissionError = validatePermissions(req.body.permissions);

        if (permissionError) {
            return res.status(400).json({
                success: false,
                message: permissionError,
            });
        }

        const user = await User.findOne({
            _id: req.params.id,
            role: "supervisor",
        });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "Supervisor not found",
            });
        }

        user.permissions = req.body.permissions;
        await user.save();

        return res.json({
            success: true,
            message: "Supervisor permissions updated successfully",
            user: user.toSafeObject(),
        });
    } catch (error) {
        next(error);
    }
};

const updateSupervisorStatus = async (req, res, next) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid supervisor ID",
            });
        }

        if (typeof req.body.isActive !== "boolean") {
            return res.status(400).json({
                success: false,
                message: "isActive must be true or false",
            });
        }

        const user = await User.findOneAndUpdate(
            {
                _id: req.params.id,
                role: "supervisor",
            },
            { $set: { isActive: req.body.isActive } },
            { new: true, runValidators: true }
        );

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "Supervisor not found",
            });
        }

        // Revoke active refresh tokens immediately on deactivation.
        if (!user.isActive) {
            await RefreshToken.updateMany(
                {
                    user: user._id,
                    revokedAt: null,
                },
                {
                    $set: { revokedAt: new Date() },
                }
            );
        }

        return res.json({
            success: true,
            message: user.isActive
                ? "Supervisor activated successfully"
                : "Supervisor deactivated successfully",
            user: user.toSafeObject(),
        });
    } catch (error) {
        next(error);
    }
};


const resetSupervisorPassword = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { newPassword } = req.body;

    // Validate supervisor ID
    if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({
            success: false,
            message: "Invalid supervisor ID",
        });
    }

    // Validate new password
    if (typeof newPassword !== "string" || !newPassword.trim()) {
        return res.status(400).json({
            success: false,
            message: "New password is required",
        });
    }

    if (newPassword.length < 10) {
        return res.status(400).json({
            success: false,
            message: "Password must contain at least 10 characters",
        });
    }

    if (newPassword.length > 128) {
        return res.status(400).json({
            success: false,
            message: "Password cannot exceed 128 characters",
        });
    }

    // Find the target user
    const supervisor = await User.findById(id).select("+password");

    if (!supervisor || supervisor.role !== "supervisor") {
        return res.status(404).json({
            success: false,
            message: "Supervisor not found",
        });
    }

    // Set new password; User model's pre-save hook will hash it
    supervisor.password = newPassword;
    supervisor.passwordChangedAt = new Date();

    await supervisor.save();

    // Revoke the supervisor's active refresh tokens
    await RefreshToken.updateMany(
        {
            user: supervisor._id,
            revokedAt: null,
        },
        {
            $set: {
                revokedAt: new Date(),
            },
        }
    );

    return res.status(200).json({
        success: true,
        message: "Supervisor password reset successfully. They must log in again.",
    });
});

export {
    createSupervisor,
    listSupervisors,
    getSupervisor,
    updateSupervisor,
    updateSupervisorPermissions,
    updateSupervisorStatus,
    resetSupervisorPassword
};
