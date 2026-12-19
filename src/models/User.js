
import mongoose from "mongoose";
import bcrypt from "bcryptjs";

const permissionSchema = new mongoose.Schema(
    {
        view: { type: Boolean, default: false },
        create: { type: Boolean, default: false },
        update: { type: Boolean, default: false },
        delete: { type: Boolean, default: false },
    },
    { _id: false }
);

const permissionsSchema = new mongoose.Schema(
    {
        dashboard: {
            type: permissionSchema,
            default: () => ({}),
        },
        booking: {
            type: permissionSchema,
            default: () => ({}),
        },
        party: {
            type: permissionSchema,
            default: () => ({}),
        },
        station: {
            type: permissionSchema,
            default: () => ({}),
        },
        summaryRecord: {
            type: permissionSchema,
            default: () => ({}),
        },
        ledger: {
            type: permissionSchema,
            default: () => ({}),
        },
        upload: {
            type: permissionSchema,
            default: () => ({}),
        },
        reports: {
            type: permissionSchema,
            default: () => ({}),
        },
        userManagement: {
            type: permissionSchema,
            default: () => ({}),
        },
    },
    { _id: false }
);

const profileImageSchema = new mongoose.Schema(
    {
        url: { type: String, default: "" },
        publicId: { type: String, default: "" },
    },
    { _id: false }
);

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, "Full name is required"],
            trim: true,
            minlength: 2,
            maxlength: 100,
        },

        email: {
            type: String,
            required: [true, "Email is required"],
            unique: true,
            lowercase: true,
            trim: true,
            maxlength: 254,
            index: true,
        },

        password: {
            type: String,
            required: [true, "Password is required"],
            minlength: 10,
            select: false,
        },

        role: {
            type: String,
            enum: ["admin", "supervisor"],
            default: "supervisor",
            required: true,
            immutable: true,
        },

        phone: {
            type: String,
            trim: true,
            default: "",
            maxlength: 20,
        },

        address: {
            type: String,
            trim: true,
            default: "",
            maxlength: 500,
        },

        assignedStation: {
            type: String,
            trim: true,
            default: "",
            maxlength: 100,
        },

        profileImage: {
            type: profileImageSchema,
            default: () => ({}),
        },

        permissions: {
            type: permissionsSchema,
            default: () => ({}),
        },

        isActive: {
            type: Boolean,
            default: true,
        },

        lastLoginAt: {
            type: Date,
            default: null,
        },

        passwordChangedAt: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: true,
        versionKey: false,
    }
);

userSchema.pre("save", async function () {
    if (!this.isModified("password")) return;

    this.password = await bcrypt.hash(this.password, 12);
});

userSchema.methods.comparePassword = async function (candidatePassword) {
    return bcrypt.compare(candidatePassword, this.password);
};

userSchema.methods.toSafeObject = function () {
    return {
        id: this._id.toString(),
        name: this.name,
        email: this.email,
        role: this.role,
        phone: this.phone,
        address: this.address,
        assignedStation: this.assignedStation,
        profileImage: this.profileImage,
        permissions:
            this.role === "admin"
                ? { all: true }
                : this.permissions,
        isActive: this.isActive,
        lastLoginAt: this.lastLoginAt,
        passwordChangedAt: this.passwordChangedAt,
        createdAt: this.createdAt,
        updatedAt: this.updatedAt,
    };
};

const User = mongoose.model("User", userSchema);

export default User;
