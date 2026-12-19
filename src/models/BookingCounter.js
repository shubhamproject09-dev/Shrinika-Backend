import mongoose from "mongoose";

const bookingCounterSchema = new mongoose.Schema(
    {
        stationCode: {
            type: String,
            required: true,
            uppercase: true,
            trim: true,
        },

        sequence: {
            type: Number,
            required: true,
            default: 0,
            min: 0,
        },
    },
    {
        timestamps: true,
        versionKey: false,
    }
);

bookingCounterSchema.index(
    { stationCode: 1 },
    { unique: true }
);

const BookingCounter =
    mongoose.models.BookingCounter ||
    mongoose.model("BookingCounter", bookingCounterSchema);

export default BookingCounter;