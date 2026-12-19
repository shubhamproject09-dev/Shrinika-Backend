import jwt from "jsonwebtoken";
import crypto from "crypto";
import User from "../models/User.js";
import RefreshToken from "../models/RefreshToken.js";

const ISSUER = "shrinika-api";
const AUDIENCE = "shrinika-client";

const getAccessSecret = () => {
    const secret = process.env.JWT_ACCESS_SECRET;

    if (!secret || secret.length < 32) {
        throw new Error(
            "JWT_ACCESS_SECRET must contain at least 32 characters"
        );
    }

    return secret;
};

const getRefreshSecret = () => {
    const secret = process.env.JWT_REFRESH_SECRET;

    if (!secret || secret.length < 32) {
        throw new Error(
            "JWT_REFRESH_SECRET must contain at least 32 characters"
        );
    }

    if (secret === process.env.JWT_ACCESS_SECRET) {
        throw new Error(
            "Access and refresh secrets must be different"
        );
    }

    return secret;
};

const parseDuration = (value) => {
    const match = /^(\d+)(m|h|d)$/.exec(value || "");

    if (!match) {
        throw new Error(
            "Token expiry must use a duration such as 15m, 1h, or 7d"
        );
    }

    const amount = Number(match[1]);
    const unit = match[2];

    const multiplier = {
        m: 60,
        h: 60 * 60,
        d: 24 * 60 * 60,
    }[unit];

    return amount * multiplier;
};

const getAccessExpiry = () =>
    process.env.JWT_ACCESS_EXPIRES_IN || "15m";

const getRefreshExpiry = () =>
    process.env.JWT_REFRESH_EXPIRES_IN || "7d";

export const generateAccessToken = (user) => {
    const secret = getAccessSecret();

    return jwt.sign(
        {
            sub: user._id.toString(),
            role: user.role,
            tokenType: "access",
        },
        secret,
        {
            expiresIn: getAccessExpiry(),
            issuer: ISSUER,
            audience: AUDIENCE,
            algorithm: "HS256",
        }
    );
};

export const createRefreshToken = async (user) => {
    const secret = getRefreshSecret();
    const jti = crypto.randomUUID();
    const expiresIn = getRefreshExpiry();
    const expiresInSeconds = parseDuration(expiresIn);

    const expiresAt = new Date(
        Date.now() + expiresInSeconds * 1000
    );

    const token = jwt.sign(
        {
            sub: user._id.toString(),
            jti,
            tokenType: "refresh",
        },
        secret,
        {
            expiresIn,
            issuer: ISSUER,
            audience: AUDIENCE,
            algorithm: "HS256",
        }
    );

    await RefreshToken.create({
        jti,
        user: user._id,
        expiresAt,
    });

    return token;
};

export const verifyAccessToken = (token) => {
    return jwt.verify(token, getAccessSecret(), {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ["HS256"],
    });
};

export const verifyRefreshToken = (token) => {
    return jwt.verify(token, getRefreshSecret(), {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ["HS256"],
    });
};

export const rotateRefreshToken = async (token) => {
    const decoded = verifyRefreshToken(token);

    if (
        !decoded ||
        decoded.tokenType !== "refresh" ||
        !decoded.sub ||
        !decoded.jti
    ) {
        throw new Error("Invalid refresh token");
    }

    // Atomic update: same token cannot be used twice successfully.
    const oldToken = await RefreshToken.findOneAndUpdate(
        {
            jti: decoded.jti,
            user: decoded.sub,
            revokedAt: null,
            expiresAt: { $gt: new Date() },
        },
        {
            $set: {
                revokedAt: new Date(),
            },
        },
        {
            new: true,
        }
    );

    if (!oldToken) {
        throw new Error("Refresh token is expired, revoked, or already used");
    }

    const user = await User.findById(decoded.sub);

    if (!user || !user.isActive) {
        throw new Error("User account is unavailable");
    }

    const accessToken = generateAccessToken(user);
    const refreshToken = await createRefreshToken(user);

    return {
        user,
        accessToken,
        refreshToken,
    };
};

export const revokeRefreshToken = async (token) => {
    const decoded = verifyRefreshToken(token);

    if (
        decoded.tokenType !== "refresh" ||
        !decoded.sub ||
        !decoded.jti
    ) {
        throw new Error("Invalid refresh token");
    }

    await RefreshToken.updateOne(
        {
            jti: decoded.jti,
            user: decoded.sub,
            revokedAt: null,
        },
        {
            $set: {
                revokedAt: new Date(),
            },
        }
    );
};