import multer from "multer";

export const notFoundHandler = (req, res, next) => {
    res.status(404).json({
        success: false,
        message: `Route not found: ${req.method} ${req.originalUrl}`,
    });
};

export const errorHandler = (error, req, res, next) => {
    if (res.headersSent) {
        return next(error);
    }

    let statusCode = error.statusCode || error.status || 500;
    let message = error.message || "Internal server error";

    if (error instanceof multer.MulterError) {
        statusCode = 400;

        if (error.code === "LIMIT_FILE_SIZE") {
            message = "Image size cannot exceed 5 MB";
        } else if (error.code === "LIMIT_FILE_COUNT") {
            message = "Only one image can be uploaded at a time";
        } else {
            message = "Image upload failed validation";
        }
    }

    if (error.name === "ValidationError") {
        statusCode = 400;
        message = Object.values(error.errors)
            .map((item) => item.message)
            .join(", ");
    }

    if (error.name === "CastError") {
        statusCode = 400;
        message = "Invalid resource ID";
    }

    if (error.code === 11000) {
        statusCode = 409;
        const field = Object.keys(error.keyValue || {})[0];
        message = field
            ? `${field} already exists`
            : "Duplicate value already exists";
    }

    if (process.env.NODE_ENV !== "production") {
        console.error(error);
    }

    res.status(statusCode).json({
        success: false,
        message:
            statusCode >= 500 && process.env.NODE_ENV === "production"
                ? "Internal server error"
                : message,
    });
};