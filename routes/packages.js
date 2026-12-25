
const express = require("express");
const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");
const verifyToken = require("../middleware/verifyToken");
const verifyManager = require("../middleware/verifyManager");
const verifyAdmin = require("../middleware/verifyAdmin");

const router = express.Router();

// Create a new package
router.post("/", verifyToken, verifyManager, async (req, res) => {
  try {
    const {
      name,
      description,
      category,
      image,
      pricePerPerson,
      minimumGuests,
      menu,
      additionalInfo,
    } = req.body;

    if (
      typeof name !== "string" ||
      !name.trim() ||
      typeof description !== "string" ||
      !description.trim() ||
      typeof category !== "string" ||
      !category.trim() ||
      typeof additionalInfo !== "string" ||
      !Number.isFinite(Number(pricePerPerson)) ||
      Number(pricePerPerson) <= 0 ||
      !Number.isInteger(Number(minimumGuests)) ||
      Number(minimumGuests) <= 0 ||
      !Array.isArray(menu) ||
      menu.length === 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide valid package information",
      });
    }

    const db = getDB();

    const newPackage = {
      name: name.trim(),
      description: description.trim(),
      category: category.trim(),
      image: image || "",
      pricePerPerson: Number(pricePerPerson),
      minimumGuests: Number(minimumGuests),
      menu,
      additionalInfo: additionalInfo.trim(),
      managerId: req.user.id,
      approvalStatus: "pending",
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await db.collection("packages").insertOne(newPackage);

    res.status(201).json({
      success: true,
      message: "Package submitted for admin approval",
      data: {
        _id: result.insertedId,
        ...newPackage,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to create package",
    });
  }
});

// Get manager's own packages
router.get("/my-packages", verifyToken, verifyManager, async (req, res) => {
  try {
    const db = getDB();

    const packages = await db
      .collection("packages")
      .find({ managerId: req.user.id })
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).json({
      success: true,
      count: packages.length,
      data: packages,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch your packages",
    });
  }
});

// Update manager's own package
router.patch("/:id", verifyToken, verifyManager, async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid package ID",
      });
    }

    const {
      name,
      description,
      category,
      image,
      pricePerPerson,
      minimumGuests,
      menu,
      additionalInfo,
    } = req.body;

    if (
      typeof name !== "string" ||
      !name.trim() ||
      typeof description !== "string" ||
      !description.trim() ||
      typeof category !== "string" ||
      !category.trim() ||
      typeof additionalInfo !== "string" ||
      !Number.isFinite(Number(pricePerPerson)) ||
      Number(pricePerPerson) <= 0 ||
      !Number.isInteger(Number(minimumGuests)) ||
      Number(minimumGuests) <= 0 ||
      !Array.isArray(menu) ||
      menu.length === 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide valid package information",
      });
    }

    const db = getDB();

    const result = await db.collection("packages").updateOne(
      {
        _id: new ObjectId(id),
        managerId: req.user.id,
      },
      {
        $set: {
          name: name.trim(),
          description: description.trim(),
          category: category.trim(),
          image: image || "",
          pricePerPerson: Number(pricePerPerson),
          minimumGuests: Number(minimumGuests),
          menu,
          additionalInfo: additionalInfo.trim(),
          approvalStatus: "pending",
          updatedAt: new Date(),
        },
      },
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Package not found or you do not own this package",
      });
    }

    res.status(200).json({
      success: true,
      message: "Package updated and submitted for admin approval",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to update package",
    });
  }
});

// Delete manager's own package
router.delete("/:id", verifyToken, verifyManager, async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid package ID",
      });
    }

    const db = getDB();

    // Protect packages associated with existing bookings
    const existingBooking = await db.collection("bookings").findOne({
      packageId: new ObjectId(id),
    });

    if (existingBooking) {
      return res.status(409).json({
        success: false,
        message:
          "This package cannot be deleted because it has existing bookings.",
      });
    }

    const result = await db.collection("packages").deleteOne({
      _id: new ObjectId(id),
      managerId: req.user.id,
    });

    if (result.deletedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Package not found or you do not own this package",
      });
    }

    res.status(200).json({
      success: true,
      message: "Package deleted successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to delete package",
    });
  }
});

// Get featured packages
router.get("/featured", async (req, res) => {
  try {
    const db = getDB();

    const packages = await db
      .collection("packages")
      .find({
        isActive: { $ne: false },
        approvalStatus: "approved",
      })
      .sort({ createdAt: -1 })
      .limit(6)
      .toArray();

    res.status(200).json({
      success: true,
      count: packages.length,
      data: packages,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch featured packages",
    });
  }
});

// Get all packages with search, filter, sort and pagination
router.get("/", async (req, res) => {
  try {
    const db = getDB();

    const {
      search,
      category,
      minPrice,
      maxPrice,
      sort,
      page = 1,
      limit = 9,
    } = req.query;

    const filter = {
      isActive: { $ne: false },
      approvalStatus: "approved",
    };

    // Search by package name
    if (search && search.trim()) {
      filter.name = {
        $regex: search.trim(),
        $options: "i",
      };
    }

    // Filter by category (case-insensitive)
    if (category && category.trim()) {
      const escapedCategory = category
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

      filter.category = {
        $regex: `^${escapedCategory}$`,
        $options: "i",
      };
    }

    // Filter by minimum and maximum price
    if (minPrice !== undefined && minPrice !== "") {
      const minimum = Number(minPrice);

      if (!Number.isFinite(minimum) || minimum < 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid minimum price",
        });
      }

      filter.pricePerPerson = {
        ...filter.pricePerPerson,
        $gte: minimum,
      };
    }

    if (maxPrice !== undefined && maxPrice !== "") {
      const maximum = Number(maxPrice);

      if (!Number.isFinite(maximum) || maximum < 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid maximum price",
        });
      }

      filter.pricePerPerson = {
        ...filter.pricePerPerson,
        $lte: maximum,
      };
    }

    if (
      filter.pricePerPerson?.$gte !== undefined &&
      filter.pricePerPerson?.$lte !== undefined &&
      filter.pricePerPerson.$gte > filter.pricePerPerson.$lte
    ) {
      return res.status(400).json({
        success: false,
        message: "Minimum price cannot exceed maximum price",
      });
    }

    const currentPage = Math.max(1, Number(page));
    const pageLimit = Math.min(50, Math.max(1, Number(limit)));
    const skip = (currentPage - 1) * pageLimit;

    let sortOption = { createdAt: -1 };

    if (sort === "low-high") {
      sortOption = { pricePerPerson: 1 };
    } else if (sort === "high-low") {
      sortOption = { pricePerPerson: -1 };
    }

    const collection = db.collection("packages");

    const [packages, total] = await Promise.all([
      collection
        .find(filter)
        .sort(sortOption)
        .skip(skip)
        .limit(pageLimit)
        .toArray(),
      collection.countDocuments(filter),
    ]);

    res.status(200).json({
      success: true,
      count: packages.length,
      total,
      currentPage,
      totalPages: Math.ceil(total / pageLimit),
      data: packages,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch packages",
    });
  }
});

// Get all packages for admin
router.get("/admin/all", verifyToken, verifyAdmin, async (req, res) => {
  try {
    const db = getDB();

    const packages = await db
      .collection("packages")
      .find()
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).json({
      success: true,
      count: packages.length,
      data: packages,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch all packages",
    });
  }
});


// Update package information by admin
router.patch("/admin/:id", verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const {
      name,
      description,
      category,
      image,
      pricePerPerson,
      minimumGuests,
      menu,
      additionalInfo,
    } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid package ID",
      });
    }

    if (
      typeof name !== "string" ||
      !name.trim() ||
      typeof description !== "string" ||
      !description.trim() ||
      typeof category !== "string" ||
      !category.trim() ||
      typeof additionalInfo !== "string" ||
      !Number.isFinite(Number(pricePerPerson)) ||
      Number(pricePerPerson) <= 0 ||
      !Number.isInteger(Number(minimumGuests)) ||
      Number(minimumGuests) <= 0 ||
      typeof image !== "string" ||
      !Array.isArray(menu) ||
      menu.length === 0 ||
      menu.some(
        (item) =>
          !item ||
          typeof item.name !== "string" ||
          !item.name.trim() ||
          typeof item.description !== "string" ||
          !item.description.trim() ||
          typeof item.category !== "string" ||
          !item.category.trim() ||
          (item.image !== undefined && typeof item.image !== "string")
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide valid package information",
      });
    }

    const updatedMenu = menu.map((item) => ({
      name: item.name.trim(),
      description: item.description.trim(),
      category: item.category.trim(),
      image: (item.image || "").trim(),
    }));

    const db = getDB();

    const result = await db.collection("packages").updateOne(
      { _id: new ObjectId(id) },
      {
        $set: {
          name: name.trim(),
          description: description.trim(),
          category: category.trim(),
          image: image.trim(),
          pricePerPerson: Number(pricePerPerson),
          minimumGuests: Number(minimumGuests),
          menu: updatedMenu,
          additionalInfo: additionalInfo.trim(),
          updatedAt: new Date(),
        },
      }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Package not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Package updated successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to update package",
    });
  }
});

// Update package visibility by admin
router.patch(
  "/admin/:id/visibility",
  verifyToken,
  verifyAdmin,
  async (req, res) => {
    try {
      const { id } = req.params;
      const { isActive } = req.body;

      if (!ObjectId.isValid(id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid package ID",
        });
      }

      if (typeof isActive !== "boolean") {
        return res.status(400).json({
          success: false,
          message: "Visibility must be true or false",
        });
      }

      const db = getDB();

      const result = await db.collection("packages").updateOne(
        { _id: new ObjectId(id) },
        {
          $set: {
            isActive,
            updatedAt: new Date(),
          },
        }
      );

      if (result.matchedCount === 0) {
        return res.status(404).json({
          success: false,
          message: "Package not found",
        });
      }

      res.status(200).json({
        success: true,
        message: `Package ${isActive ? "activated" : "deactivated"} successfully`,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: "Failed to update package visibility",
      });
    }
  }
);

// Delete package by admin
router.delete("/admin/:id", verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid package ID",
      });
    }

    const db = getDB();

    const existingBooking = await db.collection("bookings").findOne({
      packageId: new ObjectId(id),
    });

    if (existingBooking) {
      return res.status(409).json({
        success: false,
        message:
          "This package cannot be deleted because it has existing bookings.",
      });
    }

    const result = await db.collection("packages").deleteOne({
      _id: new ObjectId(id),
    });

    if (result.deletedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Package not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Package deleted successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to delete package",
    });
  }
});

// Approve or reject a package
router.patch(
  "/admin/:id/approval",
  verifyToken,
  verifyAdmin,
  async (req, res) => {
    try {
      const { id } = req.params;
      const { approvalStatus } = req.body;

      if (!ObjectId.isValid(id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid package ID",
        });
      }

      if (!["approved", "rejected"].includes(approvalStatus)) {
        return res.status(400).json({
          success: false,
          message: "Approval status must be approved or rejected",
        });
      }

      const db = getDB();

      const result = await db.collection("packages").updateOne(
        { _id: new ObjectId(id) },
        {
          $set: {
            approvalStatus,
            updatedAt: new Date(),
          },
        },
      );

      if (result.matchedCount === 0) {
        return res.status(404).json({
          success: false,
          message: "Package not found",
        });
      }

      res.status(200).json({
        success: true,
        message: `Package ${approvalStatus} successfully`,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: "Failed to update package approval",
      });
    }
  },
);

// Get package details by ID, including manager information
router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid package ID",
      });
    }

    const db = getDB();

    const packageData = await db.collection("packages").findOne({
      _id: new ObjectId(id),
      isActive: { $ne: false },
      approvalStatus: "approved",
    });

    if (!packageData) {
      return res.status(404).json({
        success: false,
        message: "Package not found",
      });
    }

    let manager = null;

    if (
      packageData.managerId &&
      ObjectId.isValid(packageData.managerId)
    ) {
      const managerData = await db.collection("user").findOne(
        { _id: new ObjectId(packageData.managerId) },
        {
          projection: {
            name: 1,
            email: 1,
            phone: 1,
            image: 1,
            businessName: 1,
            businessDescription: 1,
            businessPhone: 1,
            businessAddress: 1,
            businessImage: 1,
          },
        }
      );

      if (managerData) {
        manager = {
          name: managerData.name || "",
          email: managerData.email || "",
          phone: managerData.phone || "",
          image: managerData.image || "",
          businessName: managerData.businessName || "",
          businessDescription: managerData.businessDescription || "",
          businessPhone: managerData.businessPhone || "",
          businessAddress: managerData.businessAddress || "",
          businessImage: managerData.businessImage || "",
        };
      }
    }

    res.status(200).json({
      success: true,
      data: {
        ...packageData,
        manager,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch package details",
    });
  }
});

module.exports = router;
