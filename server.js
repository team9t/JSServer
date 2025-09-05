import express from "express";
import mongoose from "mongoose";
import multer from "multer";
import bodyParser from "body-parser";
import dotenv from "dotenv";
import cors from "cors";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// ✅ Enable CORS for all origins (or restrict to your frontend URL)
app.use(cors({ origin: "*" }));

// Middleware
app.use(bodyParser.json());

// Multer setup (store image in memory)
const storage = multer.memoryStorage();
const upload = multer({ storage });

// MongoDB connection
mongoose
  .connect(process.env.MONGO_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
  })
  .then(() => console.log("✅ MongoDB connected"))
  .catch((err) => console.error("❌ MongoDB connection error:", err));

mongoose.connection.on("connected", () => {
  console.log(`✅ MongoDB connected to database: ${mongoose.connection.name}`);
});

// Schema
const docSchema = new mongoose.Schema({
  image: Buffer,
  pv: Number,
  createdAt: { type: Date, default: Date.now },
});

const Doc = mongoose.model("Doc", docSchema, "docs");

// Upload API
app.post("/upload", upload.single("image"), async (req, res) => {
  try {
    const { pv } = req.body;
    if (!req.file) {
      return res.status(400).json({ error: "Image is required" });
    }

    const newDoc = new Doc({
      image: req.file.buffer,
      pv: parseInt(pv, 10),
    });

    await newDoc.save();
    res.json({ message: "✅ Uploaded successfully", id: newDoc._id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to upload" });
  }
});

app.listen(PORT, () =>
  console.log(`🚀 Server running at http://localhost:${PORT}`)
);

// ✅ Get most recent document
app.get("/latest", async (req, res) => {
  try {
    const doc = await Doc.findOne().sort({ createdAt: -1 });

    if (!doc) return res.status(404).json({ error: "No document found" });

    res.json({
      pv: doc.pv,
      image: doc.image.toString("base64"), // send as base64 string
      createdAt: doc.createdAt,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch document" });
  }
});
