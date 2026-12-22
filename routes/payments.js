const express = require("express");
const Stripe = require("stripe");
const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");
const verifyToken = require("../middleware/verifyToken");
const verifyCustomer = require("../middleware/verifyCustomer");

const router = express.Router();

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

// Create Stripe Checkout Session
router.post(
  "/create-checkout-session",
  verifyToken,
  verifyCustomer,
  async (req, res) => {
    try {
      const { bookingId } = req.body;

      if (!ObjectId.isValid(bookingId || "")) {
        return res.status(400).json({
          success: false,
          message: "Invalid booking ID",
        });
      }

      const db = getDB();

      const booking = await db.collection("bookings").findOne({
        _id: new ObjectId(bookingId),
        customerId: req.user.id,
      });

      if (!booking) {
        return res.status(404).json({
          success: false,
          message: "Booking not found",
        });
      }

      if (booking.status !== "Completed") {
        return res.status(400).json({
          success: false,
          message: "Payment is available only after service completion",
        });
      }

      if (booking.paymentStatus === "Paid") {
        return res.status(400).json({
          success: false,
          message: "This booking has already been paid",
        });
      }

      const previousPayment = await db.collection("payments").findOne({
        bookingId: booking._id,
        status: "Paid",
      });

      if (previousPayment) {
        return res.status(400).json({
          success: false,
          message: "Payment has already been completed",
        });
      }

      // Calculate amount on the server
      const amount =
        Number(booking.pricePerPerson) * Number(booking.guestCount);

      if (!Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid booking amount",
        });
      }

      const amountInPaisa = Math.round(amount * 100);

      // Reuse an existing active Checkout Session
      const pendingPayment = await db.collection("payments").findOne({
        bookingId: booking._id,
        status: "Pending",
        expiresAt: { $gt: new Date() },
      });

      if (pendingPayment?.sessionId) {
        const existingSession = await stripe.checkout.sessions.retrieve(
          pendingPayment.sessionId
        );

        if (existingSession.status === "open" && existingSession.url) {
          return res.status(200).json({
            success: true,
            checkoutUrl: existingSession.url,
          });
        }

        if (existingSession.status === "complete") {
          return res.status(409).json({
            success: false,
            message: "Payment is being processed. Please refresh later.",
          });
        }
      }

      if (pendingPayment) {
        await db.collection("payments").updateOne(
          {
            _id: pendingPayment._id,
            status: "Pending",
          },
          {
            $set: {
              status: "Failed",
              updatedAt: new Date(),
            },
          }
        );
      }

      // Create Stripe Checkout Session
      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        line_items: [
          {
            price_data: {
              currency: "bdt",
              product_data: {
                name: booking.packageName,
                description: `Catering booking ${booking._id}`,
              },
              unit_amount: amountInPaisa,
            },
            quantity: 1,
          },
        ],
        client_reference_id: booking._id.toString(),
        metadata: {
          bookingId: booking._id.toString(),
          customerId: req.user.id,
          managerId: booking.managerId,
        },
        success_url: `${process.env.CLIENT_URL}/dashboard/customer/bookings/${booking._id}?payment=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${process.env.CLIENT_URL}/dashboard/customer/bookings/${booking._id}?payment=cancelled`,
      });

      await db.collection("payments").insertOne({
        bookingId: booking._id,
        customerId: req.user.id,
        managerId: booking.managerId,
        packageName: booking.packageName,
        eventDate: booking.eventDate,
        amount,
        currency: "BDT",
        paymentMethod: "Stripe",
        transactionId: session.id,
        sessionId: session.id,
        status: "Pending",
        checkoutUrl: session.url,
        expiresAt: new Date(session.expires_at * 1000),
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      return res.status(200).json({
        success: true,
        checkoutUrl: session.url,
      });
    } catch (error) {
      console.error("Stripe Checkout Error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to create payment session",
      });
    }
  }
);

// Get customer payment history
router.get(
  "/my-payments",
  verifyToken,
  verifyCustomer,
  async (req, res) => {
    try {
      const db = getDB();

      const payments = await db
        .collection("payments")
        .find({
          customerId: req.user.id,
        })
        .sort({ createdAt: -1 })
        .toArray();

      return res.status(200).json({
        success: true,
        count: payments.length,
        data: payments,
      });
    } catch (error) {
      console.error("Customer Payment History Error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to fetch payment history",
      });
    }
  }
);

// Stripe Webhook Handler
const handleStripeWebhook = async (req, res) => {
  const signature = req.headers["stripe-signature"];

  let event;

  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (error) {
    console.error("Stripe Webhook Signature Error:", error.message);

    return res.status(400).send(`Webhook Error: ${error.message}`);
  }

  try {
    const db = getDB();

    // Handle successful Checkout Session
    if (event.type === "checkout.session.completed") {
      const session = event.data.object;

      if (session.payment_status !== "paid") {
        return res.status(200).json({ received: true });
      }

      const { bookingId, customerId } = session.metadata || {};

      if (!ObjectId.isValid(bookingId || "") || !customerId) {
        return res.status(400).json({
          success: false,
          message: "Invalid booking reference",
        });
      }

      const bookingObjectId = new ObjectId(bookingId);

      const booking = await db.collection("bookings").findOne({
        _id: bookingObjectId,
        customerId,
        status: "Completed",
      });

      if (!booking) {
        return res.status(400).json({
          success: false,
          message: "Completed booking not found",
        });
      }

      const expectedAmount = Math.round(
        Number(booking.pricePerPerson) *
          Number(booking.guestCount) *
          100
      );

      if (
        session.currency !== "bdt" ||
        session.amount_total !== expectedAmount
      ) {
        return res.status(400).json({
          success: false,
          message: "Payment amount or currency mismatch",
        });
      }

      const transactionId = session.payment_intent || session.id;

      // Atomically accept only the first successful payment
      const bookingUpdate = await db.collection("bookings").updateOne(
        {
          _id: bookingObjectId,
          customerId,
          status: "Completed",
          paymentStatus: { $ne: "Paid" },
        },
        {
          $set: {
            paymentStatus: "Paid",
            paymentMethod: "Stripe",
            transactionId,
            updatedAt: new Date(),
          },
        }
      );

      if (bookingUpdate.matchedCount === 0) {
        const latestBooking = await db.collection("bookings").findOne({
          _id: bookingObjectId,
          customerId,
        });

        // Same payment webhook delivered again
        if (
          latestBooking?.paymentStatus === "Paid" &&
          latestBooking.transactionId === transactionId
        ) {
          await db.collection("payments").updateOne(
            { sessionId: session.id },
            {
              $set: {
                status: "Paid",
                transactionId,
                paymentIntentId: session.payment_intent || null,
                updatedAt: new Date(),
              },
              $setOnInsert: {
                bookingId: bookingObjectId,
                customerId,
                managerId: booking.managerId,
                packageName: booking.packageName,
                eventDate: booking.eventDate,
                amount: expectedAmount / 100,
                currency: "BDT",
                paymentMethod: "Stripe",
                sessionId: session.id,
                createdAt: new Date(),
              },
            },
            { upsert: true }
          );

          return res.status(200).json({ received: true });
        }

        // Another payment has already paid this booking.
        // Refund this duplicate payment.
        if (!session.payment_intent) {
          throw new Error("Payment Intent missing for duplicate payment");
        }

        const refund = await stripe.refunds.create(
          {
            payment_intent: session.payment_intent,
            reason: "duplicate",
            metadata: {
              bookingId: bookingObjectId.toString(),
              checkoutSessionId: session.id,
            },
          },
          {
            idempotencyKey: `duplicate-booking-${bookingObjectId}-${session.id}`,
          }
        );

        await db.collection("payments").updateOne(
          { sessionId: session.id },
          {
            $set: {
              status: refund.status === "succeeded" ? "Refunded" : "Paid",
              transactionId,
              paymentIntentId: session.payment_intent,
              refundId: refund.id,
              refundStatus: refund.status,
              refundedAt:
                refund.status === "succeeded" ? new Date() : null,
              updatedAt: new Date(),
            },
            $setOnInsert: {
              bookingId: bookingObjectId,
              customerId,
              managerId: booking.managerId,
              packageName: booking.packageName,
              eventDate: booking.eventDate,
              amount: expectedAmount / 100,
              currency: "BDT",
              paymentMethod: "Stripe",
              sessionId: session.id,
              createdAt: new Date(),
            },
          },
          { upsert: true }
        );

        return res.status(200).json({ received: true });
      }

      // Save the first successful payment
      await db.collection("payments").updateOne(
        { sessionId: session.id },
        {
          $set: {
            status: "Paid",
            transactionId,
            paymentIntentId: session.payment_intent || null,
            updatedAt: new Date(),
          },
          $setOnInsert: {
            bookingId: bookingObjectId,
            customerId,
            managerId: booking.managerId,
            packageName: booking.packageName,
            eventDate: booking.eventDate,
            amount: expectedAmount / 100,
            currency: "BDT",
            paymentMethod: "Stripe",
            sessionId: session.id,
            createdAt: new Date(),
          },
        },
        { upsert: true }
      );
    }

    // Handle expired Checkout Session
    if (event.type === "checkout.session.expired") {
      const session = event.data.object;

      await db.collection("payments").updateOne(
        {
          sessionId: session.id,
          status: "Pending",
        },
        {
          $set: {
            status: "Failed",
            updatedAt: new Date(),
          },
        }
      );
    }

    // Handle charge refund events
    if (event.type === "charge.refunded") {
      const charge = event.data.object;
      const paymentIntentId =
        typeof charge.payment_intent === "string"
          ? charge.payment_intent
          : charge.payment_intent?.id;

      if (paymentIntentId) {
        const fullyRefunded =
          charge.amount_refunded >= charge.amount;

        await db.collection("payments").updateMany(
          { paymentIntentId },
          {
            $set: {
              status: fullyRefunded ? "Refunded" : "Paid",
              refundStatus: fullyRefunded ? "succeeded" : "partial",
              refundedAt: fullyRefunded ? new Date() : null,
              updatedAt: new Date(),
            },
          }
        );
      }
    }

    // Handle individual refund status updates
    if (event.type === "refund.updated") {
      const refund = event.data.object;
      const paymentIntentId =
        typeof refund.payment_intent === "string"
          ? refund.payment_intent
          : refund.payment_intent?.id;

      if (paymentIntentId) {
        let fullyRefunded = false;

        if (refund.status === "succeeded" && refund.charge) {
          const chargeId =
            typeof refund.charge === "string"
              ? refund.charge
              : refund.charge.id;

          const charge = await stripe.charges.retrieve(chargeId);

          fullyRefunded =
            charge.amount_refunded >= charge.amount;
        }

        const updateFields = {
          refundStatus: refund.status,
          refundId: refund.id,
          updatedAt: new Date(),
        };

        if (refund.status === "succeeded") {
          updateFields.status = fullyRefunded ? "Refunded" : "Paid";
          updateFields.refundedAt = fullyRefunded ? new Date() : null;
        }

        await db.collection("payments").updateMany(
          { paymentIntentId },
          { $set: updateFields }
        );
      }
    }

    return res.status(200).json({
      received: true,
    });
  } catch (error) {
    console.error("Stripe Webhook Processing Error:", error);

    return res.status(500).json({
      success: false,
      message: "Webhook processing failed",
    });
  }
};

module.exports = router;
module.exports.handleStripeWebhook = handleStripeWebhook;
