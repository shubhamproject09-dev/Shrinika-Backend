import "dotenv/config";

import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import cookieParser from "cookie-parser";
import multer from "multer";

// Existing routes
import healthRoutes from "./src/routes/health.routes.js";
import uploadRoutes from "./src/routes/upload.routes.js";

// New authentication routes
import authRoutes from "./src/routes/authRoutes.js";
import adminRoutes from "./src/routes/adminRoutes.js";
import profileRoutes from "./src/routes/profileRoutes.js";
import stationRoutes from "./src/routes/station.routes.js";
import partyRoutes from "./src/routes/party.routes.js";
import bookingRoutes from "./src/routes/booking.routes.js";
import chatRoutes from "./src/routes/chat.routes.js";

// Error handling middleware
import {
    notFoundHandler,
    errorHandler,
} from "./src/middleware/errorHandler.js";


const app = express();

// Trust the Vercel proxy for client IP detection.
app.set("trust proxy", 1);

app.disable("x-powered-by");

app.use(helmet());

app.use(
    cors({
        origin: process.env.CLIENT_URL
            ? process.env.CLIENT_URL.split(",").map((url) => url.trim())
            : true,
        credentials: true,
    })
);

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

if (process.env.NODE_ENV !== "production") {
    app.use(morgan("dev"));
}

// General API rate limiter
app.use(
    "/api",
    rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 200,
        standardHeaders: true,
        legacyHeaders: false,
    })
);

// Stricter limiter for login and token refresh
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many authentication requests. Please try again later.",
    },
});

// Home route
app.get("/", (req, res) => {
    res.status(200).json({
        success: true,
        message: "Welcome to Shrinika API",
    });
});

// Existing health route
app.use("/api/health", healthRoutes);

// Existing upload routes — preserve your current functionality
app.use("/api/upload", uploadRoutes);

// New authentication routes
app.use("/api/v1/auth/login", authLimiter);
app.use("/api/v1/auth/refresh", authLimiter);
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/admin", adminRoutes);
app.use("/api/v1/profile", profileRoutes);
app.use("/api/v1/stations", stationRoutes);
app.use("/api/v1/parties", partyRoutes);
app.use("/api/v1/bookings", bookingRoutes);
app.use("/api/v1/chat", chatRoutes);

// 404 handler
app.use(notFoundHandler);

// Centralized error handler — must be last
app.use(errorHandler);

export default app;