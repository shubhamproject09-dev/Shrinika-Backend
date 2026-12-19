import mongoose from "mongoose";

const noteImageSchema = new mongoose.Schema(
    {
        url: {
            type: String,
            default: "",
            trim: true,
        },
        publicId: {
            type: String,
            default: "",
            trim: true,
        },
    },
    { _id: false }
);

const bookingSchema = new mongoose.Schema(
    {
        bookingId: {
            type: String,
            required: true,
            unique: true,
            immutable: true,
            trim: true,
        },

        stationCode: {
            type: String,
            required: true,
            immutable: true,
            uppercase: true,
            trim: true,
            index: true,
        },

        bookingDate: {
            type: Date,
            required: true,
            default: Date.now,
        },

        fromStation: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Station",
            required: true,
        },

        toStation: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Station",
            required: true,
        },

        senderParty: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Party",
            required: true,
        },

        receiverParty: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Party",
            required: true,
        },

        tokenNumber: {
            type: String,
            required: true,
            trim: true,
        },

        amount: {
            type: Number,
            required: true,
            min: 0,
        },

        commission: {
            type: Number,
            default: 0,
            min: 0,
        },

        noteNumber: {
            type: String,
            default: "",
            trim: true,
        },

        noteImage: {
            type: noteImageSchema,
            default: () => ({}),
        },

        receiverContactNumber: {
            type: String,
            default: "",
            trim: true,
        },

        status: {
            type: String,
            enum: ["pending", "final", "cancelled"],
            default: "pending",
            index: true,
        },

        finalizedAt: {
            type: Date,
            default: null,
        },

        finalizedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },

        cancelledAt: {
            type: Date,
            default: null,
        },

        cancelledBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },

        cancellationReason: {
            type: String,
            default: "",
            trim: true,
            maxlength: 500,
        },

        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            immutable: true,
            index: true,
        },

        createdByRole: {
            type: String,
            enum: ["admin", "supervisor"],
            required: true,
            immutable: true,
        },

        isDeleted: {
            type: Boolean,
            default: false,
            index: true,
        },

        deletedAt: {
            type: Date,
            default: null,
        },

        deletedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },

        restoredAt: {
            type: Date,
            default: null,
        },

        restoredBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
    },
    {
        timestamps: true,
        versionKey: false,
    }
);

bookingSchema.index({ stationCode: 1, createdAt: -1 });
bookingSchema.index({ createdBy: 1, createdAt: -1 });
bookingSchema.index({ isDeleted: 1, status: 1, createdAt: -1 });

const Booking =
    mongoose.models.Booking ||
    mongoose.model("Booking", bookingSchema);

export default Booking;