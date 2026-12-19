import mongoose from "mongoose";
import Station from "../models/Station.js";

// CREATE STATION
export const createStation = async (req, res) => {
    try {
        const { stationName, stationCode, address } = req.body;

        if (
            !stationName?.trim() ||
            !stationCode?.trim() ||
            !address?.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Station name, code and address are required",
            });
        }

        const code = stationCode.trim().toUpperCase();

        const existing = await Station.findOne({ stationCode: code });

        if (existing) {
            return res.status(409).json({
                success: false,
                message: "Station code already exists",
            });
        }

        const station = await Station.create({
            stationName: stationName.trim(),
            stationCode: code,
            address: address.trim(),
        });

        return res.status(201).json({
            success: true,
            message: "Station created successfully",
            data: station,
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "Station code already exists",
            });
        }

        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
};

// GET ALL STATIONS
export const getStations = async (req, res) => {
    try {
        const stations = await Station.find().sort({ stationName: 1 });

        return res.status(200).json({
            success: true,
            count: stations.length,
            data: stations,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
};

// GET SINGLE STATION
export const getStationById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid station ID",
            });
        }

        const station = await Station.findById(id);

        if (!station) {
            return res.status(404).json({
                success: false,
                message: "Station not found",
            });
        }

        return res.status(200).json({
            success: true,
            data: station,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
};

// UPDATE STATION
export const updateStation = async (req, res) => {
    try {
        const { id } = req.params;
        const { stationName, stationCode, address } = req.body;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid station ID",
            });
        }

        const updates = {};

        if (stationName !== undefined) {
            if (typeof stationName !== "string" || !stationName.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Station name cannot be empty",
                });
            }

            updates.stationName = stationName.trim();
        }

        if (stationCode !== undefined) {
            if (typeof stationCode !== "string" || !stationCode.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Station code cannot be empty",
                });
            }

            updates.stationCode = stationCode.trim().toUpperCase();

            const duplicate = await Station.findOne({
                stationCode: updates.stationCode,
                _id: { $ne: id },
            });

            if (duplicate) {
                return res.status(409).json({
                    success: false,
                    message: "Station code already exists",
                });
            }
        }

        if (address !== undefined) {
            if (typeof address !== "string" || !address.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Address cannot be empty",
                });
            }

            updates.address = address.trim();
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({
                success: false,
                message: "Please provide station details to update",
            });
        }

        const station = await Station.findByIdAndUpdate(
            id,
            { $set: updates },
            { new: true, runValidators: true }
        );

        if (!station) {
            return res.status(404).json({
                success: false,
                message: "Station not found",
            });
        }

        return res.status(200).json({
            success: true,
            message: "Station updated successfully",
            data: station,
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "Station code already exists",
            });
        }

        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
};

// DELETE STATION
export const deleteStation = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid station ID",
            });
        }

        const station = await Station.findByIdAndDelete(id);

        if (!station) {
            return res.status(404).json({
                success: false,
                message: "Station not found",
            });
        }

        return res.status(200).json({
            success: true,
            message: "Station deleted successfully",
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
};