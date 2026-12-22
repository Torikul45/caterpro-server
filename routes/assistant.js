
const express = require("express");
const { GoogleGenAI } = require("@google/genai");
const { getDB } = require("../config/db");

const router = express.Router();

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

// CaterPro AI Assistant
router.post("/", async (req, res) => {
  try {
    const { message } = req.body;

    if (typeof message !== "string" || !message.trim()) {
      return res.status(400).json({
        success: false,
        message: "Please enter your question",
      });
    }

    if (message.trim().length > 1000) {
      return res.status(400).json({
        success: false,
        message: "Message cannot exceed 1000 characters",
      });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        success: false,
        message: "AI Assistant is not configured",
      });
    }

    const db = getDB();

    const packages = await db
      .collection("packages")
      .find({
        isActive: { $ne: false },
        approvalStatus: "approved",
      })
      .project({
        name: 1,
        description: 1,
        category: 1,
        pricePerPerson: 1,
        minimumGuests: 1,
        menu: 1,
      })
      .toArray();

    const packageInformation = packages.map((item) => ({
      id: item._id.toString(),
      name: item.name,
      category: item.category,
      description: item.description,
      pricePerPerson: item.pricePerPerson,
      minimumGuests: item.minimumGuests,
      menu: item.menu,
    }));

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `
You are CaterPro Assistant, an AI catering service assistant.

Help customers find suitable catering packages.

Rules:
1. Recommend only packages from the provided package list.
2. Never invent package names or package IDs.
3. Select packages based on the customer's requirements.
4. Return only exact package IDs from the provided list.
5. Do not include prices in your response.
6. Do not include package names in your response.
7. If no package matches, return type "no_match".
8. If the question is unrelated to catering, return type "other".
9. Be friendly and concise.

Return ONLY valid JSON:

For recommendations:
{
  "type": "recommendation",
  "packageIds": ["exact-package-id"]
}

If no package matches:
{
  "type": "no_match",
  "packageIds": []
}

For unrelated questions:
{
  "type": "other",
  "packageIds": []
}

REAL CATERPRO PACKAGES:
${JSON.stringify(packageInformation, null, 2)}

CUSTOMER QUESTION:
${message.trim()}
              `,
            },
          ],
        },
      ],
    });

    const aiReply = response.text;

    if (!aiReply) {
      throw new Error("AI returned an empty response");
    }

    const cleanedReply = aiReply
      .replace(/```json/gi, "")
      .replace(/```/g, "")
      .trim();

    const recommendation = JSON.parse(cleanedReply);

    if (
      !recommendation ||
      !Array.isArray(recommendation.packageIds)
    ) {
      throw new Error("Invalid AI recommendation format");
    }

    const validPackageIds = new Set(
      packages.map((item) => item._id.toString())
    );

    const selectedIds = [
      ...new Set(
        recommendation.packageIds.filter(
          (id) => typeof id === "string" && validPackageIds.has(id)
        )
      ),
    ];

    const verifiedPackages = packages.filter((item) =>
      selectedIds.includes(item._id.toString())
    );

    let reply;

    if (recommendation.type === "recommendation") {
      if (verifiedPackages.length === 0) {
        reply =
          "I could not find a suitable package from our current approved packages. Please contact CaterPro for assistance.";
      } else {
        const packageDetails = verifiedPackages
          .map(
            (item, index) =>
              `${index + 1}. ${item.name}\n` +
              `Category: ${item.category}\n` +
              `Price: ৳${item.pricePerPerson} per person\n` +
              `Minimum Guests: ${item.minimumGuests}\n` +
              `Menu: ${(item.menu || [])
                .map((menuItem) => menuItem.name)
                .join(", ")}`
          )
          .join("\n\n");

        reply =
          "Based on your requirements, here are the suitable CaterPro packages:\n\n" +
          packageDetails +
          "\n\nPlease let me know if you would like more information about any package.";
      }
    } else if (recommendation.type === "no_match") {
      reply =
        "Sorry, I could not find a suitable package for your requirements among our current approved packages. Please contact CaterPro for assistance.";
    } else if (recommendation.type === "other") {
      reply =
        "I am CaterPro Assistant. I can help you explore catering packages, menus, prices, and guest requirements. What kind of event are you planning?";
    } else {
      throw new Error("Unknown AI recommendation type");
    }

    res.status(200).json({
      success: true,
      data: {
        reply,
      },
    });
  } catch (error) {
    console.error("CaterPro Assistant Error:", error.message);

    res.status(500).json({
      success: false,
      message: "CaterPro Assistant could not process your request",
    });
  }
});

module.exports = router;
