
import mongoose from "mongoose";

const connectDB = async () => {
    const uri = process.env.MONGODB_URI?.trim();

    if (!uri) {
        throw new Error("MONGODB_URI is missing in Backend/.env");
    }

    if (!/^mongodb(\+srv)?:\/\//i.test(uri)) {
        throw new Error(
            "Invalid MONGODB_URI. Check the connection string in Backend/.env"
        );
    }

    try {
        await mongoose.connect(uri, {
            dbName: "Shrikarni",
        });

        console.log("MongoDB connected successfully");
        console.log("Database name:", mongoose.connection.name);
        console.log("MongoDB host:", mongoose.connection.host);
    } catch (error) {
        console.error("MongoDB connection failed:", error.message);
        throw error;
    }
};

export default connectDB;
