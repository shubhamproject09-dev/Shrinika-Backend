
import { Router } from "express";
import authenticate from "../middleware/authenticate.js";

import {
    getConversations,
    getMessages,
    sendMessage,
    markRead,
} from "../controllers/chat.controller.js";

const router = Router();

router.use(authenticate);

// Admin: all supervisor conversations.
// Supervisor: only their own conversation.
router.get("/conversations", getConversations);

router.get(
    "/conversations/:conversationId/messages",
    getMessages
);

router.post("/messages", sendMessage);

router.post(
    "/conversations/:conversationId/read",
    markRead
);

export default router;
