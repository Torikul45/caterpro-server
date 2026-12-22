
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const { connectDB } = require("./config/db");
const { createAuth } = require("./lib/auth");

const packagesRoutes = require("./routes/packages");
const categoriesRoutes = require("./routes/categories");
const bookingsRoutes = require("./routes/bookings");
const usersRoutes = require("./routes/users");
const paymentsRoutes = require("./routes/payments");
const assistantRoutes = require("./routes/assistant");

const app = express();

app.use(
  cors({
    origin: process.env.CLIENT_URL,
    credentials: true,
  })
);

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    await connectDB();

    const auth = await createAuth();
    const { toNodeHandler } = await import("better-auth/node");

    app.all("/api/auth/*splat", toNodeHandler(auth));

    // Stripe Webhook must receive the raw request body
    app.post(
      "/api/payments/webhook",
      express.raw({ type: "application/json" }),
      paymentsRoutes.handleStripeWebhook
    );

    // JSON middleware for other API routes
    app.use(express.json());

    app.use("/api/packages", packagesRoutes);
    app.use("/api/categories", categoriesRoutes);
    app.use("/api/bookings", bookingsRoutes);
    app.use("/api/users", usersRoutes);
    app.use("/api/payments", paymentsRoutes);
    app.use("/api/assistant", assistantRoutes);

    app.get("/", (req, res) => {
      res.send("CaterPro Server is Running!");
    });

    app.listen(PORT, () => {
      console.log(`CaterPro Server running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Server startup failed:", error);
  }
};

startServer();
