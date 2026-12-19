
import { v2 as cloudinary } from "cloudinary";
import asyncHandler from "express-async-handler";

export const uploadImage = asyncHandler(async (req, res) => {
    if (!req.file) {
        res.status(400);
        throw new Error("Please select an image.");
    }

    const result = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            {
                folder: "shrinika",
                resource_type: "image",
            },
            (error, uploadedImage) => {
                if (error) {
                    return reject(error);
                }

                resolve(uploadedImage);
            }
        );

        stream.end(req.file.buffer);
    });

    res.status(201).json({
        success: true,
        message: "Image uploaded successfully.",
        data: {
            url: result.secure_url,
            publicId: result.public_id,
        },
    });
});
