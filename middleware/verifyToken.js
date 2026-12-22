
const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");

let JWKS;

const verifyToken = async (req, res, next) => {
  try {
    const { createRemoteJWKSet, jwtVerify } = await import("jose");

    if (!JWKS) {
      JWKS = createRemoteJWKSet(
        new URL(`${process.env.BETTER_AUTH_URL}/api/auth/jwks`)
      );
    }

    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized access. Token is required.",
      });
    }

    const token = authHeader.split(" ")[1];
    const { payload } = await jwtVerify(token, JWKS);

    if (!payload.id || !/^[a-f\d]{24}$/i.test(payload.id)) {
      return res.status(401).json({
        success: false,
        message: "Invalid user information in token.",
      });
    }

    const db = getDB();

    const user = await db.collection("user").findOne({
      _id: new ObjectId(payload.id),
    });

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "User account not found.",
      });
    }

    if (user.isActive === false) {
      return res.status(403).json({
        success: false,
        message: "Your account has been deactivated.",
      });
    }

    req.user = {
      id: user._id.toString(),
      email: user.email,
      role: user.role,
    };

    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired token.",
    });
  }
};

module.exports = verifyToken;
