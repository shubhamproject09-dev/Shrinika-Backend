// Backend/routes/party.routes.js

import express from "express";

import {
    createParty,
    getAllParties,
    getPartyById,
    updateParty,
    deleteParty,
} from "../controllers/party.controller.js";

const router = express.Router();

// GET /api/v1/parties
// GET /api/v1/parties?page=1&limit=10&search=Delhi
router.get("/", getAllParties);

// POST /api/v1/parties
router.post("/", createParty);

// GET /api/v1/parties/:id
router.get("/:id", getPartyById);

// PATCH /api/v1/parties/:id
router.patch("/:id", updateParty);

// PUT /api/v1/parties/:id
router.put("/:id", updateParty);

// DELETE /api/v1/parties/:id
router.delete("/:id", deleteParty);

export default router;