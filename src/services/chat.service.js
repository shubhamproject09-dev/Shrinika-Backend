
import mongoose from "mongoose";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";

export const getOrCreateConversation = async (supervisorId) => {
    return Conversation.findOneAndUpdate(
        { supervisorId },
        {
            $setOnInsert: { supervisorId },
        },
        {
            new: true,
            upsert: true,
            setDefaultsOnInsert: true,
        }
    );
};

export const canAccessConversation = (conversation, user) => {
    if (!conversation || !user?._id || !user?.role) {
        return false;
    }

    if (user.role === "admin") {
        return true;
    }

    return (
        user.role === "supervisor" &&
        conversation.supervisorId.toString() ===
        user._id.toString()
    );
};

export const createChatMessage = async ({
    user,
    conversationId,
    text,
}) => {
    if (!mongoose.isValidObjectId(conversationId)) {
        throw new Error("Invalid conversation ID");
    }

    if (typeof text !== "string" || !text.trim()) {
        throw new Error("Message cannot be empty");
    }

    if (text.trim().length > 5000) {
        throw new Error("Message cannot exceed 5000 characters");
    }

    const conversation = await Conversation.findById(
        conversationId
    );

    if (!canAccessConversation(conversation, user)) {
        throw new Error("Conversation not found or access denied");
    }

    const message = await Message.create({
        conversationId: conversation._id,
        senderId: user._id,
        senderRole: user.role,
        text: text.trim(),
        readBy: [{ userId: user._id, readAt: new Date() }],
    });

    conversation.lastMessage = {
        text: message.text,
        senderId: user._id,
        sentAt: message.createdAt,
    };

    await conversation.save();

    return { conversation, message };
};

export const markMessagesRead = async ({
    conversation,
    user,
}) => {
    if (!canAccessConversation(conversation, user)) {
        throw new Error("Conversation not found or access denied");
    }

    const result = await Message.updateMany(
        {
            conversationId: conversation._id,
            senderId: { $ne: user._id },
            "readBy.userId": { $ne: user._id },
        },
        {
            $push: {
                readBy: {
                    userId: user._id,
                    readAt: new Date(),
                },
            },
        }
    );

    return result.modifiedCount;
};

export const publishChatMessage = (io, conversation, message) => {
    if (!io) return;

    const payload = message.toObject
        ? message.toObject()
        : message;

    const supervisorId = conversation.supervisorId.toString();

    // Admins can see messages from every supervisor.
    io.to("role:admin").emit("chat:message", payload);

    // A supervisor receives messages only for their own conversation.
    io.to(`user:${supervisorId}`).emit("chat:message", payload);

    // Refresh conversation previews and unread counts.
    io.to("role:admin").emit("chat:conversation-updated", {
        conversationId: conversation._id.toString(),
        supervisorId,
        lastMessage: conversation.lastMessage,
    });

    io.to(`user:${supervisorId}`).emit(
        "chat:conversation-updated",
        {
            conversationId: conversation._id.toString(),
            lastMessage: conversation.lastMessage,
        }
    );
};

export const publishReadReceipt = (
    io,
    conversation,
    user
) => {
    if (!io) return;

    const payload = {
        conversationId: conversation._id.toString(),
        readerId: user._id.toString(),
        readAt: new Date(),
    };

    io.to("role:admin").emit("chat:read", payload);

    io.to(`user:${conversation.supervisorId}`).emit(
        "chat:read",
        payload
    );
};
