
import { Readable } from "node:stream";
import User from "../models/User.js";
import cloudinary from "../config/cloudinary.js";

const uploadBufferToCloudinary = (buffer) =>
    new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            {
                folder: "shrinika/profiles",
                resource_type: "image",
                allowed_formats: ["jpg", "jpeg", "png", "webp"],
                transformation: [
                    {
                        width: 600,
                        height: 600,
                        crop: "limit",
                    },
                ],
            },
            (error, result) => {
                if (error) return reject(error);
                resolve(result);
            }
        );

        Readable.from(buffer).pipe(stream);
    });

const getMyProfile = async (req, res) => {
    return res.json({
        success: true,
        user: req.user.toSafeObject(),
    });
};

const updateMyProfile = async (req, res, next) => {
    try {
        const allowedFields = ["name", "phone", "address"];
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

        const user = await User.findByIdAndUpdate(
            req.user._id,
            { $set: updates },
            { new: true, runValidators: true }
        );

        if (!user || !user.isActive) {
            return res.status(401).json({
                success: false,
                message: "User account is unavailable",
            });
        }

        return res.json({
            success: true,
            message: "Profile updated successfully",
            user: user.toSafeObject(),
        });
    } catch (error) {
        next(error);
    }
};

const updateProfileImage = async (req, res, next) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "Please select a profile image",
            });
        }

        const user = await User.findById(req.user._id);

        if (!user || !user.isActive) {
            return res.status(401).json({
                success: false,
                message: "User account is unavailable",
            });
        }

        const uploaded = await uploadBufferToCloudinary(req.file.buffer);

        const previousPublicId = user.profileImage?.publicId;

        user.profileImage = {
            url: uploaded.secure_url,
            publicId: uploaded.public_id,
        };

        await user.save();

        // Delete old image only after the new upload is saved.
        if (previousPublicId && previousPublicId !== uploaded.public_id) {
            try {
                await cloudinary.uploader.destroy(previousPublicId);
            } catch (cleanupError) {
                console.error(
                    "Old profile image cleanup failed:",
                    cleanupError.message
                );
            }
        }

        return res.json({
            success: true,
            message: "Profile image updated successfully",
            profileImage: user.profileImage,
            user: user.toSafeObject(),
        });
    } catch (error) {
        next(error);
    }
};

export {
    getMyProfile,
    updateMyProfile,
    updateProfileImage,
};
