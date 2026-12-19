import mongoose from "mongoose";

const stationSchema = new mongoose.Schema(
    {
        stationName: {
            type: String,
            required: true,
            trim: true,
        },

        stationCode: {
            type: String,
            required: true,
            unique: true,
            trim: true,
            uppercase: true,
            match: /^[A-Z0-9]+$/,
        },

        address: {
            type: String,
            required: true,
            trim: true,
        },
    },
    {
        timestamps: true,
    }
);

const Station =
    mongoose.models.Station ||
    mongoose.model("Station", stationSchema);

export default Station;