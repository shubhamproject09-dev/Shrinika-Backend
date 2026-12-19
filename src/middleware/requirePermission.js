
const requirePermission = (moduleName, action = "view") => {
    const validActions = ["view", "create", "update", "delete"];

    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({
                success: false,
                message: "Authentication required",
            });
        }

        if (!validActions.includes(action)) {
            return res.status(500).json({
                success: false,
                message: "Invalid server permission configuration",
            });
        }

        // Admin bypass is based on the authenticated DB user.
        if (req.user.role === "admin") {
            return next();
        }

        const permission = req.user.permissions?.[moduleName];

        if (!permission || permission[action] !== true) {
            return res.status(403).json({
                success: false,
                message: "You do not have permission for this action",
                module: moduleName,
                action,
            });
        }

        next();
    };
};

export default requirePermission;
