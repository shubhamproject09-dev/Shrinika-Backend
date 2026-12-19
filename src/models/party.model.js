// Backend/models/party.model.js

import mongoose from "mongoose";

const partySchema = new mongoose.Schema(
    {
        partyName: {
            type: String,
            required: [true, "Party name is required"],
            trim: true,
            minlength: [2, "Party name must contain at least 2 characters"],
            maxlength: [150, "Party name cannot exceed 150 characters"],
        },

        city: {
            type: String,
            trim: true,
            maxlength: [100, "City cannot exceed 100 characters"],
        },

        address: {
            type: String,
            trim: true,
            maxlength: [500, "Address cannot exceed 500 characters"],
        },

        contactNumber: {
            type: String,
            trim: true,
            default: "",
            maxlength: [20, "Contact number cannot exceed 20 characters"],
            validate: {
                validator(value) {
                    // Empty contact number allowed.
                    if (!value) return true;

                    // Digits, spaces and common international phone symbols.
                    return /^[0-9+\-().\s]+$/.test(value);
                },
                message: "Please enter a valid contact number",
            },
        },
    },
    {
        timestamps: true,
        versionKey: false,
    }
);

// Useful indexes for party search.
partySchema.index({ partyName: 1 });
partySchema.index({ city: 1 });

const Party = mongoose.model("Party", partySchema);

export default Party;