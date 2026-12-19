
import "dotenv/config.js";

import app from "./app.js";
import connectDB from "./src/config/db.js";

const PORT = process.env.PORT || 4050;

const startServer = async () => {
    try {
        await connectDB();

        const server = app.listen(PORT, "0.0.0.0", () => {
            console.log(`Shrinika API running on port ${PORT}`);
            console.log(`Health: http://localhost:${PORT}/api/health`);
        });

        const shutdown = () => {
            console.log("Shutting down Shrinika API...");

            server.close(() => {
                process.exit(0);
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
