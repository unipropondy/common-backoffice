const express = require("express");
const router = express.Router();
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { sql, poolPromise, dbContext, getPool } = require("../db");

// Configure Multer for promotion image uploads
const promoStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(__dirname, "..", "images", "Promotions");
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || ".png";
    const cleanName = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, "_");
    cb(null, `promo_${Date.now()}_${cleanName}${ext}`);
  }
});

const uploadPromo = multer({
  storage: promoStorage,
  limits: { fileSize: 15 * 1024 * 1024 }
});

/* ------------------- UPLOAD PROMOTION IMAGE ------------------- */
router.post("/upload-image", uploadPromo.single("image"), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: "No image file provided" });
    }
    const relativeUrl = `/images/Promotions/${req.file.filename}`;
    res.json({
      success: true,
      imageUrl: relativeUrl,
      filename: req.file.filename
    });
  } catch (err) {
    console.error("Image upload error:", err);
    res.status(500).json({ success: false, message: "Failed to upload image", error: err.message });
  }
});

// Helper to get active pool
const getActivePool = async (req) => {
  const activeDb = req.headers["x-db-name"] || req.headers["X-Db-Name"] || req.query?.dbName || req.body?.dbName || dbContext.getStore();
  if (activeDb) {
    return await getPool(activeDb);
  }
  return await poolPromise;
};

/* ------------------- GET ALL PROMOTIONS ------------------- */
router.get("/", async (req, res) => {
  try {
    const pool = await getActivePool(req);
    const result = await pool.request().query(`
      SELECT 
        PromotionId,
        PromotionName,
        PromotionType,
        Description,
        PromotionAmount,
        MinPurchaseAmount,
        DiscountValue,
        CONVERT(varchar(10), StartDate, 120) AS StartDate,
        CONVERT(varchar(10), EndDate, 120) AS EndDate,
        CONVERT(varchar(8), StartTime, 108) AS StartTime,
        CONVERT(varchar(8), EndTime, 108) AS EndTime,
        Status,
        CreatedOn,
        PromotionImageUrl
      FROM PromotionMaster
      ORDER BY PromotionId DESC
    `);

    res.json(result.recordset);
  } catch (err) {
    console.error("Error fetching PromotionMaster:", err);
    res.status(500).json({ message: "Failed to fetch promotions", error: err.message });
  }
});

/* ------------------- GET SINGLE PROMOTION ------------------- */
router.get("/:id", async (req, res) => {
  try {
    const pool = await getActivePool(req);
    const result = await pool.request()
      .input("PromotionId", sql.Int, req.params.id)
      .query(`
        SELECT 
          PromotionId,
          PromotionName,
          PromotionType,
          Description,
          PromotionAmount,
          MinPurchaseAmount,
          DiscountValue,
          CONVERT(varchar(10), StartDate, 120) AS StartDate,
          CONVERT(varchar(10), EndDate, 120) AS EndDate,
          CONVERT(varchar(8), StartTime, 108) AS StartTime,
          CONVERT(varchar(8), EndTime, 108) AS EndTime,
          Status,
          CreatedOn,
          PromotionImageUrl
        FROM PromotionMaster
        WHERE PromotionId = @PromotionId
      `);

    if (result.recordset.length === 0) {
      return res.status(404).json({ message: "Promotion not found" });
    }

    res.json(result.recordset[0]);
  } catch (err) {
    console.error("Error fetching single promotion:", err);
    res.status(500).json({ message: "Failed to fetch promotion", error: err.message });
  }
});

/* ------------------- CREATE PROMOTION ------------------- */
router.post("/", async (req, res) => {
  try {
    const {
      PromotionName,
      PromotionType,
      Description,
      PromotionAmount,
      MinPurchaseAmount,
      DiscountValue,
      StartDate,
      EndDate,
      StartTime,
      EndTime,
      Status,
      PromotionImageUrl
    } = req.body;

    if (!PromotionName || !PromotionType || !StartDate || !EndDate) {
      return res.status(400).json({ message: "Promotion Name, Type, Start Date and End Date are required" });
    }

    const pool = await getActivePool(req);

    const request = pool.request()
      .input("PromotionName", sql.NVarChar(150), PromotionName.trim())
      .input("PromotionType", sql.NVarChar(50), PromotionType.trim())
      .input("Description", sql.NVarChar(500), Description || null)
      .input("PromotionAmount", sql.Decimal(18, 2), PromotionAmount !== undefined && PromotionAmount !== "" && PromotionAmount !== null ? parseFloat(PromotionAmount) : null)
      .input("MinPurchaseAmount", sql.Decimal(18, 2), MinPurchaseAmount !== undefined && MinPurchaseAmount !== "" && MinPurchaseAmount !== null ? parseFloat(MinPurchaseAmount) : null)
      .input("DiscountValue", sql.Decimal(18, 2), DiscountValue !== undefined && DiscountValue !== "" && DiscountValue !== null ? parseFloat(DiscountValue) : null)
      .input("StartDate", sql.Date, StartDate)
      .input("EndDate", sql.Date, EndDate)
      .input("StartTime", sql.VarChar(8), StartTime || null)
      .input("EndTime", sql.VarChar(8), EndTime || null)
      .input("Status", sql.Bit, Status !== undefined ? (Status ? 1 : 0) : 1)
      .input("PromotionImageUrl", sql.NVarChar(500), PromotionImageUrl || null);

    const query = `
      INSERT INTO PromotionMaster (
        PromotionName,
        PromotionType,
        Description,
        PromotionAmount,
        MinPurchaseAmount,
        DiscountValue,
        StartDate,
        EndDate,
        StartTime,
        EndTime,
        Status,
        CreatedOn,
        PromotionImageUrl
      )
      OUTPUT INSERTED.PromotionId
      VALUES (
        @PromotionName,
        @PromotionType,
        @Description,
        @PromotionAmount,
        @MinPurchaseAmount,
        @DiscountValue,
        @StartDate,
        @EndDate,
        @StartTime,
        @EndTime,
        @Status,
        GETDATE(),
        @PromotionImageUrl
      )
    `;

    const result = await request.query(query);

    res.status(201).json({
      message: "Promotion created successfully",
      PromotionId: result.recordset[0]?.PromotionId
    });
  } catch (err) {
    console.error("Error creating promotion:", err);
    res.status(500).json({ message: "Failed to create promotion", error: err.message });
  }
});

/* ------------------- UPDATE PROMOTION ------------------- */
router.put("/:id", async (req, res) => {
  try {
    const promotionId = parseInt(req.params.id);
    const {
      PromotionName,
      PromotionType,
      Description,
      PromotionAmount,
      MinPurchaseAmount,
      DiscountValue,
      StartDate,
      EndDate,
      StartTime,
      EndTime,
      Status,
      PromotionImageUrl
    } = req.body;

    if (!PromotionName || !PromotionType || !StartDate || !EndDate) {
      return res.status(400).json({ message: "Promotion Name, Type, Start Date and End Date are required" });
    }

    const pool = await getActivePool(req);

    const request = pool.request()
      .input("PromotionId", sql.Int, promotionId)
      .input("PromotionName", sql.NVarChar(150), PromotionName.trim())
      .input("PromotionType", sql.NVarChar(50), PromotionType.trim())
      .input("Description", sql.NVarChar(500), Description || null)
      .input("PromotionAmount", sql.Decimal(18, 2), PromotionAmount !== undefined && PromotionAmount !== "" && PromotionAmount !== null ? parseFloat(PromotionAmount) : null)
      .input("MinPurchaseAmount", sql.Decimal(18, 2), MinPurchaseAmount !== undefined && MinPurchaseAmount !== "" && MinPurchaseAmount !== null ? parseFloat(MinPurchaseAmount) : null)
      .input("DiscountValue", sql.Decimal(18, 2), DiscountValue !== undefined && DiscountValue !== "" && DiscountValue !== null ? parseFloat(DiscountValue) : null)
      .input("StartDate", sql.Date, StartDate)
      .input("EndDate", sql.Date, EndDate)
      .input("StartTime", sql.VarChar(8), StartTime || null)
      .input("EndTime", sql.VarChar(8), EndTime || null)
      .input("Status", sql.Bit, Status !== undefined ? (Status ? 1 : 0) : 1)
      .input("PromotionImageUrl", sql.NVarChar(500), PromotionImageUrl || null);

    await request.query(`
      UPDATE PromotionMaster
      SET 
        PromotionName = @PromotionName,
        PromotionType = @PromotionType,
        Description = @Description,
        PromotionAmount = @PromotionAmount,
        MinPurchaseAmount = @MinPurchaseAmount,
        DiscountValue = @DiscountValue,
        StartDate = @StartDate,
        EndDate = @EndDate,
        StartTime = @StartTime,
        EndTime = @EndTime,
        Status = @Status,
        PromotionImageUrl = @PromotionImageUrl
      WHERE PromotionId = @PromotionId
    `);

    res.json({ message: "Promotion updated successfully" });
  } catch (err) {
    console.error("Error updating promotion:", err);
    res.status(500).json({ message: "Failed to update promotion", error: err.message });
  }
});

/* ------------------- TOGGLE STATUS ------------------- */
router.patch("/:id/status", async (req, res) => {
  try {
    const promotionId = parseInt(req.params.id);
    const { Status } = req.body;

    const pool = await getActivePool(req);
    await pool.request()
      .input("PromotionId", sql.Int, promotionId)
      .input("Status", sql.Bit, Status ? 1 : 0)
      .query(`
        UPDATE PromotionMaster
        SET Status = @Status
        WHERE PromotionId = @PromotionId
      `);

    res.json({ message: "Status updated successfully" });
  } catch (err) {
    console.error("Error toggling status:", err);
    res.status(500).json({ message: "Failed to update status", error: err.message });
  }
});

/* ------------------- DELETE PROMOTION ------------------- */
router.delete("/:id", async (req, res) => {
  try {
    const promotionId = parseInt(req.params.id);
    const pool = await getActivePool(req);

    await pool.request()
      .input("PromotionId", sql.Int, promotionId)
      .query(`DELETE FROM PromotionMaster WHERE PromotionId = @PromotionId`);

    res.json({ message: "Promotion deleted successfully" });
  } catch (err) {
    console.error("Error deleting promotion:", err);
    res.status(500).json({ message: "Failed to delete promotion", error: err.message });
  }
});

module.exports = router;
