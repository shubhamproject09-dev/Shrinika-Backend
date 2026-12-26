import "dotenv/config.js";

import http from "http";
import { Server } from "socket.io";

import app from "./app.js";
import connectDB from "./src/config/db.js";
import initializeSocket from "./src/socket/index.js";

const PORT = process.env.PORT || 4050;

const startServer = async () => {
    try {
        await connectDB();

        const httpServer = http.createServer(app);

        const io = new Server(httpServer, {
            cors: {
                origin: process.env.CLIENT_URL
                    ? process.env.CLIENT_URL
                        .split(",")
                        .map((url) => url.trim())
                    : true,
                credentials: true,
            },
        });

        app.set("io", io);
        initializeSocket(io);

        httpServer.listen(PORT, "0.0.0.0", () => {
            console.log(`Shrinika API running on port ${PORT}`);
            console.log(`Socket.IO server ready on port ${PORT}`);
            console.log(`Health: http://localhost:${PORT}/api/health`);
        });

        const shutdown = () => {
            console.log("Shutting down Shrinika API...");

            io.close(() => {
                httpServer.close(() => {
                    process.exit(0);
                });
            });
        };

        process.on("SIGINT", shutdown);
        process.on("SIGTERM", shutdown);
    } catch (error) {
        console.error("Server startup failed:", error.message);
        process.exit(1);
    }
};

startServer();