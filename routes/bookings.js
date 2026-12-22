const express = require("express");
const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");
const verifyToken = require("../middleware/verifyToken");
const verifyCustomer = require("../middleware/verifyCustomer");
const verifyManager = require("../middleware/verifyManager");
const verifyAdmin = require("../middleware/verifyAdmin");

const router = express.Router();

// Create a booking request
router.post("/", verifyToken, verifyCustomer, async (req, res) => {
  try {
    const {
      packageId,
      eventType,
      eventDate,
      location,
      guestCount,
      specialRequirements,
    } = req.body;

    if (
      !ObjectId.isValid(packageId) ||
      typeof eventType !== "string" ||
      !eventType.trim() ||
      typeof eventDate !== "string" ||
      !eventDate ||
      typeof location !== "string" ||
      !location.trim() ||
      !Number.isInteger(Number(guestCount)) ||
      Number(guestCount) <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide valid booking information",
      });
    }

    const parsedEventDate = new Date(eventDate);

    if (Number.isNaN(parsedEventDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid event date",
      });
    }

    const db = getDB();

    const selectedPackage = await db.collection("packages").findOne({
      _id: new ObjectId(packageId),
      approvalStatus: "approved",
      isActive: { $ne: false },
    });

    if (!selectedPackage) {
      return res.status(404).json({
        success: false,
        message: "Package not found or unavailable",
      });
    }

    if (Number(guestCount) < selectedPackage.minimumGuests) {
      return res.status(400).json({
        success: false,
        message: `Minimum guest count is ${selectedPackage.minimumGuests}`,
      });
    }

    const totalAmount = selectedPackage.pricePerPerson * Number(guestCount);

    const booking = {
      customerId: req.user.id,
      managerId: selectedPackage.managerId,
      packageId: new ObjectId(packageId),
      packageName: selectedPackage.name,
      eventType: eventType.trim(),
      eventDate: parsedEventDate,
      location: location.trim(),
      guestCount: Number(guestCount),
      specialRequirements: specialRequirements || "",
      pricePerPerson: selectedPackage.pricePerPerson,
      totalAmount,
      status: "Requested",
      paymentStatus: "Pending",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await db.collection("bookings").insertOne(booking);

    res.status(201).json({
      success: true,
      message: "Booking request submitted successfully",
      data: {
        _id: result.insertedId,
        ...booking,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to create booking",
    });
  }
});

// Get booking requests for manager
// Get booking requests for manager
router.get(
  "/manager/requests",
  verifyToken,
  verifyManager,
  async (req, res) => {
    try {
      const db = getDB();

      const bookings = await db
        .collection("bookings")
        .find({
          managerId: req.user.id,
          status: "Requested",
        })
        .sort({ createdAt: -1 })
        .toArray();

      const users = await db.collection("user").find({}).toArray();

      const userMap = new Map();

      users.forEach((user) => {
        if (user.id) userMap.set(String(user.id), user);
        if (user._id) userMap.set(String(user._id), user);
      });

      const packageIds = bookings
        .map((booking) => booking.packageId)
        .filter((id) => id instanceof ObjectId);

      const packages = await db
        .collection("packages")
        .find({ _id: { $in: packageIds } })
        .toArray();

      const packageMap = new Map(
        packages.map((item) => [String(item._id), item]),
      );

      const enrichedBookings = bookings.map((booking) => {
        const customer = userMap.get(String(booking.customerId));
        const selectedPackage = packageMap.get(String(booking.packageId));

        return {
          ...booking,
          customerName: customer?.name || "Unknown",
          customerEmail: customer?.email || "",
          packageDetails: selectedPackage
            ? {
                name: selectedPackage.name,
                description: selectedPackage.description,
                image: selectedPackage.image,
                category: selectedPackage.category,
                pricePerPerson: selectedPackage.pricePerPerson,
                minimumGuests: selectedPackage.minimumGuests,
                menu: selectedPackage.menu || [],
                additionalInfo: selectedPackage.additionalInfo || "",
              }
            : null,
        };
      });

      res.status(200).json({
        success: true,
        count: enrichedBookings.length,
        data: enrichedBookings,
      });
    } catch (error) {
      console.error("Manager Booking Requests Error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to fetch booking requests",
      });
    }
  },
);

// Accept or reject a booking request
router.patch("/:id/decision", verifyToken, verifyManager, async (req, res) => {
  try {
    const { id } = req.params;
    const { decision } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID",
      });
    }

    if (!["Confirmed", "Rejected"].includes(decision)) {
      return res.status(400).json({
        success: false,
        message: "Decision must be Confirmed or Rejected",
      });
    }

    const db = getDB();

    const result = await db.collection("bookings").updateOne(
      {
        _id: new ObjectId(id),
        managerId: req.user.id,
        status: "Requested",
      },
      {
        $set: {
          status: decision,
          updatedAt: new Date(),
        },
      },
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Booking request not found or already processed",
      });
    }

    res.status(200).json({
      success: true,
      message: `Booking ${decision.toLowerCase()} successfully`,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to process booking request",
    });
  }
});

// Get manager's confirmed and ongoing events
router.get("/manager/events", verifyToken, verifyManager, async (req, res) => {
  try {
    const db = getDB();

    const bookings = await db
      .collection("bookings")
      .find({
        managerId: req.user.id,
        status: {
          $in: ["Confirmed", "Preparation", "In Progress", "Completed"],
        },
      })
      .sort({ eventDate: 1 })
      .toArray();

    const users = await db.collection("user").find({}).toArray();

    const userMap = new Map();

    users.forEach((user) => {
      if (user.id) {
        userMap.set(String(user.id), user);
      }

      if (user._id) {
        userMap.set(String(user._id), user);
      }
    });

    const enrichedEvents = bookings.map((booking) => {
      const customer = userMap.get(String(booking.customerId));

      return {
        ...booking,
        customerName: customer?.name || "Unknown",
      };
    });

    res.status(200).json({
      success: true,
      count: enrichedEvents.length,
      data: enrichedEvents,
    });
  } catch (error) {
    console.error("Manager Events Error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch manager events",
    });
  }
});

// Update event progress
router.patch("/:id/status", verifyToken, verifyManager, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID",
      });
    }

    const allowedTransitions = {
      Confirmed: "Preparation",
      Preparation: "In Progress",
      "In Progress": "Completed",
    };

    const db = getDB();

    const booking = await db.collection("bookings").findOne({
      _id: new ObjectId(id),
      managerId: req.user.id,
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found",
      });
    }

    if (allowedTransitions[booking.status] !== status) {
      return res.status(400).json({
        success: false,
        message: "Invalid event status transition",
      });
    }

    await db.collection("bookings").updateOne(
      {
        _id: new ObjectId(id),
        managerId: req.user.id,
        status: booking.status,
      },
      {
        $set: {
          status,
          updatedAt: new Date(),
        },
      },
    );

    res.status(200).json({
      success: true,
      message: `Event status updated to ${status}`,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to update event status",
    });
  }
});

// Get customer's own bookings
router.get("/my-bookings", verifyToken, verifyCustomer, async (req, res) => {
  try {
    const db = getDB();

    const bookings = await db
      .collection("bookings")
      .find({ customerId: req.user.id })
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).json({
      success: true,
      count: bookings.length,
      data: bookings,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch your bookings",
    });
  }
});

// Cancel customer's pending booking
router.patch("/:id/cancel", verifyToken, verifyCustomer, async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID",
      });
    }

    const db = getDB();

    const result = await db.collection("bookings").updateOne(
      {
        _id: new ObjectId(id),
        customerId: req.user.id,
        status: "Requested",
      },
      {
        $set: {
          status: "Cancelled",
          updatedAt: new Date(),
        },
      },
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Pending booking not found or cannot be cancelled",
      });
    }

    res.status(200).json({
      success: true,
      message: "Booking cancelled successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to cancel booking",
    });
  }
});

// Get booking details by ID for customer
router.get("/:id", verifyToken, verifyCustomer, async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID",
      });
    }

    const db = getDB();

    const booking = await db.collection("bookings").findOne({
      _id: new ObjectId(id),
      customerId: req.user.id,
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found",
      });
    }

    const selectedPackage = await db.collection("packages").findOne({
      _id: booking.packageId,
    });

    res.status(200).json({
      success: true,
      data: {
        ...booking,
        packageDetails: selectedPackage
          ? {
              name: selectedPackage.name,
              description: selectedPackage.description,
              image: selectedPackage.image,
              menu: selectedPackage.menu,
              pricePerPerson: selectedPackage.pricePerPerson,
            }
          : null,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch booking details",
    });
  }
});

// Get customer dashboard statistics using MongoDB aggregation
router.get("/customer/stats", verifyToken, verifyCustomer, async (req, res) => {
  try {
    const db = getDB();

    const result = await db
      .collection("bookings")
      .aggregate([
        { $match: { customerId: req.user.id } },
        {
          $facet: {
            summary: [
              {
                $group: {
                  _id: null,
                  totalBookings: { $sum: 1 },
                  pendingRequests: {
                    $sum: {
                      $cond: [{ $eq: ["$status", "Requested"] }, 1, 0],
                    },
                  },
                  confirmedBookings: {
                    $sum: {
                      $cond: [{ $eq: ["$status", "Confirmed"] }, 1, 0],
                    },
                  },
                  completedEvents: {
                    $sum: {
                      $cond: [{ $eq: ["$status", "Completed"] }, 1, 0],
                    },
                  },
                  totalAmountPaid: {
                    $sum: {
                      $cond: [
                        { $eq: ["$paymentStatus", "Paid"] },
                        "$totalAmount",
                        0,
                      ],
                    },
                  },
                },
              },
            ],
            recentBookings: [{ $sort: { createdAt: -1 } }, { $limit: 5 }],
          },
        },
      ])
      .toArray();

    const data = result[0] || {};
    const summary = data.summary?.[0] || {};

    res.status(200).json({
      success: true,
      data: {
        totalBookings: summary.totalBookings || 0,
        pendingRequests: summary.pendingRequests || 0,
        confirmedBookings: summary.confirmedBookings || 0,
        completedEvents: summary.completedEvents || 0,
        totalAmountPaid: summary.totalAmountPaid || 0,
        recentBookings: data.recentBookings || [],
      },
    });
  } catch (error) {
    console.error("Customer Stats Error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch customer dashboard statistics",
    });
  }
});

// Get manager dashboard statistics using MongoDB aggregation
router.get("/manager/stats", verifyToken, verifyManager, async (req, res) => {
  try {
    const db = getDB();
    const managerId = req.user.id;

    const [
      totalPackages,
      pendingApproval,
      bookingStats,
      monthlyRevenue,
      popularPackages,
      revenueResult,
    ] = await Promise.all([
      db.collection("packages").countDocuments({ managerId }),

      db.collection("packages").countDocuments({
        managerId,
        approvalStatus: "pending",
      }),

      db
        .collection("bookings")
        .aggregate([
          { $match: { managerId } },
          {
            $facet: {
              summary: [
                {
                  $group: {
                    _id: null,
                    totalBookings: { $sum: 1 },
                    bookingRequests: {
                      $sum: {
                        $cond: [{ $eq: ["$status", "Requested"] }, 1, 0],
                      },
                    },
                    confirmedEvents: {
                      $sum: {
                        $cond: [{ $eq: ["$status", "Confirmed"] }, 1, 0],
                      },
                    },
                    completedEvents: {
                      $sum: {
                        $cond: [{ $eq: ["$status", "Completed"] }, 1, 0],
                      },
                    },
                    completedAwaitingPayment: {
                      $sum: {
                        $cond: [
                          {
                            $and: [
                              { $eq: ["$status", "Completed"] },
                              { $ne: ["$paymentStatus", "Paid"] },
                            ],
                          },
                          1,
                          0,
                        ],
                      },
                    },
                  },
                },
              ],
              statusDistribution: [
                {
                  $group: {
                    _id: "$status",
                    count: { $sum: 1 },
                  },
                },
                { $sort: { count: -1 } },
              ],
            },
          },
        ])
        .toArray(),

      db
        .collection("payments")
        .aggregate([
          {
            $match: {
              managerId,
              status: "Paid",
              updatedAt: { $type: "date" },
            },
          },
          {
            $group: {
              _id: {
                year: { $year: "$updatedAt" },
                month: { $month: "$updatedAt" },
              },
              revenue: { $sum: "$amount" },
            },
          },
          { $sort: { "_id.year": 1, "_id.month": 1 } },
          {
            $project: {
              _id: 0,
              year: "$_id.year",
              month: "$_id.month",
              revenue: 1,
            },
          },
        ])
        .toArray(),

      db
        .collection("bookings")
        .aggregate([
          { $match: { managerId } },
          {
            $group: {
              _id: {
                packageId: "$packageId",
                packageName: "$packageName",
              },
              totalBookings: { $sum: 1 },
            },
          },
          { $sort: { totalBookings: -1 } },
          { $limit: 5 },
          {
            $project: {
              _id: 0,
              packageId: "$_id.packageId",
              packageName: "$_id.packageName",
              totalBookings: 1,
            },
          },
        ])
        .toArray(),

      db
        .collection("bookings")
        .aggregate([
          {
            $match: {
              managerId,
              paymentStatus: "Paid",
            },
          },
          {
            $group: {
              _id: null,
              totalRevenue: { $sum: "$totalAmount" },
            },
          },
        ])
        .toArray(),
    ]);

    const summary = bookingStats[0]?.summary[0] || {};

    res.status(200).json({
      success: true,
      data: {
        totalPackages,
        pendingApproval,
        totalBookings: summary.totalBookings || 0,
        bookingRequests: summary.bookingRequests || 0,
        confirmedEvents: summary.confirmedEvents || 0,
        completedEvents: summary.completedEvents || 0,
        completedAwaitingPayment: summary.completedAwaitingPayment || 0,
        totalRevenue: revenueResult[0]?.totalRevenue || 0,
        statusDistribution: bookingStats[0]?.statusDistribution || [],
        monthlyRevenue,
        popularPackages,
      },
    });
  } catch (error) {
    console.error("Manager Stats Error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch manager dashboard statistics",
    });
  }
});

// Get a specific booking for manager
router.get("/manager/:id", verifyToken, verifyManager, async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID",
      });
    }

    const db = getDB();

    const booking = await db.collection("bookings").findOne({
      _id: new ObjectId(id),
      managerId: req.user.id,
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found",
      });
    }

    res.status(200).json({
      success: true,
      data: booking,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch booking details",
    });
  }
});

// Get manager payment history and completed bookings awaiting payment
router.get(
  "/manager/payments/history",
  verifyToken,
  verifyManager,
  async (req, res) => {
    try {
      const db = getDB();
      const managerId = req.user.id;

      const [paymentRecords, awaitingPayments] = await Promise.all([
        db
          .collection("payments")
          .find({ managerId })
          .sort({ createdAt: -1 })
          .toArray(),

        db
          .collection("bookings")
          .aggregate([
            {
              $match: {
                managerId,
                status: "Completed",
                paymentStatus: { $ne: "Paid" },
              },
            },
            { $sort: { updatedAt: -1 } },
            {
              $project: {
                customerId: 1,
                packageName: 1,
                eventDate: 1,
                guestCount: 1,
                pricePerPerson: 1,
                totalAmount: {
                  $multiply: ["$pricePerPerson", "$guestCount"],
                },
                status: 1,
                paymentStatus: 1,
                updatedAt: 1,
              },
            },
          ])
          .toArray(),
      ]);

      const users = await db.collection("user").find({}).toArray();

      const userMap = new Map();

      users.forEach((user) => {
        if (user.id) {
          userMap.set(String(user.id), user);
        }

        if (user._id) {
          userMap.set(String(user._id), user);
        }
      });

      const enrichedPayments = paymentRecords.map((payment) => {
        const customer = userMap.get(String(payment.customerId));

        return {
          ...payment,
          customerName: customer?.name || "Unknown",
          paymentDate: payment.updatedAt || payment.createdAt,
        };
      });

      const enrichedAwaitingPayments = awaitingPayments.map((booking) => {
        const customer = userMap.get(String(booking.customerId));

        return {
          ...booking,
          customerName: customer?.name || "Unknown",
          customerEmail: customer?.email || "",
        };
      });

      return res.status(200).json({
        success: true,
        count: enrichedPayments.length,
        data: enrichedPayments,
        awaitingPayments: enrichedAwaitingPayments,
        awaitingPaymentCount: enrichedAwaitingPayments.length,
        awaitingPaymentAmount: enrichedAwaitingPayments.reduce(
          (total, booking) => total + (Number(booking.totalAmount) || 0),
          0,
        ),
      });
    } catch (error) {
      console.error("Manager Payment History Error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to fetch payment history",
      });
    }
  },
);

// Get all bookings for admin with search and filters
router.get("/admin/all", verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { status, paymentStatus, search, managerId, eventDate } = req.query;

    const filter = {};

    if (status) {
      filter.status = status;
    }

    if (paymentStatus) {
      filter.paymentStatus = paymentStatus;
    }

    if (managerId) {
      filter.managerId = managerId;
    }

    if (eventDate) {
      const startDate = new Date(`${eventDate}T00:00:00.000Z`);
      const endDate = new Date(startDate);
      endDate.setUTCDate(endDate.getUTCDate() + 1);

      filter.eventDate = {
        $gte: startDate,
        $lt: endDate,
      };
    }

    const db = getDB();

    const bookings = await db
      .collection("bookings")
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();

    const users = await db.collection("user").find({}).toArray();

    const userMap = new Map();

    users.forEach((user) => {
      if (user.id) {
        userMap.set(String(user.id), user);
      }

      if (user._id) {
        userMap.set(String(user._id), user);
      }
    });

    let enrichedBookings = bookings.map((booking) => {
      const customer = userMap.get(String(booking.customerId));
      const manager = userMap.get(String(booking.managerId));

      return {
        ...booking,
        customerName: customer?.name || "Unknown",
        customerEmail: customer?.email || "",
        managerName: manager?.name || "Unknown",
        managerEmail: manager?.email || "",
      };
    });

    if (search) {
      const searchRegex = new RegExp(
        search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        "i",
      );

      enrichedBookings = enrichedBookings.filter(
        (booking) =>
          searchRegex.test(booking.customerName) ||
          searchRegex.test(booking.customerEmail) ||
          searchRegex.test(booking.managerName) ||
          searchRegex.test(booking.packageName) ||
          searchRegex.test(booking.eventType) ||
          searchRegex.test(booking.location),
      );
    }

    res.status(200).json({
      success: true,
      count: enrichedBookings.length,
      data: enrichedBookings,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch bookings",
    });
  }
});

// Get admin dashboard statistics using MongoDB aggregation
router.get("/admin/stats", verifyToken, verifyAdmin, async (req, res) => {
  try {
    const db = getDB();

    const [
      totalCustomers,
      totalManagers,
      totalPackages,
      bookingAnalytics,
      paymentAnalytics,
    ] = await Promise.all([
      db.collection("user").countDocuments({ role: "customer" }),

      db.collection("user").countDocuments({ role: "manager" }),

      db.collection("packages").countDocuments(),

      db
        .collection("bookings")
        .aggregate([
          {
            $facet: {
              summary: [
                {
                  $group: {
                    _id: null,
                    totalBookings: { $sum: 1 },
                    completedEvents: {
                      $sum: {
                        $cond: [{ $eq: ["$status", "Completed"] }, 1, 0],
                      },
                    },
                    completedAwaitingPayment: {
                      $sum: {
                        $cond: [
                          {
                            $and: [
                              { $eq: ["$status", "Completed"] },
                              { $ne: ["$paymentStatus", "Paid"] },
                            ],
                          },
                          1,
                          0,
                        ],
                      },
                    },
                  },
                },
              ],

              statusDistribution: [
                {
                  $group: {
                    _id: "$status",
                    count: { $sum: 1 },
                  },
                },
                { $sort: { count: -1 } },
              ],

              managerBookingCounts: [
                {
                  $match: {
                    managerId: { $exists: true, $ne: null },
                  },
                },
                {
                  $group: {
                    _id: "$managerId",
                    totalBookings: { $sum: 1 },
                  },
                },
                { $sort: { totalBookings: -1 } },
                {
                  $lookup: {
                    from: "user",
                    let: { managerId: "$_id" },
                    pipeline: [
                      {
                        $match: {
                          $expr: {
                            $or: [
                              { $eq: ["$id", "$$managerId"] },
                              {
                                $eq: [{ $toString: "$_id" }, "$$managerId"],
                              },
                            ],
                          },
                        },
                      },
                      {
                        $project: {
                          _id: 0,
                          name: 1,
                          email: 1,
                        },
                      },
                      { $limit: 1 },
                    ],
                    as: "manager",
                  },
                },
                {
                  $project: {
                    _id: 0,
                    managerId: "$_id",
                    managerName: {
                      $ifNull: [
                        { $arrayElemAt: ["$manager.name", 0] },
                        "Unknown",
                      ],
                    },
                    managerEmail: {
                      $ifNull: [{ $arrayElemAt: ["$manager.email", 0] }, ""],
                    },
                    totalBookings: 1,
                  },
                },
              ],

              popularPackages: [
                {
                  $group: {
                    _id: {
                      packageId: "$packageId",
                      packageName: "$packageName",
                    },
                    totalBookings: { $sum: 1 },
                  },
                },
                { $sort: { totalBookings: -1 } },
                { $limit: 5 },
                {
                  $project: {
                    _id: 0,
                    packageId: "$_id.packageId",
                    packageName: "$_id.packageName",
                    totalBookings: 1,
                  },
                },
              ],
            },
          },
        ])
        .toArray(),

      db
        .collection("payments")
        .aggregate([
          {
            $match: {
              status: "Paid",
              updatedAt: { $type: "date" },
            },
          },
          {
            $facet: {
              summary: [
                {
                  $group: {
                    _id: null,
                    totalRevenue: { $sum: "$amount" },
                  },
                },
              ],

              monthlyRevenue: [
                {
                  $group: {
                    _id: {
                      year: { $year: "$updatedAt" },
                      month: { $month: "$updatedAt" },
                    },
                    revenue: { $sum: "$amount" },
                  },
                },
                { $sort: { "_id.year": 1, "_id.month": 1 } },
                {
                  $project: {
                    _id: 0,
                    year: "$_id.year",
                    month: "$_id.month",
                    revenue: 1,
                  },
                },
              ],
            },
          },
        ])
        .toArray(),
    ]);

    const bookingData = bookingAnalytics[0] || {};
    const paymentData = paymentAnalytics[0] || {};

    const summary = bookingData.summary?.[0] || {};
    const revenueSummary = paymentData.summary?.[0] || {};

    res.status(200).json({
      success: true,
      data: {
        totalCustomers,
        totalManagers,
        totalPackages,
        totalBookings: summary.totalBookings || 0,
        completedEvents: summary.completedEvents || 0,
        completedAwaitingPayment: summary.completedAwaitingPayment || 0,
        totalRevenue: revenueSummary.totalRevenue || 0,
        statusDistribution: bookingData.statusDistribution || [],
        managerBookingCounts: bookingData.managerBookingCounts || [],
        popularPackages: bookingData.popularPackages || [],
        monthlyRevenue: paymentData.monthlyRevenue || [],
      },
    });
  } catch (error) {
    console.error("Admin Stats Error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch admin dashboard statistics",
    });
  }
});

// Get completed bookings awaiting payment for admin
router.get(
  "/admin/awaiting-payment",
  verifyToken,
  verifyAdmin,
  async (req, res) => {
    try {
      const db = getDB();

      const bookings = await db
        .collection("bookings")
        .find({
          status: "Completed",
          paymentStatus: { $ne: "Paid" },
        })
        .sort({ updatedAt: -1 })
        .toArray();

      res.status(200).json({
        success: true,
        count: bookings.length,
        data: bookings,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: "Failed to fetch bookings awaiting payment",
      });
    }
  },
);

// Get all payment transactions for admin
router.get(
  "/admin/transactions",
  verifyToken,
  verifyAdmin,
  async (req, res) => {
    try {
      const db = getDB();

      const transactions = await db
        .collection("payments")
        .find()
        .sort({ createdAt: -1 })
        .toArray();

      res.status(200).json({
        success: true,
        count: transactions.length,
        data: transactions,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: "Failed to fetch transactions",
      });
    }
  },
);
// Customer reports an issue with their booking
router.post(
  "/:id/report-issue",
  verifyToken,
  verifyCustomer,
  async (req, res) => {
    try {
      const { id } = req.params;
      const { issue } = req.body;

      if (!ObjectId.isValid(id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid booking ID",
        });
      }

      if (typeof issue !== "string" || !issue.trim()) {
        return res.status(400).json({
          success: false,
          message: "Please describe the issue",
        });
      }

      if (issue.trim().length > 1000) {
        return res.status(400).json({
          success: false,
          message: "Issue description cannot exceed 1000 characters",
        });
      }

      const db = getDB();

      const result = await db.collection("bookings").updateOne(
        {
          _id: new ObjectId(id),
          customerId: req.user.id,
          reportedIssue: { $exists: false },
        },
        {
          $set: {
            reportedIssue: issue.trim(),
            reportedAt: new Date(),
            issueResolved: false,
          },
        }
      );

      if (result.matchedCount === 0) {
        return res.status(404).json({
          success: false,
          message: "Booking not found or an issue has already been reported",
        });
      }

      res.status(200).json({
        success: true,
        message: "Your issue has been reported successfully",
      });
    } catch (error) {
      console.error("Report Booking Issue Error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to report booking issue",
      });
    }
  }
);
// Admin marks a reported booking issue as resolved
router.patch(
  "/admin/:id/resolve-issue",
  verifyToken,
  verifyAdmin,
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid booking ID",
        });
      }

      const db = getDB();

      const result = await db.collection("bookings").updateOne(
        {
          _id: new ObjectId(id),
          reportedIssue: { $exists: true },
          issueResolved: false,
        },
        {
          $set: {
            issueResolved: true,
            issueResolvedAt: new Date(),
            updatedAt: new Date(),
          },
        }
      );

      if (result.matchedCount === 0) {
        return res.status(404).json({
          success: false,
          message: "Unresolved booking issue not found",
        });
      }

      res.status(200).json({
        success: true,
        message: "Booking issue marked as resolved",
      });
    } catch (error) {
      console.error("Resolve Booking Issue Error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to resolve booking issue",
      });
    }
  }
);

// Admin cancels an inappropriate or fraudulent booking
router.patch(
  "/admin/:id/cancel",
  verifyToken,
  verifyAdmin,
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid booking ID",
        });
      }

      const db = getDB();

      const result = await db.collection("bookings").updateOne(
        {
          _id: new ObjectId(id),
          paymentStatus: { $ne: "Paid" },
          status: {
            $nin: ["Completed", "Cancelled", "Rejected"],
          },
        },
        {
          $set: {
            status: "Cancelled",
            updatedAt: new Date(),
          },
        }
      );

      if (result.matchedCount === 0) {
        return res.status(400).json({
          success: false,
          message: "Booking cannot be cancelled",
        });
      }

      res.status(200).json({
        success: true,
        message: "Booking cancelled successfully",
      });
    } catch (error) {
      console.error("Admin Cancel Booking Error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to cancel booking",
      });
    }
  }
);

module.exports = router;
