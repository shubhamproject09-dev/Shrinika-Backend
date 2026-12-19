import asyncHandler from "express-async-handler";
import User from "../models/User.js";
import RefreshToken from "../models/RefreshToken.js";

import {
    generateAccessToken,
    createRefreshToken,
    rotateRefreshToken,
    revokeRefreshToken,
} from "../utils/tokens.js";

// =====================================================
// COOKIE CONFIGURATION
// =====================================================

const getRefreshCookieOptions = () => ({
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/v1/auth",
    maxAge: 7 * 24 * 60 * 60 * 1000,
});

const clearRefreshCookie = (res) => {
    res.clearCookie("shrinika_refresh", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/api/v1/auth",
    });
};

// =====================================================
// HELPER: SEND TOKENS
// =====================================================

const sendAuthenticatedResponse = async (res, user, statusCode = 200) => {
    const accessToken = generateAccessToken(user);
    const refreshToken = await createRefreshToken(user);

    res.cookie("shrinika_refresh", refreshToken, getRefreshCookieOptions());

    return res.status(statusCode).json({
        success: true,
        message: "Authentication successful",
        accessToken,
        tokenType: "Bearer",
        expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || "15m",
        user: user.toSafeObject(),
    });
};

// =====================================================
// POST /api/v1/auth/login
// Admin and Supervisor login
// =====================================================

export const login = asyncHandler(async (req, res) => {
    const { email, password } = req.body;

    if (
        typeof email !== "string" ||
        typeof password !== "string" ||
        !email.trim() ||
        !password
    ) {
        return res.status(400).json({
            success: false,
            message: "Email and password are required",
        });
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Password select:false hai, isliye explicitly select karna zaroori hai.
    const user = await User.findOne({ email: normalizedEmail }).select("+password");

    if (!user || !(await user.comparePassword(password))) {
        return res.status(401).json({
            success: false,
            message: "Invalid email or password",
        });
    }

    if (!user.isActive) {
        return res.status(403).json({
            success: false,
            message: "Your account is inactive. Contact the administrator.",
        });
    }

    user.lastLoginAt = new Date();
    await user.save();

    return sendAuthenticatedResponse(res, user);
});

// =====================================================
// POST /api/v1/auth/refresh
// Rotate refresh token and issue a new access token
// =====================================================

export const refresh = asyncHandler(async (req, res) => {
    const refreshToken =
        req.cookies?.shrinika_refresh ||
        req.body?.refreshToken;

    if (!refreshToken) {
        return res.status(401).json({
            success: false,
            message: "Refresh token is required",
        });
    }

    try {
        const result = await rotateRefreshToken(refreshToken);

        res.cookie(
            "shrinika_refresh",
            result.refreshToken,
            getRefreshCookieOptions()
        );

        return res.status(200).json({
            success: true,
            message: "Token refreshed successfully",
            accessToken: result.accessToken,
            tokenType: "Bearer",
            expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || "15m",
            user: result.user.toSafeObject(),
        });
    } catch (error) {
        clearRefreshCookie(res);

        return res.status(401).json({
            success: false,
            message: "Refresh token is invalid, expired, or revoked. Please log in again.",
        });
    }
});

// =====================================================
// POST /api/v1/auth/logout
// Revoke the current refresh token
// =====================================================

export const logout = asyncHandler(async (req, res) => {
    const refreshToken =
        req.cookies?.shrinika_refresh ||
        req.body?.refreshToken;

    if (refreshToken) {
        try {
            await revokeRefreshToken(refreshToken);
        } catch {
            // Invalid or expired refresh token should not block logout.
        }
    }

    clearRefreshCookie(res);

    return res.status(200).json({
        success: true,
        message: "Logged out successfully",
    });
});

// =====================================================
// GET /api/v1/auth/me
// Return authenticated user's profile
// =====================================================

export const getMe = asyncHandler(async (req, res) => {
    return res.status(200).json({
        success: true,
        user: req.user.toSafeObject(),
    });
});

// =====================================================
// PATCH /api/v1/auth/change-password
// Change current user's password
// =====================================================

export const changePassword = asyncHandler(async (req, res) => {
    // Only admin can change their own password through this endpoint.
    if (req.user.role !== "admin") {
        return res.status(403).json({
            success: false,
            message: "Only admin can change password.",
        });
    }
    const { currentPassword, newPassword } = req.body;

    if (
        typeof currentPassword !== "string" ||
        typeof newPassword !== "string"
    ) {
        return res.status(400).json({
            success: false,
            message: "Current password and new password are required",
        });
    }

    if (newPassword.length < 10) {
        return res.status(400).json({
            success: false,
            message: "New password must contain at least 10 characters",
        });
    }

    if (newPassword.length > 128) {
        return res.status(400).json({
            success: false,
            message: "New password cannot exceed 128 characters",
        });
    }

    if (currentPassword === newPassword) {
        return res.status(400).json({
            success: false,
            message: "New password must differ from current password",
        });
    }

    const user = await User.findById(req.user._id).select("+password");

    if (!user || !(await user.comparePassword(currentPassword))) {
        return res.status(400).json({
            success: false,
            message: "Current password is incorrect",
        });
    }

    user.password = newPassword;
    user.passwordChangedAt = new Date();

    await user.save();

    // Revoke all refresh tokens so other sessions must log in again.
    await RefreshToken.updateMany(
        {
            user: user._id,
            revokedAt: null,
        },
        {
            $set: {
                revokedAt: new Date(),
            },
        }
    );

    clearRefreshCookie(res);

    return res.status(200).json({
        success: true,
        message: "Password changed successfully. Please log in again.",
    });
});