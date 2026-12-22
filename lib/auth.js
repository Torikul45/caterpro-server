
const createAuth = async () => {
  const { betterAuth } = await import("better-auth");
  const { mongodbAdapter } = await import("better-auth/adapters/mongodb");
  const { jwt } = await import("better-auth/plugins");

  const { getDB } = require("../config/db");

  const db = getDB();

  const auth = betterAuth({
    database: mongodbAdapter(db),

    baseURL: process.env.BETTER_AUTH_URL,

    secret: process.env.BETTER_AUTH_SECRET,

    trustedOrigins: [process.env.CLIENT_URL],

    emailAndPassword: {
      enabled: true,
    },

    socialProviders: {
      google: {
        clientId: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      },
    },

    user: {
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "customer",
          input: false,
        },
        phone: {
          type: "string",
          required: false,
          input: true,
        },
        businessName: {
          type: "string",
          required: false,
          input: true,
        },
        businessDescription: {
          type: "string",
          required: false,
          input: true,
        },
        businessPhone: {
          type: "string",
          required: false,
          input: true,
        },
        businessAddress: {
          type: "string",
          required: false,
          input: true,
        },
        businessImage: {
          type: "string",
          required: false,
          input: true,
        },
      },
    },

    plugins: [
      jwt({
        jwt: {
          definePayload: ({ user }) => ({
            id: user.id,
            email: user.email,
            role: user.role,
          }),
        },
      }),
    ],
  });

  return auth;
};

module.exports = { createAuth };
