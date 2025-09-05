import express from "express";
import mongoose from "mongoose";
import multer from "multer";
import bodyParser from "body-parser";
import dotenv from "dotenv";
import cors from "cors";
import { format } from "date-fns";
import { utcToZonedTime } from "date-fns-tz";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors({ origin: "*" }));
app.use(bodyParser.json());

// =============================
// Multer setup
// =============================
const storage = multer.memoryStorage();
const upload = multer({ storage });

// =============================
// MongoDB connection
// =============================
mongoose
  .connect(process.env.MONGO_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
    dbName: "pv_forecast", // 👈 force db name
  })
  .then(() => console.log("✅ MongoDB connected"))
  .catch((err) => console.error("❌ MongoDB connection error:", err));

mongoose.connection.on("connected", () => {
  console.log(`✅ MongoDB connected to database: ${mongoose.connection.name}`);
});

// =============================
// Schema (PV as Decimal128)
// =============================
const docSchema = new mongoose.Schema({
  image: Buffer,
  pv: mongoose.Schema.Types.Decimal128, // 👈 explicitly Decimal128
  createdAt: { type: Date, default: Date.now },
});

const Doc = mongoose.model("Doc", docSchema, "docs");

// =============================
// Upload API with queue rules
// =============================
app.post("/upload", upload.single("image"), async (req, res) => {
  try {
    const { pv } = req.body;
    if (!req.file) {
      return res.status(400).json({ error: "Image is required" });
    }

    // Find latest doc
    const latestDoc = await Doc.findOne().sort({ createdAt: -1 });

    if (latestDoc) {
      const timeDiff =
        (Date.now() - new Date(latestDoc.createdAt).getTime()) / 60000; // in minutes

      // If gap > 7 minutes, flush everything
      if (timeDiff > 7) {
        await Doc.deleteMany({});
        console.log("⚠️ Gap exceeded 7 min → queue cleared");
      }
    }

    // Insert new doc
    const newDoc = new Doc({
      image: req.file.buffer,
      pv: mongoose.Types.Decimal128.fromString(parseFloat(pv).toString()),
    });
    await newDoc.save();

    // Enforce queue size = 8 (remove oldest if > 8)
    const count = await Doc.countDocuments();
    if (count > 8) {
      const oldest = await Doc.find().sort({ createdAt: 1 }).limit(1);
      await Doc.deleteOne({ _id: oldest[0]._id });
      console.log("♻️ Queue exceeded 8 → oldest removed");
    }

    // Final queue size
    const finalCount = await Doc.countDocuments();

    res.json({
      message: "✅ Uploaded successfully",
      id: newDoc._id,
      queueSize: finalCount,
      ...(finalCount === 8 && { note: "Queue is full (8)" }),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to upload" });
  }
});

// =============================
// Get most recent document
// =============================
app.get("/latest", async (req, res) => {
  try {
    const doc = await Doc.findOne().sort({ createdAt: -1 });
    if (!doc) return res.status(404).json({ error: "No document found" });

    const createdAtUTC = doc.createdAt; // stored in UTC

    // Convert to a specific timezone if needed (e.g., system timezone)
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const zonedDate = utcToZonedTime(createdAtUTC, timeZone);

    // Format with offset
    const formatted = format(zonedDate, "yyyy-MM-dd HH:mm:ssXXX");
    // XXX → timezone offset like -08:00

    res.json({
      pv: doc.pv ? parseFloat(doc.pv.toString()) : null,
      image: doc.image.toString("base64"),
      createdAt: formatted,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch document" });
  }
});

// =============================
// Start server
// =============================
app.listen(PORT, () =>
  console.log(`🚀 Server running at http://localhost:${PORT}`)
);
