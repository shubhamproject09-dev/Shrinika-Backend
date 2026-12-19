
import app from "../app.js";
import connectDB from "../src/config/db.js";

let dbConnectionPromise;

export default async function handler(req, res) {
    try {
        if (!dbConnectionPromise) {
            dbConnectionPromise = connectDB().catch((error) => {
                dbConnectionPromise = null;
                throw error;
            });
        }

        await dbConnectionPromise;

        return app(req, res);
    } catch (error) {
        console.error("Vercel MongoDB connection failed:", {
            name: error.name,
            message: error.message,
        });

        return res.status(503).json({
            success: false,
            message: "Database connection failed",
        });
    }
}
