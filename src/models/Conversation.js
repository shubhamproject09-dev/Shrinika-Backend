
import mongoose from "mongoose";

const conversationSchema = new mongoose.Schema(
    {
        supervisorId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true,
            index: true,
        },

        lastMessage: {
            text: { type: String, default: "" },
            senderId: {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
                default: null,
            },
            sentAt: { type: Date, default: null },
        },
    },
    { timestamps: true, versionKey: false }
);

const Conversation = mongoose.model(
    "Conversation",
    conversationSchema
);

export default Conversation;
