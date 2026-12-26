
import mongoose from "mongoose";

const readReceiptSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        readAt: {
            type: Date,
            default: Date.now,
        },
    },
    { _id: false }
);

const messageSchema = new mongoose.Schema(
    {
        conversationId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Conversation",
            required: true,
            index: true,
        },

        senderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        senderRole: {
            type: String,
            enum: ["admin", "supervisor"],
            required: true,
        },

        text: {
            type: String,
            required: true,
            trim: true,
            maxlength: 5000,
        },

        readBy: {
            type: [readReceiptSchema],
            default: [],
        },
    },
    { timestamps: true, versionKey: false }
);

messageSchema.index({
    conversationId: 1,
    createdAt: -1,
});

const Message = mongoose.model("Message", messageSchema);

export default Message;
