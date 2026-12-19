
import "dotenv/config";
import mongoose from "mongoose";
import User from "../../src/models/User.js";

const createAdmin = async () => {
    try {
        const {
            MONGODB_URI,
            ADMIN_NAME,
            ADMIN_EMAIL,
            ADMIN_PASSWORD,
            ADMIN_PHONE,
        } = process.env;

        if (!MONGODB_URI || !ADMIN_NAME || !ADMIN_EMAIL || !ADMIN_PASSWORD) {
            throw new Error("Required admin environment variables are missing");
        }

        if (ADMIN_PASSWORD.length < 10 || ADMIN_PASSWORD.length > 128) {
            throw new Error("Admin password must be 10 to 128 characters");
        }

        await mongoose.connect(MONGODB_URI, {
            dbName: "Shrikarni",
        });

        const email = ADMIN_EMAIL.trim().toLowerCase();
        let admin = await User.findOne({ email });

        if (admin) {
            admin.password = ADMIN_PASSWORD;
            admin.passwordChangedAt = new Date();
            admin.isActive = true;

            await admin.save();

            console.log("Existing admin password updated successfully!");
        } else {
            admin = await User.create({
                name: ADMIN_NAME.trim(),
                email,
                password: ADMIN_PASSWORD,
                role: "admin",
                phone: ADMIN_PHONE || "",
                assignedStation: "",
                isActive: true,
            });

            console.log("Admin created successfully!");
        }

        console.log("Email:", admin.email);
        console.log("Role:", admin.role);
    } catch (error) {
        console.error("Admin update failed:", error.message);
        process.exitCode = 1;
    } finally {
        if (mongoose.connection.readyState !== 0) {
            await mongoose.disconnect();
        }
    }
};

createAdmin();
