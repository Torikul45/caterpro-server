
const express = require("express");
const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");
const verifyToken = require("../middleware/verifyToken");
const verifyAdmin = require("../middleware/verifyAdmin");

const router = express.Router();

// Get all users
router.get("/", verifyToken, verifyAdmin, async (req, res) => {
  try {
    const db = getDB();

    const users = await db
      .collection("user")
      .find(
        {},
        {
          projection: {
            name: 1,
            email: 1,
            role: 1,
            phone: 1,
            image: 1,
            businessName: 1,
            businessDescription: 1,
            businessPhone: 1,
            businessAddress: 1,
            businessImage: 1,
            isActive: 1,
            createdAt: 1,
          },
        },
      )
      .sort({ createdAt: -1 })
      .toArray();

    const formattedUsers = users.map((user) => ({
      ...user,
      isActive: user.isActive !== false,
    }));

    res.status(200).json({
      success: true,
      count: formattedUsers.length,
      data: formattedUsers,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch users",
    });
  }
});

// Update user role
router.patch("/:id/role", verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { role } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    if (!["customer", "manager", "admin"].includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Role must be customer, manager, or admin",
      });
    }

    // Prevent an admin from changing their own role
    if (req.user.id === id) {
      return res.status(403).json({
        success: false,
        message: "You cannot change your own role",
      });
    }

    const db = getDB();

    const targetUser = await db.collection("user").findOne({
      _id: new ObjectId(id),
    });

    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Existing admin accounts cannot be modified through this route
    if (targetUser.role === "admin") {
      return res.status(403).json({
        success: false,
        message: "Admin role cannot be changed",
      });
    }

    // Only customers can be promoted to admin
    if (role === "admin" && targetUser.role !== "customer") {
      return res.status(403).json({
        success: false,
        message: "Only customers can be promoted to admin",
      });
    }

    const result = await db.collection("user").updateOne(
      {
        _id: new ObjectId(id),
        role: { $in: ["customer", "manager"] },
      },
      {
        $set: {
          role,
          updatedAt: new Date(),
        },
      },
    );

    if (result.matchedCount === 0) {
      return res.status(403).json({
        success: false,
        message: "User role could not be updated",
      });
    }

    res.status(200).json({
      success: true,
      message: `User role updated to ${role}`,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to update user role",
    });
  }
});

// Activate or deactivate a user
router.patch("/:id/status", verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    if (typeof isActive !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "isActive must be true or false",
      });
    }

    const db = getDB();

    const targetUser = await db.collection("user").findOne(
      { _id: new ObjectId(id) },
      { projection: { role: 1 } },
    );

    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    if (targetUser.role === "admin" && isActive === false) {
      return res.status(403).json({
        success: false,
        message: "Admin account cannot be deactivated",
      });
    }

    const result = await db.collection("user").updateOne(
      {
        _id: new ObjectId(id),
        ...(isActive === false ? { role: { $ne: "admin" } } : {}),
      },
      {
        $set: {
          isActive,
          updatedAt: new Date(),
        },
      },
    );

    if (result.matchedCount === 0) {
      return res.status(403).json({
        success: false,
        message: "Admin account cannot be deactivated",
      });
    }

    res.status(200).json({
      success: true,
      message: `User ${isActive ? "activated" : "deactivated"} successfully`,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to update user status",
    });
  }
});

module.exports = router;
