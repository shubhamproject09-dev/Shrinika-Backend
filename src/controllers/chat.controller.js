
import mongoose from "mongoose";
import User from "../models/User.js";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";

import {
    getOrCreateConversation,
    canAccessConversation,
    createChatMessage,
    markMessagesRead,
    publishChatMessage,
    publishReadReceipt,
} from "../services/chat.service.js";

const serializeUser = (user) => ({
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    profileImage: user.profileImage,
    assignedStation: user.assignedStation,
    isActive: user.isActive,
});

const unreadCountFor = async (conversation, user) => {
    const filter = {
        conversationId: conversation._id,
        senderId: { $ne: user._id },
        "readBy.userId": { $ne: user._id },
    };

    return Message.countDocuments(filter);
};

export const getConversations = async (req, res, next) => {
    try {
        let supervisors;

        if (req.user.role === "admin") {
            supervisors = await User.find({
                role: "supervisor",
            })
                .select(
                    "_id name email profileImage assignedStation isActive"
                )
                .sort({ name: 1 })
                .lean();
        } else {
            supervisors = [
                {
                    _id: req.user._id,
                    name: req.user.name,
                    email: req.user.email,
                    profileImage: req.user.profileImage,
                    assignedStation: req.user.assignedStation,
                    isActive: req.user.isActive,
                },
            ];
        }

        const conversations = await Promise.all(
            supervisors.map(async (supervisor) => {
                const conversation = await getOrCreateConversation(
                    supervisor._id
                );

                const unreadCount = await unreadCountFor(
                    conversation,
                    req.user
                );

                return {
                    id: conversation._id.toString(),
                    supervisor: serializeUser(supervisor),
                    lastMessage: conversation.lastMessage,
                    unreadCount,
                    updatedAt: conversation.updatedAt,
                };
            })
        );

        return res.json({
            success: true,
            conversations,
        });
    } catch (error) {
        next(error);
    }
};

export const getMessages = async (req, res, next) => {
    try {
        const { conversationId } = req.params;

        if (!mongoose.isValidObjectId(conversationId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid conversation ID",
            });
        }

        const conversation = await Conversation.findById(
            conversationId
        );

        if (!canAccessConversation(conversation, req.user)) {
            return res.status(404).json({
                success: false,
                message: "Conversation not found",
            });
        }

        const parsedLimit = Number.parseInt(req.query.limit, 10);
        const limit = Number.isFinite(parsedLimit)
            ? Math.min(Math.max(parsedLimit, 1), 100)
            : 50;

        const before = req.query.before
            ? new Date(req.query.before)
            : null;

        if (before && Number.isNaN(before.getTime())) {
            return res.status(400).json({
                success: false,
                message: "Invalid pagination cursor",
            });
        }

        const filter = {
            conversationId: conversation._id,
        };

        if (before) {
            filter.createdAt = { $lt: before };
        }

        const docs = await Message.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .limit(limit)
            .lean();

        return res.json({
            success: true,
            messages: docs.reverse(),
            hasMore: docs.length === limit,
        });
    } catch (error) {
        next(error);
    }
};

export const sendMessage = async (req, res, next) => {
    try {
        const { conversationId, text } = req.body;

        const { conversation, message } =
            await createChatMessage({
                user: req.user,
                conversationId,
                text,
            });

        publishChatMessage(
            req.app.get("io"),
            conversation,
            message
        );

        return res.status(201).json({
            success: true,
            message: message.toObject(),
        });
    } catch (error) {
        if (
            error.message === "Invalid conversation ID" ||
            error.message === "Message cannot be empty" ||
            error.message ===
            "Message cannot exceed 5000 characters"
        ) {
            return res.status(400).json({
                success: false,
                message: error.message,
            });
        }

        if (
            error.message ===
            "Conversation not found or access denied"
        ) {
            return res.status(404).json({
                success: false,
                message: "Conversation not found",
            });
        }

        next(error);
    }
};

export const markRead = async (req, res, next) => {
    try {
        const { conversationId } = req.params;

        if (!mongoose.isValidObjectId(conversationId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid conversation ID",
            });
        }

        const conversation = await Conversation.findById(
            conversationId
        );

        if (!canAccessConversation(conversation, req.user)) {
            return res.status(404).json({
                success: false,
                message: "Conversation not found",
            });
        }

        const modifiedCount = await markMessagesRead({
            conversation,
            user: req.user,
        });

        publishReadReceipt(
            req.app.get("io"),
            conversation,
            req.user
        );

        return res.json({
            success: true,
            modifiedCount,
        });
    } catch (error) {
        next(error);
    }
};
