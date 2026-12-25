
# CaterPro – Backend API

This repository contains the backend API for CaterPro, a catering service management platform. It provides authentication, role-based authorization, package management, booking management, payment processing, dashboard analytics, and AI-powered package recommendations.

## Backend Features

- JWT verification using the Client application's Better Auth JWKS endpoint.
- Role-based authorization for Customer, Manager, and Admin.
- Catering package CRUD operations.
- Package approval and rejection.
- Package search, filtering, sorting, and pagination.
- Customer booking creation and cancellation.
- Manager booking request and event management.
- Admin booking monitoring.
- Stripe Checkout payment integration.
- Stripe webhook payment verification.
- Customer and manager payment history.
- Admin transaction monitoring.
- MongoDB aggregation-based dashboard analytics.
- Gemini AI package recommendations using actual database packages.

## Technologies Used

- Node.js
- Express.js
- MongoDB
- Stripe
- Google Gemini API
- CORS
- dotenv

## Installation and Setup

### 1. Navigate to the Server Directory

```bash
cd caterpro-server
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Configure Environment Variables

Create a `.env` file in the server root directory.

```env
PORT=
CLIENT_URL=
MONGODB_URI=

STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=

GEMINI_API_KEY=

```

Configure the actual credentials locally. Never commit `.env` or secret credentials to Git.

### 4. Start the Backend

Development mode:

```bash
npm run dev
```

Standard mode:

```bash
npm start
```

The backend runs on the port configured in the `.env` file.

## API Routes

| Endpoint | Purpose |
|---|---|
| `/api/auth/*` | Authentication |
| `/api/packages` | Catering package operations |
| `/api/categories` | Category operations |
| `/api/bookings` | Booking management |
| `/api/users` | User management |
| `/api/payments` | Stripe payment operations |
| `/api/assistant` | Gemini AI assistant |

## Authentication and Authorization

Authentication is handled by Better Auth in the Next.js client application.

The backend verifies JWT tokens using the Client application's Better Auth JWKS endpoint and checks the user's role before allowing protected operations.

Available roles:

- Customer
- Manager
- Admin

Users receive the default Customer role. Administrative role management is protected by authorization middleware.

## Booking Management

- Customers can create bookings for approved and active packages.
- The backend validates package information and minimum guest requirements.
- Total booking amounts are calculated on the server.
- Managers can accept or reject booking requests and update event progress.
- Customers can cancel pending bookings.
- Administrators can monitor bookings.

## Payment Integration

Stripe Checkout handles payments for completed bookings.

- Payment is available only after booking completion.
- The server calculates the payment amount.
- Duplicate payment protection is implemented.
- Stripe webhook verifies payment events.
- Payment statuses include Pending, Paid, Failed, and Refunded.
- Payment records are stored in MongoDB.

## AI Assistant

The backend integrates Google Gemini through the `@google/genai` package.

The assistant receives available package information from MongoDB and generates recommendations based on actual database records.

The Gemini API key remains on the server and is never exposed to the client.

## Dashboard Analytics

MongoDB aggregation pipelines provide dashboard statistics, including:

- Booking counts and status distribution.
- Monthly revenue.
- Popular catering packages.
- Manager booking statistics.
- Awaiting payment information.
- Admin platform statistics.

## Project Structure

```text
caterpro-server/
├── config/
│   └── db.js
├── lib/
│   └── auth.js              # Legacy authentication backup
├── middleware/
│   ├── verifyToken.js
│   ├── verifyAdmin.js
│   ├── verifyManager.js
│   └── verifyCustomer.js
├── routes/
│   ├── assistant.js
│   ├── bookings.js
│   ├── categories.js
│   ├── packages.js
│   ├── payments.js
│   └── users.js
├── .env
├── .gitignore
├── index.js
└── package.json
```

Note: `lib/auth.js` is retained as a legacy backup and is not used by the current authentication flow.

## Available Scripts

| Command | Description |
|---|---|
| `npm start` | Start the backend server |
| `npm run dev` | Start the server in watch mode |

## Project Information

**Project:** CaterPro

**Backend:** Node.js and Express.js

**Database:** MongoDB

**Authentication:** Better Auth on the Next.js client; JWT verification on the backend

**Payment Gateway:** Stripe

**AI Integration:** Google Gemini

**Frontend:** Next.js

**Live API URL:** https://caterpro-server-swart.vercel.app
