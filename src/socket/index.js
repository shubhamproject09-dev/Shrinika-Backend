
import mongoose from "mongoose";
import User from "../models/User.js";
import Conversation from "../models/Conversation.js";
import { verifyAccessToken } from "../utils/tokens.js";

import {
    canAccessConversation,
    createChatMessage,
    markMessagesRead,
    publishChatMessage,
    publishReadReceipt,
} from "../services/chat.service.js";

const initializeSocket = (io) => {
    io.use(async (socket, next) => {
        try {
            const token = socket.handshake.auth?.token;

            if (typeof token !== "string" || !token.trim()) {
                return next(new Error("Authentication required"));
            }

            const decoded = verifyAccessToken(token.trim());

            if (
                decoded.tokenType !== "access" ||
                !decoded.sub
            ) {
                return next(new Error("Invalid access token"));
            }

            const user = await User.findById(decoded.sub).select(
                "_id name role isActive"
            );

            if (!user || !user.isActive) {
                return next(
                    new Error("User account is unavailable")
                );
            }

            socket.data.user = {
                _id: user._id,
                name: user.name,
                role: user.role,
            };

            next();
        } catch {
            next(new Error("Invalid or expired access token"));
        }
    });

    io.on("connection", (socket) => {
        const user = socket.data.user;
        const userId = user._id.toString();

        socket.join(`user:${userId}`);

        if (user.role === "admin") {
            socket.join("role:admin");
        }

        console.log(
            `Chat socket connected: ${user.name} (${user.role})`
        );

        socket.on("chat:send", async (payload, acknowledge) => {
            const ack =
                typeof acknowledge === "function"
                    ? acknowledge
                    : () => { };

            try {
                const { conversation, message } =
                    await createChatMessage({
                        user,
                        conversationId: payload?.conversationId,
                        text: payload?.text,
                    });

                publishChatMessage(io, conversation, message);

                ack({
                    success: true,
                    message: message.toObject(),
                });
            } catch (error) {
                ack({
                    success: false,
                    message:
                        error.message ===
                            "Conversation not found or access denied"
                            ? "Conversation not found"
                            : error.message,
                });
            }
        });

        socket.on("chat:read", async (payload, acknowledge) => {
            const ack =
                typeof acknowledge === "function"
                    ? acknowledge
                    : () => { };

            try {
                const conversationId = payload?.conversationId;

                if (!mongoose.isValidObjectId(conversationId)) {
                    return ack({
                        success: false,
                        message: "Invalid conversation ID",
                    });
                }

                const conversation = await Conversation.findById(
                    conversationId
                );

                if (!canAccessConversation(conversation, user)) {
                    return ack({
                        success: false,
                        message: "Conversation not found",
                    });
                }

                const modifiedCount = await markMessagesRead({
                    conversation,
                    user,
                });

                publishReadReceipt(io, conversation, user);

                ack({
                    success: true,
                    modifiedCount,
                });
            } catch {
                ack({
                    success: false,
                    message: "Unable to mark messages as read",
                });
            }
        });

        socket.on("disconnect", (reason) => {
            console.log(
                `Chat socket disconnected: ${userId} (${reason})`
            );
        });
    });

    return io;
};

export default initializeSocket;
